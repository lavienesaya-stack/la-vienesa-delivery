from typing import Optional

from app.core.config import settings
from app.schemas.catalogo import LocalSchema, ProductoSchema

SHOP_SHELL_ID = "33333333-3333-3333-3333-333333333333"
PANADERIA_ID = "22222222-2222-2222-2222-222222222222"
RESTOBAR_ID = "11111111-1111-1111-1111-111111111111"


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


def resolve_business_unit(
    local_id: Optional[str] = None,
    local_codigo: Optional[str] = None,
    producto_id: Optional[str] = None,
) -> LocalSchema:
    """Resuelve la unidad de negocio a partir de codigo, id o producto_id."""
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
        for prod in DEFAULT_PRODUCTOS:
            if prod.id == producto_id and prod.local_codigo in by_code:
                return by_code[prod.local_codigo]

    return by_code["RESTOBAR"]
