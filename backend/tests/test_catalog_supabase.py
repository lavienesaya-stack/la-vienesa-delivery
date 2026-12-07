import logging
from datetime import datetime
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

from app.main import app
from app.services.catalog_service import (
    DEFAULT_CATEGORIES,
    DEFAULT_LOCALES,
    DEFAULT_PRODUCTOS,
    list_active_locales,
    list_active_products,
    list_categories,
)

client = TestClient(app)
ARG_TZ = ZoneInfo("America/Argentina/Buenos_Aires")


def _make_fixed_dt_cls(fixed_dt: datetime):
    class FixedDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            return fixed_dt.astimezone(tz) if tz else fixed_dt

    return FixedDateTime


def _build_supabase_mock(tables_data: dict[str, list[dict]], failing_tables: set[str] | None = None):
    mock_client = MagicMock()
    failing = failing_tables or set()

    def table_router(name: str):
        tbl = MagicMock()
        tbl.select.return_value = tbl
        tbl.eq.return_value = tbl
        tbl.order.return_value = tbl
        tbl.limit.return_value = tbl
        if name in failing:
            tbl.execute.side_effect = ConnectionError(f"Error de red en {name}")
        else:
            tbl.execute.return_value = MagicMock(data=tables_data.get(name, []))
        return tbl

    mock_client.table.side_effect = table_router
    return mock_client


def test_catalogo_supabase_real_reading_locales_categorias_productos():
    supa_locales = [
        {
            "id": "loc-uuid-shell",
            "codigo": "SHOP_SHELL",
            "nombre": "Shop Shell",
            "tipo": "sucursal",
            "direccion": "Ruta 205 y Av. Pereyra, Saladillo",
            "lat": -35.6305,
            "lng": -59.7685,
            "telefono_whatsapp": "5492344400000",
            "activo": True,
        },
        {
            "id": "loc-uuid-pan",
            "codigo": "PANADERIA_PASTELERIA",
            "nombre": "Panadería y Pastelería",
            "tipo": "panaderia",
            "direccion": "Av. Moreno 3100, Saladillo",
            "lat": -35.6392,
            "lng": -59.7811,
            "telefono_whatsapp": "5492344400000",
            "activo": True,
        },
        {
            "id": "loc-uuid-resto",
            "codigo": "RESTOBAR",
            "nombre": "Restobar",
            "tipo": "restobar",
            "direccion": "Moreno y Mitre, Saladillo",
            "lat": -35.6378,
            "lng": -59.7795,
            "telefono_whatsapp": "5492344400000",
            "activo": True,
        },
        {
            "id": "loc-uuid-legacy",
            "codigo": "RESTOBAR_CENTRO",
            "nombre": "Legacy Inactivo",
            "tipo": "restobar",
            "direccion": "San Martín",
            "lat": -35.63,
            "lng": -59.77,
            "telefono_whatsapp": "5492344400000",
            "activo": False,
        },
    ]
    supa_horarios = [
        {
            "local_id": "loc-uuid-shell",
            "dia_semana": 3,
            "hora_apertura": "07:00:00",
            "hora_cierre": "23:59:59",
            "hora_corte_cocina": None,
            "activo": True,
        },
        {
            "local_id": "loc-uuid-pan",
            "dia_semana": 3,
            "hora_apertura": "07:00:00",
            "hora_cierre": "22:00:00",
            "hora_corte_cocina": None,
            "activo": True,
        },
        {
            "local_id": "loc-uuid-resto",
            "dia_semana": 3,
            "hora_apertura": "07:00:00",
            "hora_cierre": "23:59:59",
            "hora_corte_cocina": "23:00:00",
            "activo": True,
        },
    ]
    supa_categorias = [
        {
            "id": "cat-uuid-hamb",
            "nombre": "Hamburguesas & Lomos (Cocina)",
            "orden": 1,
            "requiere_cocina": True,
            "activo": True,
        },
        {
            "id": "cat-uuid-beb",
            "nombre": "Bebidas & Postres Fríos",
            "orden": 2,
            "requiere_cocina": False,
            "activo": True,
        },
        {
            "id": "cat-uuid-inact",
            "nombre": "Categoría Inactiva",
            "orden": 99,
            "requiere_cocina": False,
            "activo": False,
        },
    ]
    supa_productos = [
        {
            "id": "prod-uuid-1",
            "sku": "HAM-SUPA",
            "nombre": "Hamburguesa Suprema",
            "descripcion": "Doble cheddar",
            "categoria_id": "cat-uuid-hamb",
            "local_id": "loc-uuid-resto",
            "precio_base": 9900.0,
            "requiere_cocina": True,
            "activo": True,
        },
        {
            "id": "prod-uuid-2",
            "sku": "BEB-SUPA",
            "nombre": "Agua Tónica 1.5L",
            "descripcion": "Fría",
            "categoria_id": "cat-uuid-beb",
            "local_id": "loc-uuid-resto",
            "precio_base": 3500.0,
            "requiere_cocina": False,
            "activo": True,
        },
        {
            "id": "prod-uuid-3",
            "sku": "SHP-SUPA",
            "nombre": "Espresso Shell",
            "descripcion": "Cortado",
            "categoria_id": "cat-uuid-beb",
            "local_id": "loc-uuid-shell",
            "precio_base": 2800.0,
            "requiere_cocina": False,
            "activo": True,
        },
        {
            "id": "prod-uuid-4",
            "sku": "PAN-SUPA",
            "nombre": "Medialunas x6",
            "descripcion": "Manteca",
            "categoria_id": "cat-uuid-beb",
            "local_id": "loc-uuid-pan",
            "precio_base": 3900.0,
            "requiere_cocina": False,
            "activo": True,
        },
        {
            "id": "prod-uuid-off",
            "sku": "INACT-01",
            "nombre": "Producto Oculto",
            "descripcion": "No debe aparecer",
            "categoria_id": "cat-uuid-beb",
            "local_id": "loc-uuid-shell",
            "precio_base": 1000.0,
            "requiere_cocina": False,
            "activo": False,
        },
    ]

    mock_client = _build_supabase_mock(
        {
            "locales": supa_locales,
            "horarios_local": supa_horarios,
            "categorias": supa_categorias,
            "productos": supa_productos,
        }
    )

    # A las 23:15 hs:
    # - Shop Shell (07:00-23:59): abierto -> disponible_ahora=True
    # - Panadería (07:00-22:00): cerrado -> disponible_ahora=False
    # - Restobar (07:00-23:59, corte cocina 23:00): cocina cerrada -> HAM-SUPA False, BEB-SUPA True
    fixed_23_15 = datetime(2026, 12, 3, 23, 15, tzinfo=ARG_TZ)

    with (
        patch("app.api.v1.routes.catalogo.get_supabase_client", return_value=mock_client),
        patch("app.services.schedule_service.datetime", _make_fixed_dt_cls(fixed_23_15)),
    ):
        resp_loc = client.get("/api/v1/catalogo/locales")
        assert resp_loc.status_code == 200
        locales = resp_loc.json()
        assert len(locales) == 3
        assert all(l["id"] != "loc-uuid-legacy" for l in locales)

        resp_cat = client.get("/api/v1/catalogo/categorias")
        assert resp_cat.status_code == 200
        cats = resp_cat.json()
        assert [c["id"] for c in cats] == ["cat-uuid-hamb", "cat-uuid-beb"]

        resp_prods = client.get("/api/v1/catalogo/productos")
        assert resp_prods.status_code == 200
        prods = resp_prods.json()
        assert len(prods) == 4
        by_sku = {p["sku"]: p for p in prods}
        assert "INACT-01" not in by_sku

        assert by_sku["HAM-SUPA"]["categoria_nombre"] == "Hamburguesas & Lomos (Cocina)"
        assert by_sku["HAM-SUPA"]["local_id"] == "loc-uuid-resto"
        assert by_sku["HAM-SUPA"]["local_codigo"] == "RESTOBAR"
        assert by_sku["HAM-SUPA"]["local_nombre"] == "Restobar"
        assert by_sku["HAM-SUPA"]["disponible_ahora"] is False

        assert by_sku["BEB-SUPA"]["disponible_ahora"] is True
        assert by_sku["SHP-SUPA"]["disponible_ahora"] is True
        assert by_sku["PAN-SUPA"]["disponible_ahora"] is False

        # Filtro por local_id y local_codigo
        resp_by_id = client.get("/api/v1/catalogo/productos?local_id=loc-uuid-shell")
        assert resp_by_id.status_code == 200
        assert [p["sku"] for p in resp_by_id.json()] == ["SHP-SUPA"]

        resp_by_code = client.get("/api/v1/catalogo/productos?local_codigo=RESTOBAR")
        assert resp_by_code.status_code == 200
        assert {p["sku"] for p in resp_by_code.json()} == {"HAM-SUPA", "BEB-SUPA"}


def test_catalogo_categorias_y_fallback_limpio_en_error_de_red(caplog):
    failing_client = _build_supabase_mock(
        tables_data={},
        failing_tables={"locales", "horarios_local", "categorias", "productos"},
    )

    with (
        caplog.at_level(logging.WARNING),
        patch("app.services.catalog_service.get_supabase_client", return_value=failing_client),
    ):
        locales = list_active_locales()
        categorias = list_categories()
        productos = list_active_products()

    assert [l.codigo for l in locales] == [l.codigo for l in DEFAULT_LOCALES]
    assert [c.id for c in categorias] == [c.id for c in DEFAULT_CATEGORIES]
    assert len(productos) == len(DEFAULT_PRODUCTOS)

    warnings_text = "\n".join(rec.message for rec in caplog.records if rec.levelno == logging.WARNING)
    assert "public.locales" in warnings_text
    assert "public.categorias" in warnings_text
    assert "public.productos" in warnings_text


def test_catalogo_categorias_endpoint_fallback_cuando_supabase_es_none():
    with patch("app.api.v1.routes.catalogo.get_supabase_client", return_value=None):
        resp = client.get("/api/v1/catalogo/categorias")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == len(DEFAULT_CATEGORIES)
    assert data[0]["id"] == DEFAULT_CATEGORIES[0].id
