from typing import Optional
from pydantic import BaseModel, Field


class GeoCheckRequest(BaseModel):
    lat: Optional[float] = Field(default=None, ge=-90, le=90)
    lng: Optional[float] = Field(default=None, ge=-180, le=180)
    direccion: str = ""
    forzar_geocodificacion: bool = False


class GeoCheckResponse(BaseModel):
    es_dentro_perimetro: bool
    zona_codigo: str
    zona_nombre: str
    costo_envio: float = Field(ge=0)
    tarifa_estandar: float = Field(default=1500.0, ge=0)
    recargo_fuera_perimetro: float = Field(default=0.0, ge=0)
    tiempo_estimado_min: int = Field(ge=1)
    detalle_perimetro: str
    lat: float = -35.6375
    lng: float = -59.7788
    direccion_resuelta: str = ""
    fuente_geocodificacion: str = "coordenadas_manuales"
    perimetro_poligono: list[list[float]] = Field(default_factory=list)
