from datetime import datetime
from typing import Any, Optional
from zoneinfo import ZoneInfo

from app.core.config import settings
from app.schemas.admin import CategoriaOut
from app.schemas.catalogo import HorarioLocalSchema, LocalSchema, ProductoSchema
from app.services.schedule_service import evaluate_local_schedule, parse_hhmm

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


def list_active_locales(supabase_client: Any = _UNSET) -> list[LocalSchema]:
    """
    Obtiene las unidades de negocio vigentes desde Supabase/memoria y fusiona
    los horarios actualizados desde admin_service.
    """
    from app.services import admin_service

    locales = admin_service.get_business_units(supabase_client=supabase_client)
    schedules = admin_service.list_unit_schedules(supabase_client=supabase_client)
    sched_by_id = {s.local_id: s for s in schedules}
    sched_by_code = {s.local_codigo.upper(): s for s in schedules}

    merged: list[LocalSchema] = []
    for loc in locales:
        loc_copy = loc.model_copy()
        sched = sched_by_id.get(loc.id) or sched_by_code.get(loc.codigo.upper())
        if sched is not None:
            loc_copy.horario_apertura = sched.hora_apertura
            loc_copy.horario_cierre = sched.hora_cierre
            loc_copy.hora_corte_cocina = sched.hora_corte_cocina
            loc_copy.activo = sched.activo
        merged.append(loc_copy)
    return merged


def get_unit_horario_schema(
    local: LocalSchema,
    now: Optional[datetime] = None,
    supabase_client: Any = _UNSET,
) -> HorarioLocalSchema:
    """Construye el HorarioLocalSchema vigente para la unidad indicada."""
    from app.services import admin_service

    tz = ZoneInfo(settings.TIMEZONE)
    current_dt = (
        now.astimezone(tz)
        if now and now.tzinfo
        else (now.replace(tzinfo=tz) if now else datetime.now(tz))
    )
    schedules = admin_service.list_unit_schedules(supabase_client=supabase_client)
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


def list_active_products(
    local_id: Optional[str] = None,
    local_codigo: Optional[str] = None,
    supabase_client: Any = _UNSET,
) -> list[ProductoSchema]:
    """
    Lista productos activos desde admin_service / Supabase y calcula su disponibilidad
    en tiempo real contra los horarios vigentes de cada comercio.
    """
    from app.services import admin_service

    locales_list = list_active_locales(supabase_client=supabase_client)
    locales_by_id = {loc.id: loc for loc in locales_list}
    estados_by_id = {
        loc.id: evaluate_local_schedule(
            local_id=loc.id,
            local_nombre=loc.nombre,
            local_tipo=loc.tipo,
            horario=get_unit_horario_schema(loc, supabase_client=supabase_client),
            local_codigo=loc.codigo,
        )
        for loc in locales_list
    }

    all_products = admin_service.list_products_admin(
        local_id=local_id,
        supabase_client=supabase_client,
    )
    productos: list[ProductoSchema] = []
    for base_prod in all_products:
        if not base_prod.activo:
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
                horario=get_unit_horario_schema(loc, supabase_client=supabase_client),
                local_codigo=loc.codigo,
            )

        if estado is not None:
            prod.disponible_ahora = estado.local_abierto and (
                not prod.requiere_cocina or estado.cocina_habilitada
            )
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
