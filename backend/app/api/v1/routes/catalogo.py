from typing import Optional
from fastapi import APIRouter, Query

from app.core.supabase_client import get_supabase_client
from app.schemas.admin import CategoriaOut
from app.schemas.catalogo import EstadoHorarioResponse, LocalSchema, ProductoSchema
from app.services.catalog_service import (
    _ALIAS_TO_CODE,
    DEFAULT_LOCALES,
    get_unit_horario_schema,
    list_active_locales,
    list_active_products,
    list_categories,
)
from app.services.schedule_service import evaluate_local_schedule

router = APIRouter(prefix="/catalogo", tags=["Catálogo y Locales"])


def _catalog_supabase_arg():
    return get_supabase_client()


@router.get("/locales", response_model=list[LocalSchema])
def listar_locales():
    return list_active_locales(supabase_client=_catalog_supabase_arg())


@router.get("/categorias", response_model=list[CategoriaOut])
def listar_categorias():
    return list_categories(supabase_client=_catalog_supabase_arg())


@router.get("/locales/{local_id}/horario", response_model=EstadoHorarioResponse)
def estado_horario_local(local_id: str):
    sb_arg = _catalog_supabase_arg()
    locales_list = list_active_locales(supabase_client=sb_arg)
    locales = {loc.id: loc for loc in locales_list}
    local = locales.get(local_id)
    if not local:
        # También permitir búsqueda por código (SHOP_SHELL, PANADERIA_PASTELERIA, RESTOBAR)
        by_code = {loc.codigo.upper(): loc for loc in locales_list}
        raw_code = local_id.strip().upper()
        normalized = _ALIAS_TO_CODE.get(raw_code, raw_code)
        local = by_code.get(normalized) or by_code.get(raw_code) or DEFAULT_LOCALES[2]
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
