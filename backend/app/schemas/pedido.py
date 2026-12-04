from typing import Literal, Optional
from pydantic import BaseModel, Field


EstadoPedido = Literal[
    "pendiente",
    "confirmado",
    "en_preparacion",
    "ajuste_stock",
    "en_ruta",
    "entregado",
    "cancelado",
]
MetodoPago = Literal["efectivo", "transferencia", "mercadopago", "debito"]
EstadoItem = Literal["activo", "ajustado", "sin_stock"]


class PedidoItemCreate(BaseModel):
    producto_id: str
    nombre_snapshot: str
    cantidad_pedida: int = Field(gt=0)
    precio_unitario: float = Field(ge=0)
    requiere_cocina: bool = False
    local_id: Optional[str] = None
    local_codigo: Optional[str] = None
    unidad_negocio_codigo: Optional[str] = None
    local_nombre: Optional[str] = None


class PedidoItemOut(BaseModel):
    id: str
    producto_id: str
    nombre_snapshot: str
    cantidad_pedida: int
    cantidad_final: int
    precio_unitario: float
    subtotal_item: float
    estado_item: EstadoItem = "activo"
    motivo_ajuste: str = ""
    local_id: Optional[str] = None
    unidad_negocio_codigo: str = "RESTOBAR"
    local_codigo: str = ""
    local_nombre: str = ""


class PedidoCreateRequest(BaseModel):
    local_id: Optional[str] = None
    local_codigo: Optional[str] = None
    cliente_nombre: str = Field(min_length=2)
    cliente_whatsapp: str = Field(min_length=6)
    direccion_entrega: str = Field(min_length=4)
    referencias: str = ""
    lat: Optional[float] = Field(default=None, ge=-90, le=90)
    lng: Optional[float] = Field(default=None, ge=-180, le=180)
    metodo_pago: MetodoPago = "efectivo"
    paga_con: Optional[float] = Field(default=None, ge=0)
    descuento: float = Field(default=0, ge=0)
    observaciones: str = ""
    items: list[PedidoItemCreate] = Field(min_length=1)


class AjusteItemStockInput(BaseModel):
    item_id: str
    cantidad_final: int = Field(ge=0)
    motivo_ajuste: str = "Sin stock en local"


class AjusteStockRequest(BaseModel):
    operador: str = "operador"
    ajustes: list[AjusteItemStockInput] = Field(min_length=1)


class PedidoEstadoUpdateRequest(BaseModel):
    estado: EstadoPedido
    operador: str = "operador"
    demora_estimada_min: Optional[int] = Field(default=None, ge=0, le=300)
    generar_mensaje_demora: bool = False


class ComprobanteUpdateRequest(BaseModel):
    comprobante_verificado: bool
    comprobante_nota: str = ""
    operador: str = "operador"


class PedidoOut(BaseModel):
    id: str
    numero_pedido: int
    local_id: str
    local_codigo: str = ""
    unidades_negocio: list[str] = Field(default_factory=list)
    cliente_nombre: str
    cliente_whatsapp: str
    estado: EstadoPedido
    direccion_entrega: str
    referencias: str = ""
    lat: float
    lng: float
    es_dentro_perimetro: bool
    zona_nombre: str
    subtotal: float
    costo_envio: float
    descuento: float
    total: float
    metodo_pago: MetodoPago
    paga_con: Optional[float] = None
    vuelto: float = 0.0
    demora_estimada_min: int = 35
    comprobante_verificado: bool = False
    comprobante_nota: str = ""
    resumen_whatsapp: str = ""
    mensaje_whatsapp_demora: str = ""
    observaciones: str = ""
    created_at: Optional[str] = None
    items: list[PedidoItemOut] = Field(default_factory=list)


class ConfigPagoResponse(BaseModel):
    alias: str
    cbu: str
    titular: str
    whatsapp_operaciones: str
