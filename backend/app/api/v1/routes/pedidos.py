from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query

from app.core.security import require_operator

from app.schemas.geo import GeoCheckRequest, GeoCheckResponse
from app.schemas.pedido import (
    AjusteStockRequest,
    ComprobanteUpdateRequest,
    ConfigPagoResponse,
    EstadoPedido,
    PedidoCreateRequest,
    PedidoEstadoUpdateRequest,
    PedidoOut,
)
from app.services.admin_service import get_system_config
from app.services.order_service import (
    adjust_order_items_for_stock,
    create_order,
    get_memory_order,
    list_memory_orders,
    update_order_payment_receipt,
    update_order_status,
)
from app.services.zone_service import evaluate_delivery_zone

router = APIRouter(prefix="/pedidos", tags=["Pedidos y Delivery"])


@router.get("/config-pago", response_model=ConfigPagoResponse)
def obtener_config_pago():
    sys_cfg = get_system_config()
    return ConfigPagoResponse(
        alias=sys_cfg.bank_alias,
        cbu=sys_cfg.bank_cbu,
        titular=sys_cfg.bank_titular,
        whatsapp_operaciones=sys_cfg.whatsapp_operaciones,
    )


@router.post("/cotizar-envio", response_model=GeoCheckResponse)
def cotizar_envio(payload: GeoCheckRequest):
    try:
        return evaluate_delivery_zone(
            lat=payload.lat,
            lng=payload.lng,
            direccion=payload.direccion,
            forzar_geocodificacion=payload.forzar_geocodificacion,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("", response_model=PedidoOut, status_code=201)
def crear_pedido(payload: PedidoCreateRequest):
    try:
        return create_order(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("", response_model=list[PedidoOut], dependencies=[Depends(require_operator)])
def listar_pedidos(
    local_id: Optional[str] = Query(default=None),
    estado: Optional[EstadoPedido] = Query(default=None),
    fecha: Optional[str] = Query(default=None, description="Fecha operativa YYYY-MM-DD"),
):
    return list_memory_orders(local_id=local_id, estado=estado, fecha=fecha)


@router.patch("/{pedido_id}/ajuste-stock", response_model=PedidoOut, dependencies=[Depends(require_operator)])
def ajustar_pedido_por_stock(pedido_id: str, payload: AjusteStockRequest):
    pedido = get_memory_order(pedido_id)
    if not pedido:
        raise HTTPException(status_code=404, detail="Pedido no encontrado")
    return adjust_order_items_for_stock(pedido, payload)


@router.patch("/{pedido_id}/estado", response_model=PedidoOut, dependencies=[Depends(require_operator)])
def actualizar_estado_pedido(
    pedido_id: str,
    payload: PedidoEstadoUpdateRequest,
    generar_mensaje_demora: bool = Query(default=False),
):
    pedido = get_memory_order(pedido_id)
    if not pedido:
        raise HTTPException(status_code=404, detail="Pedido no encontrado")
    return update_order_status(
        pedido,
        payload,
        generar_mensaje_demora=generar_mensaje_demora,
    )


@router.patch("/{pedido_id}/comprobante", response_model=PedidoOut, dependencies=[Depends(require_operator)])
def actualizar_comprobante_pedido(pedido_id: str, payload: ComprobanteUpdateRequest):
    pedido = get_memory_order(pedido_id)
    if not pedido:
        raise HTTPException(status_code=404, detail="Pedido no encontrado")
    return update_order_payment_receipt(pedido, payload)
