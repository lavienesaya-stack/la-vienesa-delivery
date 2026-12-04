from typing import Literal, Optional
from pydantic import BaseModel, Field


class PasoRetiroOut(BaseModel):
    orden: int
    tipo: Literal["retiro", "entrega"]
    unidad_negocio_codigo: Optional[str] = None
    titulo: str
    direccion: str
    detalle: str = ""
    items: list[str] = Field(default_factory=list)
    cliente_nombre: Optional[str] = None
    cliente_whatsapp: Optional[str] = None
    referencias: Optional[str] = None
    zona_nombre: Optional[str] = None


class ParadaComandaOut(BaseModel):
    pedido_id: str
    numero_pedido: int
    orden_entrega: int
    cliente_nombre: str
    cliente_whatsapp: str
    direccion_entrega: str
    referencias: str = ""
    zona_nombre: str = ""
    metodo_pago: str
    total: float
    a_cobrar_efectivo: float
    estado_entrega: Literal["pendiente", "entregado", "no_encontrado"] = "pendiente"
    pasos_retiro: list[PasoRetiroOut] = Field(default_factory=list)


class ComandaRutaCreateRequest(BaseModel):
    local_origen_id: str
    repartidor_nombre: str = Field(min_length=2)
    moto_patente: str = ""
    pedido_ids: list[str] = Field(min_length=1)


class ComandaRutaOut(BaseModel):
    id: str
    codigo_ruta: str
    local_origen_id: str
    repartidor_nombre: str
    moto_patente: str = ""
    estado: Literal["armando", "en_camino", "finalizada"] = "armando"
    total_a_rendir_efectivo: float
    paradas: list[ParadaComandaOut] = Field(default_factory=list)
    pasos_retiro: list[PasoRetiroOut] = Field(default_factory=list)
    resumen_whatsapp_moto: str = ""


class CierreCajaRequest(BaseModel):
    local_id: str
    fecha_operativa: str  # YYYY-MM-DD
    operador_cierre: str = "operador"
    total_efectivo_real: float = Field(ge=0)
    observaciones: str = ""


class CierreCajaOut(BaseModel):
    local_id: str
    fecha_operativa: str
    estado: Literal["abierta", "cerrada"]
    cantidad_pedidos: int
    cantidad_entregados: int = 0
    total_ventas_brutas: float
    total_facturacion_productos: float = 0.0
    total_envios: float
    total_efectivo_esperado: float
    total_efectivo_real: float
    total_transferencias: float
    transferencias_verificadas: float = 0.0
    transferencias_pendientes: float = 0.0
    total_digital: float
    diferencia: float
    observaciones: str = ""
