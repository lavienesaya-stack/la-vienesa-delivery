import csv
import io
import logging
from collections import defaultdict
from datetime import datetime
from typing import Any, Optional
from uuid import uuid4
from zoneinfo import ZoneInfo

from app.core.config import settings
from app.core.supabase_client import get_supabase_client
from app.schemas.operaciones import (
    CierreCajaOut,
    CierreCajaRequest,
    ComandaRutaCreateRequest,
    ComandaRutaOut,
    ParadaComandaOut,
    PasoRetiroOut,
)
from app.schemas.pedido import PedidoItemOut, PedidoOut
from app.services import order_service
from app.services.catalog_service import _ALIAS_TO_CODE, resolve_business_unit
from app.services.order_service import get_orders_by_ids, list_memory_orders
from app.services.whatsapp_service import build_whatsapp_moto_route

logger = logging.getLogger(__name__)
ARG_TZ = ZoneInfo(settings.TIMEZONE)

_MEMORY_ROUTES: dict[str, ComandaRutaOut] = {}
_MEMORY_CASH_CLOSES: dict[tuple[str, str], dict[str, Any]] = {}
_ROUTE_SEQ = 0

PICKUP_UNIT_ORDER: list[tuple[str, str, str]] = [
    ("SHOP_SHELL", "Shop Shell", "Ruta 205 y Av. Pereyra"),
    ("PANADERIA_PASTELERIA", "Panadería y Pastelería", "Av. Moreno 3100"),
    ("RESTOBAR", "Restobar", "Moreno y Mitre"),
]


def _resolve_item_unit_code(item: PedidoItemOut) -> str:
    raw = (item.unidad_negocio_codigo or item.local_codigo or "").strip().upper()
    if raw:
        normalized = _ALIAS_TO_CODE.get(raw, raw)
        if normalized in {code for code, _, _ in PICKUP_UNIT_ORDER}:
            return normalized
    unit = resolve_business_unit(local_id=item.local_id, producto_id=item.producto_id)
    return unit.codigo


def _build_pasos_retiro(pedidos: list[PedidoOut]) -> list[PasoRetiroOut]:
    """
    Construye pasos_retiro en el orden operativo estricto:
    1) Shop Shell (Ruta 205 y Av. Pereyra)
    2) Panadería y Pastelería (Av. Moreno 3100)
    3) Restobar (Moreno y Mitre)
    4) Entrega al domicilio del cliente (nombre, teléfono, dirección, referencia, zona)
    Incluyendo únicamente las unidades que tienen ítems activos en los pedidos seleccionados.
    """
    items_by_unit: dict[str, list[str]] = defaultdict(list)
    multi_order = len(pedidos) > 1

    for pedido in pedidos:
        for item in pedido.items:
            if item.estado_item == "sin_stock" or item.cantidad_final <= 0:
                continue
            unit_code = _resolve_item_unit_code(item)
            prefix = f"Pedido #{pedido.numero_pedido}: " if multi_order else ""
            items_by_unit[unit_code].append(
                f"{prefix}{item.cantidad_final}x {item.nombre_snapshot}"
            )

    pasos: list[PasoRetiroOut] = []
    step_num = 0

    for code, nombre, direccion in PICKUP_UNIT_ORDER:
        unit_items = items_by_unit.get(code)
        if not unit_items:
            continue
        step_num += 1
        pasos.append(
            PasoRetiroOut(
                orden=step_num,
                tipo="retiro",
                unidad_negocio_codigo=code,
                titulo=nombre,
                direccion=direccion,
                detalle=f"Retirar {len(unit_items)} ítem(s) en {nombre} ({direccion})",
                items=unit_items,
            )
        )

    for pedido in pedidos:
        step_num += 1
        ref_txt = f" | Ref: {pedido.referencias}" if pedido.referencias else ""
        pasos.append(
            PasoRetiroOut(
                orden=step_num,
                tipo="entrega",
                titulo="Entrega al domicilio del cliente",
                direccion=pedido.direccion_entrega,
                detalle=(
                    f"{pedido.cliente_nombre} | Tel: {pedido.cliente_whatsapp} | "
                    f"{pedido.direccion_entrega}{ref_txt} | Zona: {pedido.zona_nombre}"
                ),
                cliente_nombre=pedido.cliente_nombre,
                cliente_whatsapp=pedido.cliente_whatsapp,
                referencias=pedido.referencias,
                zona_nombre=pedido.zona_nombre,
            )
        )

    return pasos


def _allocate_route_sequence() -> int:
    """Obtiene el próximo número correlativo de ruta evitando colisiones tras reinicios."""
    global _ROUTE_SEQ
    max_seq = _ROUTE_SEQ
    client = get_supabase_client()
    if client:
        try:
            res = (
                client.table("comandas_ruta")
                .select("codigo_ruta")
                .order("created_at", desc=True)
                .limit(50)
                .execute()
            )
            rows = getattr(res, "data", None)
            if isinstance(rows, list):
                for row in rows:
                    if not isinstance(row, dict):
                        continue
                    code = str(row.get("codigo_ruta") or "")
                    if code.startswith("MOTO-"):
                        suffix = code.split("MOTO-", 1)[1]
                        if suffix.isdigit():
                            max_seq = max(max_seq, int(suffix))
        except Exception as exc:
            logger.warning("No se pudo consultar secuencia de rutas en Supabase: %s", exc)
    _ROUTE_SEQ = max_seq + 1
    return _ROUTE_SEQ


def _persist_route_to_supabase(comanda: ComandaRutaOut, pedidos: list[PedidoOut]) -> None:
    """Sincroniza comanda de ruta y estado 'en_ruta' de pedidos en Supabase si está disponible."""
    client = get_supabase_client()
    if not client:
        return

    try:
        client.table("comandas_ruta").insert(
            {
                "id": comanda.id,
                "codigo_ruta": comanda.codigo_ruta,
                "local_origen_id": comanda.local_origen_id,
                "repartidor_nombre": comanda.repartidor_nombre,
                "moto_patente": comanda.moto_patente,
                "estado": comanda.estado,
                "total_a_rendir_efectivo": comanda.total_a_rendir_efectivo,
                "pasos_retiro_json": [p.model_dump() for p in comanda.pasos_retiro],
                "resumen_whatsapp_moto": comanda.resumen_whatsapp_moto,
            }
        ).execute()

        for parada in comanda.paradas:
            client.table("comanda_paradas").insert(
                {
                    "comanda_id": comanda.id,
                    "pedido_id": parada.pedido_id,
                    "orden_entrega": parada.orden_entrega,
                    "estado_entrega": parada.estado_entrega,
                    "cobrado_efectivo": parada.a_cobrar_efectivo,
                }
            ).execute()

        for pedido in pedidos:
            client.table("pedidos").update({"estado": "en_ruta"}).eq("id", pedido.id).execute()
            client.table("pedido_eventos_auditoria").insert(
                {
                    "pedido_id": pedido.id,
                    "tipo_evento": "asignacion_ruta",
                    "detalle_json": {
                        "codigo_ruta": comanda.codigo_ruta,
                        "repartidor": comanda.repartidor_nombre,
                    },
                    "operador": "operador",
                }
            ).execute()
    except Exception as exc:
        logger.warning("No se pudo persistir comanda %s en Supabase: %s", comanda.codigo_ruta, exc)


DISPATCH_ALLOWED_STATES = {"confirmado", "en_preparacion"}
CONFIRMED_CASH_STATES = {"confirmado", "en_preparacion", "en_ruta", "entregado"}


def create_moto_route(payload: ComandaRutaCreateRequest) -> ComandaRutaOut:
    """
    Arma una comanda de ruta para moto con paradas ordenadas, pasos de retiro en
    orden operativo estricto (Shop Shell -> Panadería -> Restobar -> Domicilio)
    y efectivo a rendir. Solo admite pedidos confirmados (comprobante verificado).
    """
    paradas: list[ParadaComandaOut] = []
    selected_orders: list[PedidoOut] = []
    total_efectivo = 0.0

    orders_map = get_orders_by_ids(payload.pedido_ids)

    for idx, pedido_id in enumerate(payload.pedido_ids, start=1):
        pedido = orders_map.get(pedido_id)
        if not pedido:
            raise ValueError(f"Pedido {pedido_id} no encontrado.")
        if pedido.estado not in DISPATCH_ALLOWED_STATES:
            raise ValueError(
                f"El pedido #{pedido.numero_pedido} debe estar confirmado "
                "(comprobante verificado) para generar la comanda para la moto."
            )
        a_cobrar = pedido.total if pedido.metodo_pago == "efectivo" else 0.0
        total_efectivo += a_cobrar
        pedido.estado = "en_ruta"
        order_service._MEMORY_ORDERS[pedido.id] = pedido
        selected_orders.append(pedido)

        paradas.append(
            ParadaComandaOut(
                pedido_id=pedido.id,
                numero_pedido=pedido.numero_pedido,
                orden_entrega=idx,
                cliente_nombre=pedido.cliente_nombre,
                cliente_whatsapp=pedido.cliente_whatsapp,
                direccion_entrega=pedido.direccion_entrega,
                referencias=pedido.referencias,
                zona_nombre=pedido.zona_nombre,
                metodo_pago=pedido.metodo_pago,
                total=pedido.total,
                a_cobrar_efectivo=round(a_cobrar, 2),
                estado_entrega="pendiente",
                pasos_retiro=_build_pasos_retiro([pedido]),
            )
        )

    route_seq = _allocate_route_sequence()
    comanda_id = str(uuid4())
    comanda = ComandaRutaOut(
        id=comanda_id,
        codigo_ruta=f"MOTO-{route_seq:03d}",
        local_origen_id=payload.local_origen_id,
        repartidor_nombre=payload.repartidor_nombre,
        moto_patente=payload.moto_patente,
        estado="en_camino",
        total_a_rendir_efectivo=round(total_efectivo, 2),
        paradas=paradas,
        pasos_retiro=_build_pasos_retiro(selected_orders),
    )
    comanda.resumen_whatsapp_moto = build_whatsapp_moto_route(comanda)
    _MEMORY_ROUTES[comanda_id] = comanda
    _persist_route_to_supabase(comanda, selected_orders)
    return comanda


def _route_matches_local(
    comanda: ComandaRutaOut,
    route_orders: list[PedidoOut],
    local_id: Optional[str],
) -> bool:
    if not local_id or local_id.upper() in ("ALL", "TODOS"):
        return True
    if comanda.local_origen_id == local_id:
        return True
    for pedido in route_orders:
        if pedido.local_id == local_id or any(it.local_id == local_id for it in pedido.items):
            return True
    return False


def _fetch_paradas_grouped_by_route(
    client: Any,
    route_rows: list[dict[str, Any]],
) -> dict[str, list[dict[str, Any]]]:
    """
    Obtiene las paradas de un lote de comandas evitando consultas N+1:
    1. Si PostgREST devolvió 'comanda_paradas' embebidas, las ordena por orden_entrega.
    2. Caso contrario, ejecuta UNA sola consulta por lote (.in_('comanda_id', ids)).
    """
    grouped: dict[str, list[dict[str, Any]]] = {}
    missing_ids: list[str] = []

    for row in route_rows:
        cid = str(row["id"])
        embedded = row.get("comanda_paradas")
        if isinstance(embedded, list):
            grouped[cid] = sorted(
                [p for p in embedded if isinstance(p, dict)],
                key=lambda p: int(p.get("orden_entrega", 0)),
            )
        else:
            grouped[cid] = []
            missing_ids.append(cid)

    if not missing_ids:
        return grouped

    if len(missing_ids) == 1:
        paradas_res = (
            client.table("comanda_paradas")
            .select("*")
            .eq("comanda_id", missing_ids[0])
            .order("orden_entrega")
            .execute()
        )
    else:
        paradas_res = (
            client.table("comanda_paradas")
            .select("*")
            .in_("comanda_id", missing_ids)
            .order("orden_entrega")
            .execute()
        )

    paradas_data = getattr(paradas_res, "data", None)
    if isinstance(paradas_data, list):
        for p_row in paradas_data:
            if not isinstance(p_row, dict):
                continue
            cid = str(p_row.get("comanda_id") or "")
            if cid in grouped:
                grouped[cid].append(p_row)
        for cid in missing_ids:
            grouped[cid].sort(key=lambda p: int(p.get("orden_entrega", 0)))

    return grouped


def list_moto_routes(local_id: Optional[str] = None) -> list[ComandaRutaOut]:
    """
    Lista comandas de ruta para moto leyendo desde comandas_ruta + comanda_paradas
    en Supabase sin consultas N+1 (select relacional / batch por lotes + carga por
    lote de pedidos), con fallback seguro a _MEMORY_ROUTES.
    """
    client = get_supabase_client()
    if client:
        try:
            res = (
                client.table("comandas_ruta")
                .select("*, comanda_paradas(*)")
                .order("created_at", desc=True)
                .execute()
            )
            rows = getattr(res, "data", None)
            if isinstance(rows, list):
                valid_rows = [r for r in rows if isinstance(r, dict) and r.get("id")]
                paradas_by_route = _fetch_paradas_grouped_by_route(client, valid_rows)

                all_pedido_ids = [
                    str(p_row["pedido_id"])
                    for p_list in paradas_by_route.values()
                    for p_row in p_list
                    if p_row.get("pedido_id")
                ]
                orders_by_id = get_orders_by_ids(all_pedido_ids)

                routes: list[ComandaRutaOut] = []
                for row in valid_rows:
                    comanda_id = str(row["id"])
                    paradas_list = paradas_by_route.get(comanda_id, [])
                    paradas_out: list[ParadaComandaOut] = []
                    route_orders: list[PedidoOut] = []

                    for p_row in paradas_list:
                        pedido_id = str(p_row["pedido_id"])
                        pedido = orders_by_id.get(pedido_id)
                        if pedido is not None:
                            route_orders.append(pedido)
                            parada = ParadaComandaOut(
                                pedido_id=pedido.id,
                                numero_pedido=pedido.numero_pedido,
                                orden_entrega=int(p_row.get("orden_entrega", len(paradas_out) + 1)),
                                cliente_nombre=pedido.cliente_nombre,
                                cliente_whatsapp=pedido.cliente_whatsapp,
                                direccion_entrega=pedido.direccion_entrega,
                                referencias=pedido.referencias,
                                zona_nombre=pedido.zona_nombre,
                                metodo_pago=pedido.metodo_pago,
                                total=pedido.total,
                                a_cobrar_efectivo=float(
                                    p_row.get(
                                        "cobrado_efectivo",
                                        pedido.total if pedido.metodo_pago == "efectivo" else 0.0,
                                    )
                                ),
                                estado_entrega=p_row.get("estado_entrega", "pendiente"),
                                pasos_retiro=_build_pasos_retiro([pedido]),
                            )
                        else:
                            cobro = float(p_row.get("cobrado_efectivo", 0.0))
                            parada = ParadaComandaOut(
                                pedido_id=pedido_id,
                                numero_pedido=0,
                                orden_entrega=int(p_row.get("orden_entrega", len(paradas_out) + 1)),
                                cliente_nombre="Cliente",
                                cliente_whatsapp="",
                                direccion_entrega="",
                                metodo_pago="efectivo" if cobro > 0 else "transferencia",
                                total=cobro,
                                a_cobrar_efectivo=cobro,
                                estado_entrega=p_row.get("estado_entrega", "pendiente"),
                                pasos_retiro=[],
                            )
                        paradas_out.append(parada)

                    raw_pasos = row.get("pasos_retiro_json")
                    if isinstance(raw_pasos, list) and raw_pasos:
                        pasos_retiro = [PasoRetiroOut(**p) for p in raw_pasos]
                    elif route_orders:
                        pasos_retiro = _build_pasos_retiro(route_orders)
                    else:
                        pasos_retiro = []

                    comanda = ComandaRutaOut(
                        id=comanda_id,
                        codigo_ruta=str(row.get("codigo_ruta", "")),
                        local_origen_id=str(row.get("local_origen_id", "")),
                        repartidor_nombre=str(row.get("repartidor_nombre", "")),
                        moto_patente=str(row.get("moto_patente") or ""),
                        estado=row.get("estado", "en_camino"),
                        total_a_rendir_efectivo=float(row.get("total_a_rendir_efectivo", 0.0)),
                        paradas=paradas_out,
                        pasos_retiro=pasos_retiro,
                        resumen_whatsapp_moto=str(row.get("resumen_whatsapp_moto") or ""),
                    )
                    if not comanda.resumen_whatsapp_moto:
                        comanda.resumen_whatsapp_moto = build_whatsapp_moto_route(comanda)

                    if _route_matches_local(comanda, route_orders, local_id):
                        routes.append(comanda)
                return routes
        except Exception as exc:
            logger.warning(
                "Fallo lectura de comandas de ruta en Supabase, usando memoria: %s", exc
            )

    memory_routes = list(reversed(list(_MEMORY_ROUTES.values())))
    if not local_id or local_id.upper() in ("ALL", "TODOS"):
        return memory_routes

    filtered: list[ComandaRutaOut] = []
    for comanda in memory_routes:
        route_orders = [
            o
            for o in (
                order_service._MEMORY_ORDERS.get(p.pedido_id)
                for p in comanda.paradas
            )
            if o is not None
        ]
        if _route_matches_local(comanda, route_orders, local_id):
            filtered.append(comanda)
    return filtered


def _resolve_target_unit_id_and_code(target_local: str) -> tuple[str, Optional[str]]:
    normalized = target_local.strip()
    upper = normalized.upper()
    if upper in _ALIAS_TO_CODE or upper in {code for code, _, _ in PICKUP_UNIT_ORDER}:
        unit = resolve_business_unit(local_codigo=upper)
        return unit.id, unit.codigo
    for code, _, _ in PICKUP_UNIT_ORDER:
        unit = resolve_business_unit(local_codigo=code)
        if unit.id == normalized:
            return unit.id, unit.codigo
    return normalized, None


def _compute_order_cash_contribution(
    order: PedidoOut,
    target_local: Optional[str],
) -> tuple[float, float, float]:
    """
    Calcula (facturacion_productos, envio, venta_bruta) de un pedido para la caja.
    Cuando target_local está especificado y el pedido es combinado (ítems de varias unidades),
    suma únicamente los ítems de esa unidad con estado_item != 'sin_stock' sin imputar
    totales de otras unidades al local filtrado.
    """
    if not target_local:
        return (
            float(order.subtotal),
            float(order.costo_envio),
            float(order.total),
        )

    target_id, target_code = _resolve_target_unit_id_and_code(target_local)
    if not order.items:
        if order.local_id in (target_local, target_id):
            return float(order.subtotal), float(order.costo_envio), float(order.total)
        return 0.0, 0.0, 0.0

    item_unit_codes = {_resolve_item_unit_code(it) for it in order.items}
    is_combined = len(item_unit_codes) > 1 or (
        order.local_id not in (target_local, target_id)
    )

    productos_local = 0.0
    for item in order.items:
        if item.estado_item == "sin_stock" or item.cantidad_final <= 0:
            continue
        belongs = item.local_id in (target_local, target_id) or (
            target_code is not None and _resolve_item_unit_code(item) == target_code
        )
        if not belongs:
            continue
        if item.precio_unitario > 0:
            item_amount = round(float(item.cantidad_final) * float(item.precio_unitario), 2)
        else:
            item_amount = float(item.subtotal_item or 0.0)
        productos_local += item_amount

    productos_local = round(productos_local, 2)
    if not is_combined:
        return productos_local, float(order.costo_envio), float(order.total)

    if order.local_id in (target_local, target_id):
        envio_local = float(order.costo_envio)
        bruto_local = round(max(0.0, productos_local + envio_local - float(order.descuento)), 2)
        return productos_local, envio_local, bruto_local

    return productos_local, 0.0, productos_local


def _resolve_cash_scope(local_id: Optional[str]) -> tuple[str, Optional[str]]:
    """
    Determina el alcance del cierre de caja en public.cierres_caja_diario (migración 012):
    - ('GLOBAL', None) cuando local_id es None / 'ALL' / 'TODOS'.
    - ('LOCAL', <uuid_local>) cuando corresponde a una unidad de negocio específica.
    """
    if not local_id or local_id.strip().upper() in ("ALL", "TODOS"):
        return "GLOBAL", None
    target_id, _ = _resolve_target_unit_id_and_code(local_id)
    return "LOCAL", target_id


def _cash_memory_key(local_id: Optional[str], fecha_operativa: str) -> tuple[str, str]:
    alcance, db_local_id = _resolve_cash_scope(local_id)
    scope_key = "GLOBAL" if alcance == "GLOBAL" else f"LOCAL:{db_local_id}"
    return (scope_key, fecha_operativa)


def _fetch_cash_close_row(
    client: Any,
    alcance: str,
    db_local_id: Optional[str],
    fecha_operativa: str,
) -> Optional[dict[str, Any]]:
    query = (
        client.table("cierres_caja_diario")
        .select("*")
        .eq("alcance", alcance)
        .eq("fecha_operativa", fecha_operativa)
    )
    if alcance == "LOCAL" and db_local_id is not None:
        query = query.eq("local_id", db_local_id)
    res = query.execute()
    rows = getattr(res, "data", None)
    if isinstance(rows, list) and rows and isinstance(rows[0], dict):
        return rows[0]
    return None


def calculate_daily_cash_close(
    local_id: Optional[str],
    fecha_operativa: str,
    total_efectivo_real: float = 0.0,
    observaciones: str = "",
    cerrar: bool = False,
) -> CierreCajaOut:
    """
    Consolida ventas por local y fecha operativa para el cierre de caja diario:
    pedidos entregados, facturación de productos (desglosada por ítem si hay pedidos
    combinados), ingresos por envío, transferencias verificadas vs pendientes y estado
    de cierre en Supabase (cierres_caja_diario).
    """
    target_local = None if not local_id or local_id.upper() in ("ALL", "TODOS") else local_id
    orders = [
        o
        for o in list_memory_orders(local_id=target_local, fecha=fecha_operativa)
        if o.estado in CONFIRMED_CASH_STATES
    ]

    cantidad_entregados = sum(1 for o in orders if o.estado == "entregado")
    facturacion_productos = 0.0
    ventas_brutas = 0.0
    envios = 0.0
    efectivo_esperado = 0.0
    transferencias = 0.0
    transferencias_verificadas = 0.0
    transferencias_pendientes = 0.0
    digital = 0.0

    for o in orders:
        prod_amt, envio_amt, bruto_amt = _compute_order_cash_contribution(o, target_local)
        facturacion_productos += prod_amt
        envios += envio_amt
        ventas_brutas += bruto_amt

        if o.metodo_pago == "efectivo":
            efectivo_esperado += bruto_amt
        elif o.metodo_pago == "transferencia":
            transferencias += bruto_amt
            if o.comprobante_verificado:
                transferencias_verificadas += bruto_amt
            else:
                transferencias_pendientes += bruto_amt
        elif o.metodo_pago in ("mercadopago", "debito"):
            digital += bruto_amt

    estado = "cerrada" if cerrar else "abierta"
    efectivo_real = total_efectivo_real if cerrar else efectivo_esperado
    obs_final = observaciones

    if not cerrar:
        found_closed_in_db = False
        alcance, db_local_id = _resolve_cash_scope(local_id)
        client = get_supabase_client()
        if client:
            try:
                cierre_row = _fetch_cash_close_row(
                    client,
                    alcance=alcance,
                    db_local_id=db_local_id,
                    fecha_operativa=fecha_operativa,
                )
                if cierre_row and cierre_row.get("estado") == "cerrada":
                    found_closed_in_db = True
                    estado = "cerrada"
                    if cierre_row.get("total_efectivo_real") is not None:
                        efectivo_real = float(cierre_row["total_efectivo_real"])
                    if cierre_row.get("observaciones"):
                        obs_final = str(cierre_row["observaciones"])
            except Exception as exc:
                logger.warning("No se pudo consultar cierre de caja en Supabase: %s", exc)

        if not found_closed_in_db:
            mem_key = _cash_memory_key(local_id, fecha_operativa)
            mem_cierre = _MEMORY_CASH_CLOSES.get(mem_key)
            if mem_cierre and mem_cierre.get("estado") == "cerrada":
                estado = "cerrada"
                efectivo_real = float(mem_cierre.get("total_efectivo_real", efectivo_real))
                obs_final = str(mem_cierre.get("observaciones") or obs_final)

    return CierreCajaOut(
        local_id=local_id or "ALL",
        fecha_operativa=fecha_operativa,
        estado=estado,
        cantidad_pedidos=len(orders),
        cantidad_entregados=cantidad_entregados,
        total_ventas_brutas=round(ventas_brutas, 2),
        total_facturacion_productos=round(facturacion_productos, 2),
        total_envios=round(envios, 2),
        total_efectivo_esperado=round(efectivo_esperado, 2),
        total_efectivo_real=round(efectivo_real, 2),
        total_transferencias=round(transferencias, 2),
        transferencias_verificadas=round(transferencias_verificadas, 2),
        transferencias_pendientes=round(transferencias_pendientes, 2),
        total_digital=round(digital, 2),
        diferencia=round(efectivo_real - efectivo_esperado, 2),
        observaciones=obs_final,
    )


def close_daily_cash(payload: CierreCajaRequest) -> CierreCajaOut:
    cierre = calculate_daily_cash_close(
        local_id=payload.local_id,
        fecha_operativa=payload.fecha_operativa,
        total_efectivo_real=payload.total_efectivo_real,
        observaciones=payload.observaciones,
        cerrar=True,
    )
    alcance, db_local_id = _resolve_cash_scope(payload.local_id)
    _MEMORY_CASH_CLOSES[_cash_memory_key(payload.local_id, payload.fecha_operativa)] = {
        "alcance": alcance,
        "local_id": db_local_id,
        "estado": "cerrada",
        "total_efectivo_real": cierre.total_efectivo_real,
        "observaciones": payload.observaciones,
    }
    client = get_supabase_client()
    if client:
        try:
            row = {
                "alcance": alcance,
                "local_id": db_local_id,
                "fecha_operativa": payload.fecha_operativa,
                "estado": "cerrada",
                "operador_cierre": payload.operador_cierre,
                "cantidad_entregados": cierre.cantidad_entregados,
                "total_ventas_brutas": cierre.total_ventas_brutas,
                "total_facturacion_productos": cierre.total_facturacion_productos,
                "total_envios": cierre.total_envios,
                "total_efectivo_esperado": cierre.total_efectivo_esperado,
                "total_efectivo_real": cierre.total_efectivo_real,
                "total_transferencias": cierre.total_transferencias,
                "transferencias_verificadas": cierre.transferencias_verificadas,
                "transferencias_pendientes": cierre.transferencias_pendientes,
                "total_digital": cierre.total_digital,
                "observaciones": payload.observaciones,
                "cerrado_at": datetime.now(ARG_TZ).isoformat(),
            }
            existing = _fetch_cash_close_row(
                client,
                alcance=alcance,
                db_local_id=db_local_id,
                fecha_operativa=payload.fecha_operativa,
            )
            if existing and existing.get("id"):
                client.table("cierres_caja_diario").update(row).eq(
                    "id", existing["id"]
                ).execute()
            else:
                client.table("cierres_caja_diario").insert(row).execute()
        except Exception as exc:
            logger.warning("No se pudo persistir cierre de caja en Supabase: %s", exc)
    return cierre


def export_daily_cash_csv(
    local_id: Optional[str] = None,
    fecha_operativa: Optional[str] = None,
) -> str:
    """Genera el texto CSV descargable con el resumen de pedidos del día para cierre de turno."""
    fecha = fecha_operativa or datetime.now(ARG_TZ).strftime("%Y-%m-%d")
    target_local = None if not local_id or local_id.upper() in ("ALL", "TODOS") else local_id
    orders = list_memory_orders(local_id=target_local, fecha=fecha)
    resumen = calculate_daily_cash_close(local_id=local_id or "ALL", fecha_operativa=fecha)

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(
        [
            "numero_pedido",
            "fecha_operativa",
            "cliente_nombre",
            "cliente_whatsapp",
            "estado",
            "unidades_negocio",
            "zona_nombre",
            "subtotal_productos",
            "costo_envio",
            "descuento",
            "total",
            "metodo_pago",
            "comprobante_verificado",
            "comprobante_nota",
            "demora_estimada_min",
        ]
    )

    for order in orders:
        writer.writerow(
            [
                order.numero_pedido,
                fecha,
                order.cliente_nombre,
                order.cliente_whatsapp,
                order.estado,
                "|".join(order.unidades_negocio),
                order.zona_nombre,
                f"{order.subtotal:.2f}",
                f"{order.costo_envio:.2f}",
                f"{order.descuento:.2f}",
                f"{order.total:.2f}",
                order.metodo_pago,
                "SI" if order.comprobante_verificado else "NO",
                order.comprobante_nota,
                order.demora_estimada_min,
            ]
        )

    writer.writerow([])
    writer.writerow(["RESUMEN CIERRE DE TURNO", fecha])
    writer.writerow(["cantidad_pedidos_activos", resumen.cantidad_pedidos])
    writer.writerow(["cantidad_entregados", resumen.cantidad_entregados])
    writer.writerow(["total_facturacion_productos", f"{resumen.total_facturacion_productos:.2f}"])
    writer.writerow(["total_envios", f"{resumen.total_envios:.2f}"])
    writer.writerow(["total_ventas_brutas", f"{resumen.total_ventas_brutas:.2f}"])
    writer.writerow(["total_efectivo_esperado", f"{resumen.total_efectivo_esperado:.2f}"])
    writer.writerow(["total_transferencias", f"{resumen.total_transferencias:.2f}"])
    writer.writerow(["transferencias_verificadas", f"{resumen.transferencias_verificadas:.2f}"])
    writer.writerow(["transferencias_pendientes", f"{resumen.transferencias_pendientes:.2f}"])
    writer.writerow(["total_digital", f"{resumen.total_digital:.2f}"])

    return output.getvalue()
