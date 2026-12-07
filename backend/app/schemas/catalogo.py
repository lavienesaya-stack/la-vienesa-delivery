from datetime import time
from typing import Literal, Optional
from pydantic import BaseModel, Field


class HorarioLocalSchema(BaseModel):
    dia_semana: int = Field(ge=0, le=6)
    hora_apertura: time
    hora_cierre: time
    hora_corte_cocina: Optional[time] = None
    solo_delivery: bool = False
    activo: bool = True


class LocalSchema(BaseModel):
    id: str
    codigo: str
    nombre: str
    tipo: Literal["restobar", "panaderia", "rotiseria", "sucursal"]
    direccion: str
    lat: float
    lng: float
    telefono_whatsapp: str
    activo: bool = True
    horario_apertura: str = "07:00"
    horario_cierre: str = "23:59"
    hora_corte_cocina: Optional[str] = None


class EstadoHorarioResponse(BaseModel):
    local_id: str
    local_codigo: str = ""
    local_nombre: str
    local_abierto: bool
    cocina_habilitada: bool
    hora_actual_arg: str
    mensaje: str


class ProductoSchema(BaseModel):
    id: str
    sku: str
    nombre: str
    descripcion: str = ""
    categoria_id: str
    categoria_nombre: str = ""
    local_id: str
    local_codigo: str
    local_nombre: str = ""
    precio_base: float = Field(ge=0)
    requiere_cocina: bool = False
    activo: bool = True
    disponible_ahora: bool = True
    imagen_url: str = ""
