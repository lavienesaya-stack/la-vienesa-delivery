import re
from typing import Optional

from pydantic import BaseModel, Field, field_validator

_HHMM_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")


def _validate_hhmm(value: str, field_name: str) -> str:
    cleaned = value.strip()
    # Acepta HH:MM:SS y lo normaliza a HH:MM
    if len(cleaned) == 8 and cleaned[2] == ":" and cleaned[5] == ":":
        cleaned = cleaned[:5]
    if not _HHMM_RE.match(cleaned):
        raise ValueError(f"{field_name} debe tener formato HH:MM válido (00:00 a 23:59)")
    return cleaned


class ConfiguracionSistemaSchema(BaseModel):
    bank_alias: str = Field(min_length=2, max_length=100)
    bank_cbu: str = Field(min_length=6, max_length=40)
    bank_titular: str = Field(min_length=2, max_length=120)
    whatsapp_operaciones: str = Field(min_length=6, max_length=30)
    tarifa_envio_dentro: float = Field(ge=0)
    tarifa_envio_fuera: float = Field(ge=0)
    updated_by: str = Field(default="operador", max_length=80)


class HorarioUnidadAdminUpdate(BaseModel):
    hora_apertura: str
    hora_cierre: str
    hora_corte_cocina: Optional[str] = None
    activo: bool = True

    @field_validator("hora_apertura")
    @classmethod
    def validate_hora_apertura(cls, v: str) -> str:
        return _validate_hhmm(v, "hora_apertura")

    @field_validator("hora_cierre")
    @classmethod
    def validate_hora_cierre(cls, v: str) -> str:
        return _validate_hhmm(v, "hora_cierre")

    @field_validator("hora_corte_cocina")
    @classmethod
    def validate_hora_corte_cocina(cls, v: Optional[str]) -> Optional[str]:
        if v is None or not v.strip():
            return None
        return _validate_hhmm(v, "hora_corte_cocina")


class HorarioUnidadAdminOut(BaseModel):
    local_id: str
    local_codigo: str
    local_nombre: str
    local_tipo: str
    hora_apertura: str
    hora_cierre: str
    hora_corte_cocina: Optional[str] = None
    activo: bool = True


class CategoriaOut(BaseModel):
    id: str
    nombre: str
    orden: int = 0
    requiere_cocina: bool = False
    activo: bool = True


class ProductoAdminCreate(BaseModel):
    sku: str = Field(min_length=2, max_length=50)
    nombre: str = Field(min_length=2, max_length=140)
    descripcion: str = ""
    categoria_id: str = Field(min_length=1)
    local_id: str = Field(min_length=1)
    precio_base: float = Field(ge=0)
    requiere_cocina: bool = False
    activo: bool = True
    imagen_url: str = ""


class ProductoAdminUpdate(BaseModel):
    sku: Optional[str] = Field(default=None, min_length=2, max_length=50)
    nombre: Optional[str] = Field(default=None, min_length=2, max_length=140)
    descripcion: Optional[str] = None
    categoria_id: Optional[str] = Field(default=None, min_length=1)
    local_id: Optional[str] = Field(default=None, min_length=1)
    precio_base: Optional[float] = Field(default=None, ge=0)
    requiere_cocina: Optional[bool] = None
    activo: Optional[bool] = None
    imagen_url: Optional[str] = None
