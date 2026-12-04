from typing import Optional
from fastapi import APIRouter, Query
from app.core.supabase_client import get_supabase_client
from app.schemas.catalogo import EstadoHorarioResponse, LocalSchema, ProductoSchema
from app.services.catalog_service import DEFAULT_LOCALES, DEFAULT_PRODUCTOS, get_default_locales
from app.services.schedule_service import evaluate_local_schedule

router = APIRouter(prefix="/catalogo", tags=["Catálogo y Locales"])


@router.get("/locales", response_model=list[LocalSchema])
def listar_locales():
    client = get_supabase_client()
    if client:
        try:
            res = client.table("locales").select("*").eq("activo", True).execute()
            if res.data and len(res.data) >= 3:
                return [LocalSchema(**row) for row in res.data]
        except Exception:
            pass
    return get_default_locales()


@router.get("/locales/{local_id}/horario", response_model=EstadoHorarioResponse)
def estado_horario_local(local_id: str):
    locales = {loc.id: loc for loc in listar_locales()}
    local = locales.get(local_id)
    if not local:
        # También permitir búsqueda por código (SHOP_SHELL, PANADERIA_PASTELERIA, RESTOBAR)
        by_code = {loc.codigo: loc for loc in listar_locales()}
        local = by_code.get(local_id.upper(), DEFAULT_LOCALES[2])
    return evaluate_local_schedule(
        local_id=local.id,
        local_nombre=local.nombre,
        local_tipo=local.tipo,
        local_codigo=local.codigo,
    )


@router.get("/productos", response_model=list[ProductoSchema])
def listar_productos(
    local_id: Optional[str] = Query(default=None),
    local_codigo: Optional[str] = Query(default=None),
):
    locales_list = listar_locales()
    locales_by_id = {loc.id: loc for loc in locales_list}
    estados_by_id = {
        loc.id: evaluate_local_schedule(
            local_id=loc.id,
            local_nombre=loc.nombre,
            local_tipo=loc.tipo,
            local_codigo=loc.codigo,
        )
        for loc in locales_list
    }

    productos: list[ProductoSchema] = []
    for base_prod in DEFAULT_PRODUCTOS:
        if local_id and base_prod.local_id != local_id:
            continue
        if local_codigo and base_prod.local_codigo.upper() != local_codigo.strip().upper():
            continue

        prod = base_prod.model_copy()
        estado = estados_by_id.get(prod.local_id)
        if estado is None and prod.local_id in locales_by_id:
            loc = locales_by_id[prod.local_id]
            estado = evaluate_local_schedule(
                local_id=loc.id,
                local_nombre=loc.nombre,
                local_tipo=loc.tipo,
                local_codigo=loc.codigo,
            )

        if estado is not None:
            prod.disponible_ahora = estado.local_abierto and (
                not prod.requiere_cocina or estado.cocina_habilitada
            )
        productos.append(prod)
    return productos
