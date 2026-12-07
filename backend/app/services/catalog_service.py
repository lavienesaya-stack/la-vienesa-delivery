import logging
from datetime import datetime, time
from typing import Any, Optional
from zoneinfo import ZoneInfo

from app.core.config import settings
from app.core.supabase_client import get_supabase_client
from app.schemas.admin import CategoriaOut
from app.schemas.catalogo import HorarioLocalSchema, LocalSchema, ProductoSchema
from app.services.schedule_service import (
    _default_schedule_for_unit,
    evaluate_local_schedule,
    parse_hhmm,
)

logger = logging.getLogger(__name__)

SHOP_SHELL_ID = "33333333-3333-3333-3333-333333333333"
PANADERIA_ID = "22222222-2222-2222-2222-222222222222"
RESTOBAR_ID = "11111111-1111-1111-1111-111111111111"

_UNSET: Any = object()


def get_default_locales() -> list[LocalSchema]:
    """Retorna las 3 unidades de negocio oficiales de La VienesaYa en Saladillo."""
    return [
        LocalSchema(
            id=SHOP_SHELL_ID,
            codigo="SHOP_SHELL",
            nombre="Shop Shell",
            tipo="sucursal",
            direccion="Ruta 205 y Av. Pereyra, Saladillo",
            lat=-35.6475,
            lng=-59.7910,
            telefono_whatsapp=settings.WHATSAPP_OPERACIONES,
            horario_apertura="07:00",
            horario_cierre="23:59",
            hora_corte_cocina=None,
        ),
        LocalSchema(
            id=PANADERIA_ID,
            codigo="PANADERIA_PASTELERIA",
            nombre="Panadería y Pastelería",
            tipo="panaderia",
            direccion="Av. Moreno 3100, Saladillo",
            lat=-35.6392,
            lng=-59.7811,
            telefono_whatsapp=settings.WHATSAPP_OPERACIONES,
            horario_apertura="07:00",
            horario_cierre="22:00",
            hora_corte_cocina=None,
        ),
        LocalSchema(
            id=RESTOBAR_ID,
            codigo="RESTOBAR",
            nombre="Restobar",
            tipo="restobar",
            direccion="Moreno y Mitre, Saladillo",
            lat=-35.6378,
            lng=-59.7785,
            telefono_whatsapp=settings.WHATSAPP_OPERACIONES,
            horario_apertura="07:00",
            horario_cierre="23:59",
            hora_corte_cocina=settings.RESTOBAR_KITCHEN_CUTOFF,
        ),
    ]


DEFAULT_LOCALES: list[LocalSchema] = get_default_locales()

_ALIAS_TO_CODE = {
    "SHOP_SHELL": "SHOP_SHELL",
    "PANADERIA_PASTELERIA": "PANADERIA_PASTELERIA",
    "PANADERIA_CENTRAL": "PANADERIA_PASTELERIA",
    "RESTOBAR": "RESTOBAR",
    "RESTOBAR_CENTRO": "RESTOBAR",
}


DEFAULT_PRODUCTOS: list[ProductoSchema] = [
    # --- SHOP SHELL (sucursal) ---
    ProductoSchema(
        id="bbbb1111-1111-1111-1111-111111111111",
        sku="SHP-CAF-MED",
        nombre="Combo Café con Leche + 3 Medialunas",
        descripcion="Café espresso Shell Select con 3 medialunas recién horneadas",
        categoria_id="cat-shop",
        categoria_nombre="Shop Shell • Cafetería & Al Paso",
        local_id=SHOP_SHELL_ID,
        local_codigo="SHOP_SHELL",
        local_nombre="Shop Shell",
        precio_base=5200.0,
        requiere_cocina=False,
    ),
    ProductoSchema(
        id="bbbb2222-2222-2222-2222-222222222222",
        sku="SHP-SAN-MIG",
        nombre="Triple de Miga Jamón y Queso x4",
        descripcion="Pan de miga artesanal envasado en el día",
        categoria_id="cat-shop",
        categoria_nombre="Shop Shell • Cafetería & Al Paso",
        local_id=SHOP_SHELL_ID,
        local_codigo="SHOP_SHELL",
        local_nombre="Shop Shell",
        precio_base=6800.0,
        requiere_cocina=False,
    ),
    ProductoSchema(
        id="bbbb3333-3333-3333-3333-333333333333",
        sku="SHP-AGUA-15",
        nombre="Agua Mineral Sin Gas 1.5L",
        descripcion="Botella fría lista para llevar",
        categoria_id="cat-bebidas-shop",
        categoria_nombre="Shop Shell • Bebidas",
        local_id=SHOP_SHELL_ID,
        local_codigo="SHOP_SHELL",
        local_nombre="Shop Shell",
        precio_base=2500.0,
        requiere_cocina=False,
    ),
    # --- PANADERÍA Y PASTELERÍA ---
    ProductoSchema(
        id="aaaa4444-4444-4444-4444-444444444444",
        sku="PAN-FAC-DOC",
        nombre="Docena de Facturas Surtidas",
        descripcion="Medialunas de manteca, vigilantes y crema pastelera",
        categoria_id="cat-panaderia",
        categoria_nombre="Panadería y Pastelería",
        local_id=PANADERIA_ID,
        local_codigo="PANADERIA_PASTELERIA",
        local_nombre="Panadería y Pastelería",
        precio_base=6200.0,
        requiere_cocina=False,
    ),
    ProductoSchema(
        id="cccc1111-1111-1111-1111-111111111111",
        sku="PAN-TOR-CHOC",
        nombre="Porción Torta Chocotorta",
        descripcion="Porción abundante de pastelería artesanal",
        categoria_id="cat-pasteleria",
        categoria_nombre="Panadería y Pastelería",
        local_id=PANADERIA_ID,
        local_codigo="PANADERIA_PASTELERIA",
        local_nombre="Panadería y Pastelería",
        precio_base=5400.0,
        requiere_cocina=False,
    ),
    ProductoSchema(
        id="cccc2222-2222-2222-2222-222222222222",
        sku="PAN-CHIP-250",
        nombre="Chipá de Queso 250g",
        descripcion="Horneado en el día con queso semiduro",
        categoria_id="cat-panaderia",
        categoria_nombre="Panadería y Pastelería",
        local_id=PANADERIA_ID,
        local_codigo="PANADERIA_PASTELERIA",
        local_nombre="Panadería y Pastelería",
        precio_base=4300.0,
        requiere_cocina=False,
    ),
    # --- RESTOBAR ---
    ProductoSchema(
        id="aaaa1111-1111-1111-1111-111111111111",
        sku="HAM-COMP",
        nombre="Hamburguesa La Vienesa Completa",
        descripcion="Medallón doble, cheddar, panceta, huevo y papas fritas",
        categoria_id="cat-cocina",
        categoria_nombre="Restobar • Hamburguesas & Lomos (Cocina)",
        local_id=RESTOBAR_ID,
        local_codigo="RESTOBAR",
        local_nombre="Restobar",
        precio_base=9500.0,
        requiere_cocina=True,
    ),
    ProductoSchema(
        id="aaaa2222-2222-2222-2222-222222222222",
        sku="LOM-ESP",
        nombre="Lomo Completo en Pan Casero",
        descripcion="Bife de lomo, jamón, queso, lechuga, tomate, huevo y papas",
        categoria_id="cat-cocina",
        categoria_nombre="Restobar • Hamburguesas & Lomos (Cocina)",
        local_id=RESTOBAR_ID,
        local_codigo="RESTOBAR",
        local_nombre="Restobar",
        precio_base=12500.0,
        requiere_cocina=True,
    ),
    ProductoSchema(
        id="aaaa3333-3333-3333-3333-333333333333",
        sku="PIZ-MUZ",
        nombre="Pizza Muzzarella Grande",
        descripcion="8 porciones con salsa casera, muzzarella y aceitunas",
        categoria_id="cat-pizzas",
        categoria_nombre="Restobar • Pizzas & Empanadas (Cocina)",
        local_id=RESTOBAR_ID,
        local_codigo="RESTOBAR",
        local_nombre="Restobar",
        precio_base=10800.0,
        requiere_cocina=True,
    ),
    ProductoSchema(
        id="aaaa5555-5555-5555-5555-555555555555",
        sku="BEB-COCA15",
        nombre="Coca-Cola 1.5L",
        descripcion="Botella fría 1.5 litros",
        categoria_id="cat-bebidas",
        categoria_nombre="Restobar • Bebidas & Postres Fríos",
        local_id=RESTOBAR_ID,
        local_codigo="RESTOBAR",
        local_nombre="Restobar",
        precio_base=3800.0,
        requiere_cocina=False,
    ),
]


DEFAULT_CATEGORIES: list[CategoriaOut] = [
    CategoriaOut(
        id="cat-cocina",
        nombre="Restobar • Hamburguesas & Lomos (Cocina)",
        orden=1,
        requiere_cocina=True,
        activo=True,
    ),
    CategoriaOut(
        id="cat-pizzas",
        nombre="Restobar • Pizzas & Empanadas (Cocina)",
        orden=2,
        requiere_cocina=True,
        activo=True,
    ),
    CategoriaOut(
        id="cat-bebidas",
        nombre="Restobar • Bebidas & Postres Fríos",
        orden=3,
        requiere_cocina=False,
        activo=True,
    ),
    CategoriaOut(
        id="cat-panaderia",
        nombre="Panadería y Pastelería",
        orden=4,
        requiere_cocina=False,
        activo=True,
    ),
    CategoriaOut(
        id="cat-pasteleria",
        nombre="Pastelería Artesanal",
        orden=5,
        requiere_cocina=False,
        activo=True,
    ),
    CategoriaOut(
        id="cat-shop",
        nombre="Shop Shell • Cafetería & Al Paso",
        orden=6,
        requiere_cocina=False,
        activo=True,
    ),
    CategoriaOut(
        id="cat-bebidas-shop",
        nombre="Shop Shell • Bebidas",
        orden=7,
        requiere_cocina=False,
        activo=True,
    ),
]


def _resolve_client(supabase_client: Any = _UNSET) -> Any:
    return get_supabase_client() if supabase_client is _UNSET else supabase_client


def _format_hhmm(value: Any) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, time):
        return value.strftime("%H:%M")
    text = str(value).strip()
    if not text:
        return None
    if len(text) >= 5 and text[2] == ":":
        return text[:5]
    return text


def _fetch_locales_from_supabase(client: Any) -> Optional[list[LocalSchema]]:
    try:
        res = (
            client.table("locales")
            .select("*")
            .eq("activo", True)
            .order("nombre")
            .execute()
        )
        data = getattr(res, "data", None)
        if not data:
            logger.warning(
                "La tabla public.locales no devolvió filas activas en Supabase; usando DEFAULT_LOCALES."
            )
            return None

        locales: list[LocalSchema] = []
        for row in data:
            if not bool(row.get("activo", True)):
                continue
            codigo = str(row.get("codigo") or "").strip()
            tipo = str(row.get("tipo") or "sucursal").strip()
            if tipo not in ("restobar", "panaderia", "rotiseria", "sucursal"):
                tipo = "sucursal"
            default_open, default_close, default_cutoff = _default_schedule_for_unit(
                tipo, codigo
            )
            locales.append(
                LocalSchema(
                    id=str(row["id"]),
                    codigo=codigo,
                    nombre=str(row.get("nombre") or ""),
                    tipo=tipo,
                    direccion=str(row.get("direccion") or ""),
                    lat=float(row.get("lat") if row.get("lat") is not None else 0.0),
                    lng=float(row.get("lng") if row.get("lng") is not None else 0.0),
                    telefono_whatsapp=str(
                        row.get("telefono_whatsapp") or settings.WHATSAPP_OPERACIONES
                    ),
                    activo=bool(row.get("activo", True)),
                    horario_apertura=_format_hhmm(row.get("horario_apertura"))
                    or default_open.strftime("%H:%M"),
                    horario_cierre=_format_hhmm(row.get("horario_cierre"))
                    or default_close.strftime("%H:%M"),
                    hora_corte_cocina=(
                        _format_hhmm(row.get("hora_corte_cocina"))
                        if row.get("hora_corte_cocina") is not None
                        else (default_cutoff.strftime("%H:%M") if default_cutoff else None)
                    ),
                )
            )
        if not locales:
            logger.warning(
                "No quedaron locales activos tras filtrar public.locales; usando DEFAULT_LOCALES."
            )
            return None
        return locales
    except Exception as exc:
        logger.warning(
            "Error al leer public.locales desde Supabase, usando DEFAULT_LOCALES: %s",
            exc,
        )
        return None


def _fetch_horarios_from_supabase(
    client: Any,
    target_weekday: Optional[int] = None,
) -> dict[str, dict[str, Any]]:
    tz = ZoneInfo(settings.TIMEZONE)
    weekday = (
        target_weekday
        if target_weekday is not None
        else datetime.now(tz).weekday()
    )
    by_local: dict[str, dict[str, Any]] = {}
    try:
        res = client.table("horarios_local").select("*").execute()
        data = getattr(res, "data", None)
        if data:
            for row in data:
                lid = str(row.get("local_id") or "")
                if not lid:
                    continue
                existing = by_local.get(lid)
                row_day = row.get("dia_semana")
                if existing is None or (row_day is not None and int(row_day) == weekday):
                    by_local[lid] = row
    except Exception as exc:
        logger.warning(
            "Error al leer public.horarios_local desde Supabase, usando horarios por defecto: %s",
            exc,
        )
    return by_local


def _merge_locales_with_schedules(
    locales: list[LocalSchema],
    horarios_by_local: dict[str, dict[str, Any]],
) -> list[LocalSchema]:
    merged: list[LocalSchema] = []
    for loc in locales:
        loc_copy = loc.model_copy()
        row = horarios_by_local.get(loc.id)
        if row is not None:
            default_open, default_close, default_cutoff = _default_schedule_for_unit(
                loc.tipo, loc.codigo
            )
            loc_copy.horario_apertura = (
                _format_hhmm(row.get("hora_apertura")) or default_open.strftime("%H:%M")
            )
            loc_copy.horario_cierre = (
                _format_hhmm(row.get("hora_cierre")) or default_close.strftime("%H:%M")
            )
            if "hora_corte_cocina" in row:
                loc_copy.hora_corte_cocina = _format_hhmm(row.get("hora_corte_cocina"))
            else:
                loc_copy.hora_corte_cocina = (
                    default_cutoff.strftime("%H:%M") if default_cutoff else None
                )
            loc_copy.activo = bool(row.get("activo", True))
        merged.append(loc_copy)
    return merged


def _horario_schema_from_local(
    local: LocalSchema,
    current_dt: datetime,
) -> HorarioLocalSchema:
    return HorarioLocalSchema(
        dia_semana=current_dt.weekday(),
        hora_apertura=parse_hhmm(local.horario_apertura),
        hora_cierre=parse_hhmm(local.horario_cierre),
        hora_corte_cocina=(
            parse_hhmm(local.hora_corte_cocina) if local.hora_corte_cocina else None
        ),
        solo_delivery=False,
        activo=local.activo,
    )


def list_active_locales(supabase_client: Any = _UNSET) -> list[LocalSchema]:
    """
    Obtiene las unidades de negocio activas directamente desde public.locales y
    public.horarios_local en Supabase cuando está disponible, con fallback a
    admin_service / DEFAULT_LOCALES.
    """
    client = _resolve_client(supabase_client)
    if client:
        locales_from_supa = _fetch_locales_from_supabase(client)
        if locales_from_supa:
            horarios_by_local = _fetch_horarios_from_supabase(client)
            return _merge_locales_with_schedules(locales_from_supa, horarios_by_local)

    from app.services import admin_service

    locales = admin_service.get_business_units(supabase_client=None)
    schedules = admin_service.list_unit_schedules(supabase_client=None)
    sched_by_id = {s.local_id: s for s in schedules}
    sched_by_code = {s.local_codigo.upper(): s for s in schedules}

    merged: list[LocalSchema] = []
    for loc in locales:
        if not loc.activo:
            continue
        loc_copy = loc.model_copy()
        sched = sched_by_id.get(loc.id) or sched_by_code.get(loc.codigo.upper())
        if sched is not None:
            loc_copy.horario_apertura = sched.hora_apertura
            loc_copy.horario_cierre = sched.hora_cierre
            loc_copy.hora_corte_cocina = sched.hora_corte_cocina
            loc_copy.activo = sched.activo
        merged.append(loc_copy)
    return merged


def list_categories(supabase_client: Any = _UNSET) -> list[CategoriaOut]:
    """
    Lista las categorías activas directamente desde public.categorias en Supabase
    cuando hay cliente disponible, con fallback limpio a DEFAULT_CATEGORIES.
    """
    client = _resolve_client(supabase_client)
    if client:
        try:
            res = (
                client.table("categorias")
                .select("*")
                .eq("activo", True)
                .order("orden")
                .execute()
            )
            data = getattr(res, "data", None)
            if data:
                categorias = [
                    CategoriaOut(
                        id=str(row["id"]),
                        nombre=str(row.get("nombre") or ""),
                        orden=int(row.get("orden") if row.get("orden") is not None else 0),
                        requiere_cocina=bool(row.get("requiere_cocina", False)),
                        activo=bool(row.get("activo", True)),
                    )
                    for row in data
                    if bool(row.get("activo", True))
                ]
                if categorias:
                    return categorias
            logger.warning(
                "La tabla public.categorias no devolvió filas activas en Supabase; usando categorías base."
            )
        except Exception as exc:
            logger.warning(
                "Error al leer public.categorias desde Supabase, usando categorías base: %s",
                exc,
            )
    return [cat.model_copy() for cat in DEFAULT_CATEGORIES if cat.activo]


def get_unit_horario_schema(
    local: LocalSchema,
    now: Optional[datetime] = None,
    supabase_client: Any = _UNSET,
) -> HorarioLocalSchema:
    """Construye el HorarioLocalSchema vigente para la unidad indicada."""
    tz = ZoneInfo(settings.TIMEZONE)
    current_dt = (
        now.astimezone(tz)
        if now and now.tzinfo
        else (now.replace(tzinfo=tz) if now else datetime.now(tz))
    )

    client = _resolve_client(supabase_client)
    if client:
        horarios_by_local = _fetch_horarios_from_supabase(
            client, target_weekday=current_dt.weekday()
        )
        row = horarios_by_local.get(local.id)
        if row is not None:
            corte_str = _format_hhmm(row.get("hora_corte_cocina"))
            return HorarioLocalSchema(
                dia_semana=current_dt.weekday(),
                hora_apertura=parse_hhmm(
                    _format_hhmm(row.get("hora_apertura")) or local.horario_apertura
                ),
                hora_cierre=parse_hhmm(
                    _format_hhmm(row.get("hora_cierre")) or local.horario_cierre
                ),
                hora_corte_cocina=parse_hhmm(corte_str) if corte_str else None,
                solo_delivery=bool(row.get("solo_delivery", False)),
                activo=bool(row.get("activo", True)),
            )
        return _horario_schema_from_local(local, current_dt)

    from app.services import admin_service

    schedules = admin_service.list_unit_schedules(supabase_client=None)
    sched_by_id = {s.local_id: s for s in schedules}
    sched_by_code = {s.local_codigo.upper(): s for s in schedules}
    sched = sched_by_id.get(local.id) or sched_by_code.get(local.codigo.upper())

    if sched is not None:
        return HorarioLocalSchema(
            dia_semana=current_dt.weekday(),
            hora_apertura=parse_hhmm(sched.hora_apertura),
            hora_cierre=parse_hhmm(sched.hora_cierre),
            hora_corte_cocina=(
                parse_hhmm(sched.hora_corte_cocina) if sched.hora_corte_cocina else None
            ),
            solo_delivery=False,
            activo=sched.activo,
        )

    return _horario_schema_from_local(local, current_dt)


def _row_to_producto_schema(
    row: dict[str, Any],
    cats_by_id: dict[str, CategoriaOut],
    locales_by_id: dict[str, LocalSchema],
    locales_by_code: dict[str, LocalSchema],
) -> ProductoSchema:
    cat_id = str(row.get("categoria_id") or "")
    cat = cats_by_id.get(cat_id)
    embedded_cat = row.get("categorias")
    cat_name = (
        cat.nombre
        if cat
        else str(
            row.get("categoria_nombre")
            or (embedded_cat.get("nombre") if isinstance(embedded_cat, dict) else "")
            or ""
        )
    )

    loc_id = str(row.get("local_id") or "")
    raw_loc_code = str(row.get("local_codigo") or row.get("unidad_negocio_codigo") or "").strip()
    embedded_loc = row.get("locales")
    if not raw_loc_code and isinstance(embedded_loc, dict):
        raw_loc_code = str(embedded_loc.get("codigo") or "").strip()

    loc = locales_by_id.get(loc_id)
    if loc is None and raw_loc_code:
        normalized_code = _ALIAS_TO_CODE.get(raw_loc_code.upper(), raw_loc_code.upper())
        loc = locales_by_code.get(normalized_code) or locales_by_code.get(raw_loc_code.upper())

    resolved_local_id = loc.id if loc else loc_id
    resolved_local_code = loc.codigo if loc else raw_loc_code
    resolved_local_name = (
        loc.nombre
        if loc
        else str(
            row.get("local_nombre")
            or (embedded_loc.get("nombre") if isinstance(embedded_loc, dict) else "")
            or ""
        )
    )

    return ProductoSchema(
        id=str(row["id"]),
        sku=str(row.get("sku") or ""),
        nombre=str(row.get("nombre") or ""),
        descripcion=str(row.get("descripcion") or ""),
        categoria_id=cat_id,
        categoria_nombre=cat_name,
        local_id=resolved_local_id,
        local_codigo=resolved_local_code,
        local_nombre=resolved_local_name,
        precio_base=float(row.get("precio_base") if row.get("precio_base") is not None else 0.0),
        requiere_cocina=bool(row.get("requiere_cocina", False)),
        activo=bool(row.get("activo", True)),
        disponible_ahora=True,
        imagen_url=str(row.get("imagen_url") or ""),
    )


def _matches_filters(
    prod: ProductoSchema,
    local_id: Optional[str] = None,
    local_codigo: Optional[str] = None,
) -> bool:
    if local_id:
        target = local_id.strip()
        if target.upper() not in ("ALL", "TODOS"):
            normalized_target = _ALIAS_TO_CODE.get(target.upper(), target.upper())
            if (
                prod.local_id != target
                and prod.local_codigo.upper() not in (target.upper(), normalized_target)
            ):
                return False

    if local_codigo:
        raw_code = local_codigo.strip().upper()
        if raw_code not in ("ALL", "TODOS"):
            normalized_code = _ALIAS_TO_CODE.get(raw_code, raw_code)
            if prod.local_codigo.upper() not in (raw_code, normalized_code):
                return False

    return True


def list_active_products(
    local_id: Optional[str] = None,
    local_codigo: Optional[str] = None,
    supabase_client: Any = _UNSET,
) -> list[ProductoSchema]:
    """
    Lista productos activos directamente desde public.productos en Supabase cuando está
    disponible (mapeando categoría y local) y calcula su disponibilidad en tiempo real
    mediante evaluate_local_schedule() y los horarios vigentes. Si no hay cliente o falla
    la consulta, realiza fallback limpio a admin_service / DEFAULT_PRODUCTOS.
    """
    client = _resolve_client(supabase_client)
    locales_list = list_active_locales(supabase_client=client)
    locales_by_id = {loc.id: loc for loc in locales_list}
    locales_by_code = {loc.codigo.upper(): loc for loc in locales_list}

    tz = ZoneInfo(settings.TIMEZONE)
    current_dt = datetime.now(tz)
    estados_by_id: dict[str, Any] = {}
    estados_by_code: dict[str, Any] = {}
    for loc in locales_list:
        estado = evaluate_local_schedule(
            local_id=loc.id,
            local_nombre=loc.nombre,
            local_tipo=loc.tipo,
            horario=_horario_schema_from_local(loc, current_dt),
            local_codigo=loc.codigo,
        )
        estados_by_id[loc.id] = estado
        estados_by_code[loc.codigo.upper()] = estado

    source_products: Optional[list[ProductoSchema]] = None
    if client:
        try:
            res = (
                client.table("productos")
                .select("*")
                .eq("activo", True)
                .order("nombre")
                .execute()
            )
            data = getattr(res, "data", None)
            if data is not None:
                cats_by_id = {c.id: c for c in list_categories(supabase_client=client)}
                source_products = [
                    _row_to_producto_schema(
                        row=row,
                        cats_by_id=cats_by_id,
                        locales_by_id=locales_by_id,
                        locales_by_code=locales_by_code,
                    )
                    for row in data
                    if bool(row.get("activo", True))
                ]
        except Exception as exc:
            logger.warning(
                "Error al leer public.productos desde Supabase, usando DEFAULT_PRODUCTOS: %s",
                exc,
            )
            source_products = None

    if source_products is None:
        from app.services import admin_service

        source_products = admin_service.list_products_admin(
            local_id=local_id,
            supabase_client=None,
        )

    productos: list[ProductoSchema] = []
    for base_prod in source_products:
        if not base_prod.activo:
            continue
        if not _matches_filters(base_prod, local_id=local_id, local_codigo=local_codigo):
            continue

        prod = base_prod.model_copy()
        estado = estados_by_id.get(prod.local_id) or estados_by_code.get(
            prod.local_codigo.upper()
        )
        if estado is not None:
            prod.disponible_ahora = estado.local_abierto and (
                not prod.requiere_cocina or estado.cocina_habilitada
            )
        else:
            prod.disponible_ahora = False
        productos.append(prod)
    return productos


def resolve_business_unit(
    local_id: Optional[str] = None,
    local_codigo: Optional[str] = None,
    producto_id: Optional[str] = None,
) -> LocalSchema:
    """Resuelve la unidad de negocio a partir de codigo, id o producto_id."""
    from app.services import admin_service

    locales = get_default_locales()
    by_code = {loc.codigo: loc for loc in locales}
    by_id = {loc.id: loc for loc in locales}

    if local_codigo:
        normalized = _ALIAS_TO_CODE.get(local_codigo.strip().upper(), local_codigo.strip().upper())
        if normalized in by_code:
            return by_code[normalized]

    if local_id and local_id in by_id:
        return by_id[local_id]

    if producto_id:
        for prod in admin_service.list_products_admin(supabase_client=None):
            if prod.id == producto_id and prod.local_codigo in by_code:
                return by_code[prod.local_codigo]
        for prod in DEFAULT_PRODUCTOS:
            if prod.id == producto_id and prod.local_codigo in by_code:
                return by_code[prod.local_codigo]

    return by_code["RESTOBAR"]
