import csv
import io
import logging
from collections import defaultdict
from datetime import datetime
from typing import Optional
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
from app.services.catalog_service import _ALIAS_TO_CODE, resolve_business_unit
from app.services.order_service import get_memory_order, list_memory_orders
from app.services.whatsapp_service import build_whatsapp_moto_route

logger = logging.getLogger(__name__)
ARG_TZ = ZoneInfo(settings.TIMEZONE)

_MEMORY_ROUTES: dict[str, ComandaRutaOut] = {}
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


def create_moto_route(payload: ComandaRutaCreateRequest) -> ComandaRutaOut:
    """
    Arma una comanda de ruta para moto con paradas ordenadas, pasos de retiro en
    orden operativo estricto (Shop Shell -> Panadería -> Restobar -> Domicilio)
    y efectivo a rendir.
    """
    global _ROUTE_SEQ
    _ROUTE_SEQ += 1
    paradas: list[ParadaComandaOut] = []
    selected_orders: list[PedidoOut] = []
    total_efectivo = 0.0

    for idx, pedido_id in enumerate(payload.pedido_ids, start=1):
        pedido = get_memory_order(pedido_id)
        if not pedido:
            raise ValueError(f"Pedido {pedido_id} no encontrado.")
        a_cobrar = pedido.total if pedido.metodo_pago == "efectivo" else 0.0
        total_efectivo += a_cobrar
        pedido.estado = "en_ruta"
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

    comanda_id = str(uuid4())
    comanda = ComandaRutaOut(
        id=comanda_id,
        codigo_ruta=f"MOTO-{_ROUTE_SEQ:03d}",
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


def calculate_daily_cash_close(
    local_id: Optional[str],
    fecha_operativa: str,
    total_efectivo_real: float = 0.0,
    observaciones: str = "",
    cerrar: bool = False,
) -> CierreCajaOut:
    """
    Consolida ventas por local y fecha operativa para el cierre de caja diario:
    pedidos entregados, facturación de productos (subtotal), ingresos por envío,
    y transferencias verificadas vs pendientes de verificación.
    """
    target_local = None if not local_id or local_id.upper() in ("ALL", "TODOS") else local_id
    orders = [
        o
        for o in list_memory_orders(local_id=target_local, fecha=fecha_operativa)
        if o.estado != "cancelado"
    ]

    cantidad_entregados = sum(1 for o in orders if o.estado == "entregado")
    facturacion_productos = sum(o.subtotal for o in orders)
    ventas_brutas = sum(o.total for o in orders)
    envios = sum(o.costo_envio for o in orders)
    efectivo_esperado = sum(o.total for o in orders if o.metodo_pago == "efectivo")
    transferencias = sum(o.total for o in orders if o.metodo_pago == "transferencia")
    transferencias_verificadas = sum(
        o.total
        for o in orders
        if o.metodo_pago == "transferencia" and o.comprobante_verificado
    )
    transferencias_pendientes = sum(
        o.total
        for o in orders
        if o.metodo_pago == "transferencia" and not o.comprobante_verificado
    )
    digital = sum(o.total for o in orders if o.metodo_pago in ("mercadopago", "debito"))
    efectivo_real = total_efectivo_real if cerrar else efectivo_esperado

    return CierreCajaOut(
        local_id=local_id or "ALL",
        fecha_operativa=fecha_operativa,
        estado="cerrada" if cerrar else "abierta",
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
        observaciones=observaciones,
    )


def close_daily_cash(payload: CierreCajaRequest) -> CierreCajaOut:
    cierre = calculate_daily_cash_close(
        local_id=payload.local_id,
        fecha_operativa=payload.fecha_operativa,
        total_efectivo_real=payload.total_efectivo_real,
        observaciones=payload.observaciones,
        cerrar=True,
    )
    client = get_supabase_client()
    if client:
        try:
            client.table("cierres_caja_diario").upsert(
                {
                    "local_id": payload.local_id,
                    "fecha_operativa": payload.fecha_operativa,
                    "estado": "cerrada",
                    "operador_cierre": payload.operador_cierre,
                    "total_ventas_brutas": cierre.total_ventas_brutas,
                    "total_envios": cierre.total_envios,
                    "total_efectivo_esperado": cierre.total_efectivo_esperado,
                    "total_efectivo_real": cierre.total_efectivo_real,
                    "total_transferencias": cierre.total_transferencias,
                    "total_digital": cierre.total_digital,
                    "observaciones": payload.observaciones,
                    "cerrado_at": datetime.now(ARG_TZ).isoformat(),
                },
                on_conflict="local_id,fecha_operativa",
            ).execute()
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
