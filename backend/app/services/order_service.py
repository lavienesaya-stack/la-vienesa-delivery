import logging
from datetime import datetime
from typing import Optional
from uuid import uuid4
from zoneinfo import ZoneInfo

from app.core.config import settings
from app.core.supabase_client import get_supabase_client
from app.schemas.catalogo import LocalSchema
from app.schemas.pedido import (
    AjusteStockRequest,
    ComprobanteUpdateRequest,
    PedidoCreateRequest,
    PedidoEstadoUpdateRequest,
    PedidoItemCreate,
    PedidoItemOut,
    PedidoOut,
)
from app.services.catalog_service import (
    _UNSET,
    DEFAULT_PRODUCTOS,
    get_unit_horario_schema,
    resolve_business_unit,
)
from app.services.schedule_service import evaluate_local_schedule, validate_items_against_schedule
from app.services.whatsapp_service import (
    build_whatsapp_delay_message,
    build_whatsapp_order_summary,
)
from app.services.zone_service import evaluate_delivery_zone

logger = logging.getLogger(__name__)
ARG_TZ = ZoneInfo(settings.TIMEZONE)

# Almacén en memoria para modo offline/desarrollo o fallback si Supabase no está disponible
_MEMORY_ORDERS: dict[str, PedidoOut] = {}
_ORDER_COUNTER = 1000


def _resolve_item_unit(item: PedidoItemCreate, payload: PedidoCreateRequest) -> LocalSchema:
    """Resuelve la unidad de negocio de un ítem permitiendo carritos multi-unidad."""
    item_code = item.unidad_negocio_codigo or item.local_codigo
    if item_code or item.local_id:
        return resolve_business_unit(
            local_id=item.local_id,
            local_codigo=item_code,
            producto_id=item.producto_id,
        )
    for prod in DEFAULT_PRODUCTOS:
        if prod.id == item.producto_id:
            return resolve_business_unit(local_codigo=prod.local_codigo)
    if payload.local_codigo or payload.local_id:
        return resolve_business_unit(
            local_id=payload.local_id,
            local_codigo=payload.local_codigo,
        )
    return resolve_business_unit(producto_id=item.producto_id)


def _extract_arg_date(iso_str: Optional[str]) -> Optional[str]:
    """Extrae la fecha YYYY-MM-DD en horario Argentina a partir de un timestamp ISO."""
    if not iso_str:
        return None
    try:
        normalized = iso_str.replace("Z", "+00:00")
        dt = datetime.fromisoformat(normalized)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=ARG_TZ)
        return dt.astimezone(ARG_TZ).strftime("%Y-%m-%d")
    except ValueError:
        return iso_str[:10] if len(iso_str) >= 10 else None


def _order_matches_filters(
    pedido: PedidoOut,
    local_id: Optional[str] = None,
    estado: Optional[str] = None,
    fecha: Optional[str] = None,
) -> bool:
    if local_id and local_id.upper() not in ("ALL", "TODOS"):
        matches_local = pedido.local_id == local_id or any(
            it.local_id == local_id for it in pedido.items
        )
        if not matches_local:
            return False
    if estado and pedido.estado != estado:
        return False
    if fecha and _extract_arg_date(pedido.created_at) != fecha:
        return False
    return True


def _persist_order_to_supabase(pedido: PedidoOut) -> None:
    """Persiste el pedido y sus ítems en Supabase si el cliente está disponible."""
    client = get_supabase_client()
    if not client:
        return

    try:
        order_row = {
            "id": pedido.id,
            "local_id": pedido.local_id,
            "cliente_nombre": pedido.cliente_nombre,
            "cliente_whatsapp": pedido.cliente_whatsapp,
            "estado": pedido.estado,
            "direccion_entrega": pedido.direccion_entrega,
            "referencias": pedido.referencias,
            "lat": pedido.lat,
            "lng": pedido.lng,
            "es_dentro_perimetro": pedido.es_dentro_perimetro,
            "subtotal": pedido.subtotal,
            "costo_envio": pedido.costo_envio,
            "descuento": pedido.descuento,
            "total": pedido.total,
            "metodo_pago": pedido.metodo_pago,
            "paga_con": pedido.paga_con,
            "vuelto": pedido.vuelto,
            "demora_estimada_min": pedido.demora_estimada_min,
            "comprobante_verificado": pedido.comprobante_verificado,
            "comprobante_nota": pedido.comprobante_nota,
            "resumen_whatsapp": pedido.resumen_whatsapp,
            "observaciones": pedido.observaciones,
        }
        res = client.table("pedidos").insert(order_row).execute()
        if getattr(res, "data", None):
            inserted = res.data[0]
            if isinstance(inserted, dict) and inserted.get("numero_pedido") is not None:
                pedido.numero_pedido = int(inserted["numero_pedido"])
                if inserted.get("created_at"):
                    pedido.created_at = str(inserted["created_at"])
                pedido.resumen_whatsapp = build_whatsapp_order_summary(
                    pedido, is_stock_adjustment=False
                )
                client.table("pedidos").update(
                    {"resumen_whatsapp": pedido.resumen_whatsapp}
                ).eq("id", pedido.id).execute()

        item_rows = [
            {
                "id": item.id,
                "pedido_id": pedido.id,
                "producto_id": item.producto_id,
                "nombre_snapshot": item.nombre_snapshot,
                "cantidad_pedida": item.cantidad_pedida,
                "cantidad_final": item.cantidad_final,
                "precio_unitario": item.precio_unitario,
                "estado_item": item.estado_item,
                "motivo_ajuste": item.motivo_ajuste,
                "local_id": item.local_id,
                "unidad_negocio_codigo": item.unidad_negocio_codigo,
            }
            for item in pedido.items
        ]
        if item_rows:
            client.table("pedido_items").insert(item_rows).execute()

        client.table("pedido_eventos_auditoria").insert(
            {
                "pedido_id": pedido.id,
                "tipo_evento": "creacion",
                "detalle_json": {
                    "unidades_negocio": pedido.unidades_negocio,
                    "total": pedido.total,
                },
                "operador": "cliente",
            }
        ).execute()
    except Exception as exc:
        logger.warning("No se pudo persistir el pedido %s en Supabase, usando memoria: %s", pedido.id, exc)


def _persist_stock_adjustment_to_supabase(pedido: PedidoOut, operador: str) -> None:
    """Actualiza el pedido ajustado y sus ítems en Supabase si está configurado."""
    client = get_supabase_client()
    if not client:
        return

    try:
        client.table("pedidos").update(
            {
                "estado": pedido.estado,
                "subtotal": pedido.subtotal,
                "total": pedido.total,
                "vuelto": pedido.vuelto,
                "resumen_whatsapp": pedido.resumen_whatsapp,
            }
        ).eq("id", pedido.id).execute()

        for item in pedido.items:
            client.table("pedido_items").update(
                {
                    "cantidad_final": item.cantidad_final,
                    "estado_item": item.estado_item,
                    "motivo_ajuste": item.motivo_ajuste,
                }
            ).eq("id", item.id).execute()

        client.table("pedido_eventos_auditoria").insert(
            {
                "pedido_id": pedido.id,
                "tipo_evento": "ajuste_sin_stock",
                "detalle_json": {"total_recalculado": pedido.total},
                "operador": operador,
            }
        ).execute()
    except Exception as exc:
        logger.warning("No se pudo actualizar ajuste de stock en Supabase para %s: %s", pedido.id, exc)


def _persist_status_update_to_supabase(pedido: PedidoOut, operador: str) -> None:
    """Actualiza estado y demora estimada del pedido en Supabase si está disponible."""
    client = get_supabase_client()
    if not client:
        return

    try:
        client.table("pedidos").update(
            {
                "estado": pedido.estado,
                "demora_estimada_min": pedido.demora_estimada_min,
            }
        ).eq("id", pedido.id).execute()

        client.table("pedido_eventos_auditoria").insert(
            {
                "pedido_id": pedido.id,
                "tipo_evento": "cambio_estado",
                "detalle_json": {
                    "estado": pedido.estado,
                    "demora_estimada_min": pedido.demora_estimada_min,
                },
                "operador": operador,
            }
        ).execute()
    except Exception as exc:
        logger.warning("No se pudo actualizar estado en Supabase para %s: %s", pedido.id, exc)


def _persist_receipt_update_to_supabase(pedido: PedidoOut, operador: str) -> None:
    """Actualiza estado de verificación de comprobante en Supabase si está disponible."""
    client = get_supabase_client()
    if not client:
        return

    try:
        client.table("pedidos").update(
            {
                "comprobante_verificado": pedido.comprobante_verificado,
                "comprobante_nota": pedido.comprobante_nota,
                "estado": pedido.estado,
            }
        ).eq("id", pedido.id).execute()

        client.table("pedido_eventos_auditoria").insert(
            {
                "pedido_id": pedido.id,
                "tipo_evento": "cambio_estado",
                "detalle_json": {
                    "accion": "verificacion_comprobante",
                    "comprobante_verificado": pedido.comprobante_verificado,
                    "comprobante_nota": pedido.comprobante_nota,
                },
                "operador": operador,
            }
        ).execute()
    except Exception as exc:
        logger.warning("No se pudo actualizar comprobante en Supabase para %s: %s", pedido.id, exc)


def _row_to_pedido_out(row: dict, items_rows: list[dict]) -> PedidoOut:
    """Convierte registros de Supabase en un esquema PedidoOut."""
    items_out: list[PedidoItemOut] = []
    unidades: list[str] = []
    for it in items_rows:
        unit = resolve_business_unit(
            local_id=str(it["local_id"]) if it.get("local_id") else None,
            local_codigo=it.get("unidad_negocio_codigo"),
            producto_id=str(it.get("producto_id", "")),
        )
        unit_code = str(it.get("unidad_negocio_codigo") or unit.codigo)
        if unit_code not in unidades:
            unidades.append(unit_code)
        cant_final = int(it.get("cantidad_final", 0))
        precio = float(it.get("precio_unitario", 0.0))
        subtotal_item = float(it.get("subtotal_item", round(cant_final * precio, 2)))
        items_out.append(
            PedidoItemOut(
                id=str(it["id"]),
                producto_id=str(it["producto_id"]),
                nombre_snapshot=str(it.get("nombre_snapshot", "")),
                cantidad_pedida=int(it.get("cantidad_pedida", cant_final)),
                cantidad_final=cant_final,
                precio_unitario=precio,
                subtotal_item=subtotal_item,
                estado_item=it.get("estado_item", "activo"),
                motivo_ajuste=str(it.get("motivo_ajuste") or ""),
                local_id=str(it["local_id"]) if it.get("local_id") else unit.id,
                unidad_negocio_codigo=unit_code,
                local_codigo=unit_code,
                local_nombre=unit.nombre,
            )
        )

    primary_unit = resolve_business_unit(local_id=str(row.get("local_id", "")))
    es_dentro = bool(row.get("es_dentro_perimetro", True))
    return PedidoOut(
        id=str(row["id"]),
        numero_pedido=int(row.get("numero_pedido", 0)),
        local_id=str(row.get("local_id", primary_unit.id)),
        local_codigo=primary_unit.codigo,
        unidades_negocio=unidades or [primary_unit.codigo],
        cliente_nombre=str(row.get("cliente_nombre", "")),
        cliente_whatsapp=str(row.get("cliente_whatsapp", "")),
        estado=row.get("estado", "pendiente"),
        direccion_entrega=str(row.get("direccion_entrega", "")),
        referencias=str(row.get("referencias") or ""),
        lat=float(row.get("lat", 0.0)),
        lng=float(row.get("lng", 0.0)),
        es_dentro_perimetro=es_dentro,
        zona_nombre=(
            "Dentro del Perímetro Urbano (Saladillo)"
            if es_dentro
            else "Fuera del Perímetro Urbano (Saladillo)"
        ),
        subtotal=float(row.get("subtotal", 0.0)),
        costo_envio=float(row.get("costo_envio", 0.0)),
        descuento=float(row.get("descuento", 0.0)),
        total=float(row.get("total", 0.0)),
        metodo_pago=row.get("metodo_pago", "efectivo"),
        paga_con=float(row["paga_con"]) if row.get("paga_con") is not None else None,
        vuelto=float(row.get("vuelto", 0.0)),
        demora_estimada_min=int(row.get("demora_estimada_min") or 35),
        comprobante_verificado=bool(row.get("comprobante_verificado", False)),
        comprobante_nota=str(row.get("comprobante_nota") or ""),
        resumen_whatsapp=str(row.get("resumen_whatsapp") or ""),
        observaciones=str(row.get("observaciones") or ""),
        created_at=str(row["created_at"]) if row.get("created_at") else None,
        items=items_out,
    )


def recalculate_order_totals(pedido: PedidoOut) -> PedidoOut:
    """
    Recalcula subtotal, total y vuelto considerando únicamente ítems con estado != 'sin_stock'.
    """
    subtotal = 0.0
    for item in pedido.items:
        if item.estado_item == "sin_stock" or item.cantidad_final == 0:
            item.estado_item = "sin_stock"
            item.cantidad_final = 0
            item.subtotal_item = 0.0
        else:
            item.subtotal_item = round(item.cantidad_final * item.precio_unitario, 2)
            subtotal += item.subtotal_item

    pedido.subtotal = round(subtotal, 2)
    pedido.total = round(max(0.0, pedido.subtotal + pedido.costo_envio - pedido.descuento), 2)

    if pedido.metodo_pago == "efectivo" and pedido.paga_con is not None and pedido.paga_con >= pedido.total:
        pedido.vuelto = round(pedido.paga_con - pedido.total, 2)
    else:
        pedido.vuelto = 0.0

    return pedido


def create_order(payload: PedidoCreateRequest, now: Optional[datetime] = None) -> PedidoOut:
    """
    Crea un pedido permitiendo combinar productos de las 3 unidades de negocio,
    validando el horario/cocina de cada ítem según su unidad, calculando zona/envío
    y persistiendo en Supabase con fallback en memoria.
    """
    global _ORDER_COUNTER

    resolved_items: list[tuple[PedidoItemCreate, LocalSchema]] = []
    items_by_unit: dict[str, tuple[LocalSchema, list[PedidoItemCreate]]] = {}

    for item in payload.items:
        unit = _resolve_item_unit(item, payload)
        resolved_items.append((item, unit))
        if unit.codigo not in items_by_unit:
            items_by_unit[unit.codigo] = (unit, [])
        items_by_unit[unit.codigo][1].append(item)

    # Validar horario y corte de cocina por cada unidad de negocio presente en el pedido
    sb_arg = None if get_supabase_client() is None else _UNSET
    for unit, unit_items in items_by_unit.values():
        horario_vigente = get_unit_horario_schema(unit, now=now, supabase_client=sb_arg)
        estado_horario = evaluate_local_schedule(
            local_id=unit.id,
            local_nombre=unit.nombre,
            local_tipo=unit.tipo,
            horario=horario_vigente,
            local_codigo=unit.codigo,
            now=now,
        )
        ok, msg = validate_items_against_schedule(
            [it.requiere_cocina for it in unit_items],
            estado_horario,
        )
        if not ok:
            raise ValueError(f"[{unit.nombre}] {msg}")

    geo = evaluate_delivery_zone(
        lat=payload.lat,
        lng=payload.lng,
        direccion=payload.direccion_entrega,
    )
    _ORDER_COUNTER += 1
    order_id = str(uuid4())

    primary_unit = (
        resolve_business_unit(local_id=payload.local_id, local_codigo=payload.local_codigo)
        if (payload.local_id or payload.local_codigo)
        else resolved_items[0][1]
    )

    created_at_dt = now.astimezone(ARG_TZ) if now else datetime.now(ARG_TZ)

    items_out = [
        PedidoItemOut(
            id=str(uuid4()),
            producto_id=item.producto_id,
            nombre_snapshot=item.nombre_snapshot,
            cantidad_pedida=item.cantidad_pedida,
            cantidad_final=item.cantidad_pedida,
            precio_unitario=item.precio_unitario,
            subtotal_item=round(item.cantidad_pedida * item.precio_unitario, 2),
            estado_item="activo",
            local_id=unit.id,
            unidad_negocio_codigo=unit.codigo,
            local_codigo=unit.codigo,
            local_nombre=item.local_nombre or unit.nombre,
        )
        for item, unit in resolved_items
    ]

    pedido = PedidoOut(
        id=order_id,
        numero_pedido=_ORDER_COUNTER,
        local_id=payload.local_id or primary_unit.id,
        local_codigo=primary_unit.codigo,
        unidades_negocio=list(items_by_unit.keys()),
        cliente_nombre=payload.cliente_nombre,
        cliente_whatsapp=payload.cliente_whatsapp,
        estado="pendiente",
        direccion_entrega=payload.direccion_entrega,
        referencias=payload.referencias,
        lat=geo.lat,
        lng=geo.lng,
        es_dentro_perimetro=geo.es_dentro_perimetro,
        zona_nombre=geo.zona_nombre,
        subtotal=0.0,
        costo_envio=geo.costo_envio,
        descuento=payload.descuento,
        total=0.0,
        metodo_pago=payload.metodo_pago,
        paga_con=payload.paga_con,
        vuelto=0.0,
        demora_estimada_min=35,
        comprobante_verificado=False,
        comprobante_nota="",
        observaciones=payload.observaciones,
        created_at=created_at_dt.isoformat(),
        items=items_out,
    )
    recalculate_order_totals(pedido)
    pedido.resumen_whatsapp = build_whatsapp_order_summary(pedido, is_stock_adjustment=False)

    _MEMORY_ORDERS[order_id] = pedido
    _persist_order_to_supabase(pedido)
    return pedido


def adjust_order_items_for_stock(pedido: PedidoOut, ajuste_req: AjusteStockRequest) -> PedidoOut:
    """
    Aplica ajustes por falta de stock (quita o reduce cantidades), recalcula totales,
    regenera el resumen de WhatsApp y sincroniza los cambios en Supabase si está disponible.
    """
    adjustments_by_id = {adj.item_id: adj for adj in ajuste_req.ajustes}
    any_change = False
    any_touched = False

    for item in pedido.items:
        if item.id not in adjustments_by_id:
            continue
        any_touched = True
        adj = adjustments_by_id[item.id]
        if adj.cantidad_final <= 0:
            item.cantidad_final = 0
            item.estado_item = "sin_stock"
            item.motivo_ajuste = adj.motivo_ajuste
            any_change = True
        elif adj.cantidad_final < item.cantidad_pedida:
            item.cantidad_final = adj.cantidad_final
            item.estado_item = "ajustado"
            item.motivo_ajuste = adj.motivo_ajuste
            any_change = True
        else:
            if item.cantidad_final != adj.cantidad_final or item.estado_item != "activo":
                any_change = True
            item.cantidad_final = adj.cantidad_final
            item.estado_item = "activo"
            item.motivo_ajuste = ""

    recalculate_order_totals(pedido)
    if any_change:
        pedido.estado = "ajuste_stock"
        pedido.resumen_whatsapp = build_whatsapp_order_summary(pedido, is_stock_adjustment=True)
    if any_change or any_touched:
        _MEMORY_ORDERS[pedido.id] = pedido
        _persist_stock_adjustment_to_supabase(pedido, operador=ajuste_req.operador)
    return pedido


def update_order_status(
    pedido: PedidoOut,
    payload: PedidoEstadoUpdateRequest,
    generar_mensaje_demora: bool = False,
) -> PedidoOut:
    """
    Actualiza el estado del pedido y su demora estimada en minutos, generando opcionalmente
    el mensaje de WhatsApp de demora y sincronizando con Supabase.
    """
    pedido.estado = payload.estado
    if payload.demora_estimada_min is not None:
        pedido.demora_estimada_min = payload.demora_estimada_min
    if payload.generar_mensaje_demora or generar_mensaje_demora:
        pedido.mensaje_whatsapp_demora = build_whatsapp_delay_message(pedido)

    _MEMORY_ORDERS[pedido.id] = pedido
    _persist_status_update_to_supabase(pedido, operador=payload.operador)
    return pedido


def update_order_payment_receipt(
    pedido: PedidoOut,
    payload: ComprobanteUpdateRequest,
) -> PedidoOut:
    """
    Actualiza el estado de verificación del comprobante de pago.
    Cuando el responsable confirma la recepción del comprobante, el pedido
    pasa automáticamente a estado 'confirmado' (habilitando Control de Caja y Comanda Moto).
    """
    pedido.comprobante_verificado = payload.comprobante_verificado
    pedido.comprobante_nota = payload.comprobante_nota
    if payload.comprobante_verificado and pedido.estado in ("pendiente", "ajuste_stock"):
        pedido.estado = "confirmado"

    _MEMORY_ORDERS[pedido.id] = pedido
    _persist_receipt_update_to_supabase(pedido, operador=payload.operador)
    return pedido


def _fetch_items_grouped_by_order(
    client,
    order_rows: list[dict],
) -> dict[str, list[dict]]:
    """
    Obtiene los ítems de un lote de pedidos evitando consultas N+1:
    1. Si PostgREST ya devolvió 'pedido_items' embebidos en las filas de pedidos, los usa directo.
    2. Caso contrario, ejecuta UNA sola consulta por lote (.in_('pedido_id', ids)).
    """
    grouped: dict[str, list[dict]] = {}
    missing_ids: list[str] = []

    for row in order_rows:
        oid = str(row["id"])
        embedded = row.get("pedido_items")
        if isinstance(embedded, list):
            grouped[oid] = embedded
        else:
            grouped[oid] = []
            missing_ids.append(oid)

    if not missing_ids:
        return grouped

    if len(missing_ids) == 1:
        items_res = (
            client.table("pedido_items")
            .select("*")
            .eq("pedido_id", missing_ids[0])
            .execute()
        )
    else:
        items_res = (
            client.table("pedido_items")
            .select("*")
            .in_("pedido_id", missing_ids)
            .execute()
        )

    items_data = getattr(items_res, "data", None)
    if isinstance(items_data, list):
        for item in items_data:
            if not isinstance(item, dict):
                continue
            pid = str(item.get("pedido_id") or "")
            if pid in grouped:
                grouped[pid].append(item)
    return grouped


def list_memory_orders(
    local_id: Optional[str] = None,
    estado: Optional[str] = None,
    fecha: Optional[str] = None,
) -> list[PedidoOut]:
    """
    Lista pedidos desde Supabase evitando consultas N+1 (select relacional con
    pedido_items embebidos o 1 sola consulta batch .in_('pedido_id', ids)), con
    fallback seguro en memoria y soporte para filtros local_id, estado y fecha.
    """
    client = get_supabase_client()
    if client:
        try:
            query = (
                client.table("pedidos")
                .select("*, pedido_items(*)")
                .order("numero_pedido", desc=True)
            )
            if estado:
                query = query.eq("estado", estado)
            if fecha:
                query = query.gte("created_at", f"{fecha}T00:00:00-03:00").lte(
                    "created_at", f"{fecha}T23:59:59.999999-03:00"
                )
            res = query.execute()
            rows = getattr(res, "data", None)
            if rows is not None:
                valid_rows = [r for r in rows if isinstance(r, dict) and r.get("id")]
                items_by_order = _fetch_items_grouped_by_order(client, valid_rows)
                orders: list[PedidoOut] = []
                for row in valid_rows:
                    pedido_out = _row_to_pedido_out(
                        row, items_by_order.get(str(row["id"]), [])
                    )
                    if _order_matches_filters(
                        pedido_out, local_id=local_id, estado=estado, fecha=fecha
                    ):
                        orders.append(pedido_out)
                return orders
        except Exception as exc:
            logger.warning("Fallo consulta de pedidos en Supabase, usando memoria: %s", exc)

    orders = [
        o
        for o in _MEMORY_ORDERS.values()
        if _order_matches_filters(o, local_id=local_id, estado=estado, fecha=fecha)
    ]
    return sorted(orders, key=lambda o: o.numero_pedido, reverse=True)


def get_orders_by_ids(pedido_ids: list[str]) -> dict[str, PedidoOut]:
    """
    Resuelve un lote de pedidos por ID en UNA sola consulta relacional (o batch)
    a Supabase sin N+1, completando con _MEMORY_ORDERS si alguno no estuviera
    o si Supabase falla.
    """
    unique_ids: list[str] = []
    seen: set[str] = set()
    for pid in pedido_ids:
        if pid and pid not in seen:
            seen.add(pid)
            unique_ids.append(pid)

    if not unique_ids:
        return {}

    result: dict[str, PedidoOut] = {}
    client = get_supabase_client()
    if client:
        try:
            if len(unique_ids) == 1:
                res = (
                    client.table("pedidos")
                    .select("*, pedido_items(*)")
                    .eq("id", unique_ids[0])
                    .execute()
                )
            else:
                res = (
                    client.table("pedidos")
                    .select("*, pedido_items(*)")
                    .in_("id", unique_ids)
                    .execute()
                )
            rows = getattr(res, "data", None)
            if isinstance(rows, list) and rows:
                valid_rows = [r for r in rows if isinstance(r, dict) and r.get("id")]
                items_by_order = _fetch_items_grouped_by_order(client, valid_rows)
                for row in valid_rows:
                    oid = str(row["id"])
                    pedido_out = _row_to_pedido_out(
                        row, items_by_order.get(oid, [])
                    )
                    _MEMORY_ORDERS[pedido_out.id] = pedido_out
                    result[pedido_out.id] = pedido_out
        except Exception as exc:
            logger.warning(
                "Fallo lectura por lote de pedidos en Supabase, usando memoria: %s",
                exc,
            )

    for pid in unique_ids:
        if pid not in result and pid in _MEMORY_ORDERS:
            result[pid] = _MEMORY_ORDERS[pid]

    return result


def get_order_by_id(pedido_id: str) -> Optional[PedidoOut]:
    """
    Obtiene un pedido por ID consultando Supabase (pedidos + pedido_items en una
    consulta relacional) cuando está disponible, con fallback seguro a _MEMORY_ORDERS.
    """
    if not pedido_id:
        return None
    return get_orders_by_ids([pedido_id]).get(pedido_id)


def get_memory_order(pedido_id: str) -> Optional[PedidoOut]:
    """Obtiene un pedido por ID desde memoria o Supabase."""
    if pedido_id in _MEMORY_ORDERS:
        return _MEMORY_ORDERS[pedido_id]

    return get_order_by_id(pedido_id)
