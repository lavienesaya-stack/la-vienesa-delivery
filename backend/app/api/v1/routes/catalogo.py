from typing import Optional
from fastapi import APIRouter, Query

from app.core.supabase_client import get_supabase_client
from app.schemas.catalogo import EstadoHorarioResponse, LocalSchema, ProductoSchema
from app.services.catalog_service import (
    _UNSET,
    DEFAULT_LOCALES,
    get_unit_horario_schema,
    list_active_locales,
    list_active_products,
)
from app.services.schedule_service import evaluate_local_schedule

router = APIRouter(prefix="/catalogo", tags=["Catálogo y Locales"])


def _catalog_supabase_arg():
    client = get_supabase_client()
    return None if client is None else _UNSET


@router.get("/locales", response_model=list[LocalSchema])
def listar_locales():
    return list_active_locales(supabase_client=_catalog_supabase_arg())


@router.get("/locales/{local_id}/horario", response_model=EstadoHorarioResponse)
def estado_horario_local(local_id: str):
    sb_arg = _catalog_supabase_arg()
    locales_list = list_active_locales(supabase_client=sb_arg)
    locales = {loc.id: loc for loc in locales_list}
    local = locales.get(local_id)
    if not local:
        # También permitir búsqueda por código (SHOP_SHELL, PANADERIA_PASTELERIA, RESTOBAR)
        by_code = {loc.codigo.upper(): loc for loc in locales_list}
        local = by_code.get(local_id.strip().upper(), DEFAULT_LOCALES[2])
    horario = get_unit_horario_schema(local, supabase_client=sb_arg)
    return evaluate_local_schedule(
        local_id=local.id,
        local_nombre=local.nombre,
        local_tipo=local.tipo,
        horario=horario,
        local_codigo=local.codigo,
    )


@router.get("/productos", response_model=list[ProductoSchema])
def listar_productos(
    local_id: Optional[str] = Query(default=None),
    local_codigo: Optional[str] = Query(default=None),
):
    return list_active_products(
        local_id=local_id,
        local_codigo=local_codigo,
        supabase_client=_catalog_supabase_arg(),
    )
