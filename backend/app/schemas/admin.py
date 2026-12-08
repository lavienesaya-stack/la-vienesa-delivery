import re
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

_HHMM_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

RolOperador = Literal["admin", "operador", "supervisor"]


def _validate_email(value: str) -> str:
    cleaned = (value or "").strip().lower()
    if not cleaned or len(cleaned) > 160 or not _EMAIL_RE.match(cleaned):
        raise ValueError("Ingresá un email válido (ej. operador@lavienesaya.com.ar)")
    return cleaned


def _validate_optional_uuid(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    try:
        return str(UUID(cleaned))
    except ValueError as exc:
        raise ValueError("user_id debe ser un UUID válido de Supabase Auth") from exc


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


class OperadorAutorizadoOut(BaseModel):
    id: str
    user_id: Optional[str] = None
    email: str
    nombre: str = "Operador La Vienesa"
    rol: RolOperador = "operador"
    activo: bool = True
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class OperadorAutorizadoCreate(BaseModel):
    email: str = Field(min_length=5, max_length=160)
    nombre: str = Field(default="Operador La Vienesa", max_length=120)
    rol: RolOperador = "operador"
    activo: bool = True
    user_id: Optional[str] = None

    @field_validator("email")
    @classmethod
    def validate_email_field(cls, v: str) -> str:
        return _validate_email(v)

    @field_validator("nombre")
    @classmethod
    def validate_nombre_field(cls, v: str) -> str:
        cleaned = (v or "").strip()
        return cleaned or "Operador La Vienesa"

    @field_validator("user_id")
    @classmethod
    def validate_user_id_field(cls, v: Optional[str]) -> Optional[str]:
        return _validate_optional_uuid(v)


class OperadorAutorizadoUpdate(BaseModel):
    nombre: Optional[str] = Field(default=None, max_length=120)
    rol: Optional[RolOperador] = None
    activo: Optional[bool] = None
    user_id: Optional[str] = None

    @field_validator("nombre")
    @classmethod
    def validate_nombre_field(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("El nombre del operador no puede estar vacío")
        return cleaned

    @field_validator("user_id")
    @classmethod
    def validate_user_id_field(cls, v: Optional[str]) -> Optional[str]:
        return _validate_optional_uuid(v)
