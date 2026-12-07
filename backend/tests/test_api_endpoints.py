from datetime import datetime
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.security import OperatorPrincipal, require_operator
from app.main import app
from app.services.catalog_service import PANADERIA_ID, RESTOBAR_ID, SHOP_SHELL_ID

client = TestClient(app)
ARG_TZ = ZoneInfo("America/Argentina/Buenos_Aires")


@pytest.fixture(autouse=True)
def _override_operator_auth():
    app.dependency_overrides[require_operator] = lambda: OperatorPrincipal(
        user_id="test-operator-id",
        email="operador.test@lavienesaya.com.ar",
        role="admin",
    )
    try:
        yield
    finally:
        app.dependency_overrides.pop(require_operator, None)


def test_health_endpoint():
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["timezone"] == "America/Argentina/Buenos_Aires"


def test_catalogo_locales_exact_3_units():
    with patch("app.api.v1.routes.catalogo.get_supabase_client", return_value=None):
        resp = client.get("/api/v1/catalogo/locales")
    assert resp.status_code == 200
    locales = resp.json()
    assert len(locales) == 3

    by_code = {loc["codigo"]: loc for loc in locales}
    assert set(by_code.keys()) == {"SHOP_SHELL", "PANADERIA_PASTELERIA", "RESTOBAR"}

    assert by_code["SHOP_SHELL"]["nombre"] == "Shop Shell"
    assert by_code["SHOP_SHELL"]["tipo"] == "sucursal"
    assert by_code["SHOP_SHELL"]["direccion"] == "Ruta 205 y Av. Pereyra, Saladillo"
    assert by_code["SHOP_SHELL"]["horario_apertura"] == "07:00"
    assert by_code["SHOP_SHELL"]["horario_cierre"] == "23:59"

    assert by_code["PANADERIA_PASTELERIA"]["nombre"] == "Panadería y Pastelería"
    assert by_code["PANADERIA_PASTELERIA"]["tipo"] == "panaderia"
    assert by_code["PANADERIA_PASTELERIA"]["direccion"] == "Av. Moreno 3100, Saladillo"
    assert by_code["PANADERIA_PASTELERIA"]["horario_apertura"] == "07:00"
    assert by_code["PANADERIA_PASTELERIA"]["horario_cierre"] == "22:00"

    assert by_code["RESTOBAR"]["nombre"] == "Restobar"
    assert by_code["RESTOBAR"]["tipo"] == "restobar"
    assert by_code["RESTOBAR"]["direccion"] == "Moreno y Mitre, Saladillo"
    assert by_code["RESTOBAR"]["horario_apertura"] == "07:00"
    assert by_code["RESTOBAR"]["horario_cierre"] == "23:59"
    assert by_code["RESTOBAR"]["hora_corte_cocina"] == "23:00"


def test_catalogo_productos_include_local_fields_and_filter():
    with patch("app.api.v1.routes.catalogo.get_supabase_client", return_value=None):
        resp_all = client.get("/api/v1/catalogo/productos")
        assert resp_all.status_code == 200
        productos = resp_all.json()
        assert len(productos) >= 6
        for prod in productos:
            assert prod["local_id"]
            assert prod["local_codigo"] in {"SHOP_SHELL", "PANADERIA_PASTELERIA", "RESTOBAR"}

        resp_shell = client.get("/api/v1/catalogo/productos?local_codigo=SHOP_SHELL")
        assert resp_shell.status_code == 200
        shell_prods = resp_shell.json()
        assert len(shell_prods) >= 1
        assert all(p["local_id"] == SHOP_SHELL_ID for p in shell_prods)
        assert all(p["local_codigo"] == "SHOP_SHELL" for p in shell_prods)


def test_get_config_pago_endpoint():
    resp = client.get("/api/v1/pedidos/config-pago")
    assert resp.status_code == 200
    data = resp.json()
    assert data == {
        "alias": settings.BANK_ALIAS,
        "cbu": settings.BANK_CBU,
        "titular": settings.BANK_TITULAR,
        "whatsapp_operaciones": settings.WHATSAPP_OPERACIONES,
    }


def test_cotizar_envio_by_address_and_coords():
    # Dirección dentro del perímetro por diccionario
    resp_in = client.post(
        "/api/v1/pedidos/cotizar-envio",
        json={"direccion": "Moreno y Mitre, Saladillo"},
    )
    assert resp_in.status_code == 200
    data_in = resp_in.json()
    assert data_in["es_dentro_perimetro"] is True
    assert data_in["costo_envio"] == settings.DEFAULT_DELIVERY_FEE_INSIDE
    assert data_in["fuente_geocodificacion"] == "diccionario_saladillo"

    # Dirección fuera del perímetro por diccionario
    resp_out = client.post(
        "/api/v1/pedidos/cotizar-envio",
        json={"direccion": "Zona Quintas, Saladillo"},
    )
    assert resp_out.status_code == 200
    data_out = resp_out.json()
    assert data_out["es_dentro_perimetro"] is False
    assert data_out["costo_envio"] == (
        settings.DEFAULT_DELIVERY_FEE_INSIDE + settings.DELIVERY_SURCHARGE_OUTSIDE
    )

    # Coordenadas manuales explícitas
    resp_manual = client.post(
        "/api/v1/pedidos/cotizar-envio",
        json={"lat": -35.6600, "lng": -59.8100, "direccion": "Av. Rivadavia 2850"},
    )
    assert resp_manual.status_code == 200
    assert resp_manual.json()["es_dentro_perimetro"] is False
    assert resp_manual.json()["fuente_geocodificacion"] == "coordenadas_manuales"

    # Sin dirección ni coordenadas -> 400
    resp_err = client.post("/api/v1/pedidos/cotizar-envio", json={"direccion": ""})
    assert resp_err.status_code == 400


def test_end_to_end_multi_unit_order_route_and_cash_close():
    fixed_now = datetime(2026, 12, 3, 19, 30, tzinfo=ARG_TZ)

    class FixedDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            return fixed_now.astimezone(tz) if tz else fixed_now

    with (
        patch("app.services.order_service.get_supabase_client", return_value=None),
        patch("app.services.operations_service.get_supabase_client", return_value=None),
        patch("app.services.schedule_service.datetime", FixedDateTime),
    ):
        resp_create = client.post(
            "/api/v1/pedidos",
            json={
                "cliente_nombre": "Sofía Martínez",
                "cliente_whatsapp": "5492344777888",
                "direccion_entrega": "Av. Moreno 3100, Saladillo",
                "metodo_pago": "transferencia",
                "items": [
                    {
                        "producto_id": "bbbb1111-1111-1111-1111-111111111111",
                        "nombre_snapshot": "Combo Café con Leche + 3 Medialunas",
                        "cantidad_pedida": 1,
                        "precio_unitario": 5200.0,
                        "requiere_cocina": False,
                        "local_id": SHOP_SHELL_ID,
                        "local_codigo": "SHOP_SHELL",
                    },
                    {
                        "producto_id": "aaaa4444-4444-4444-4444-444444444444",
                        "nombre_snapshot": "Docena de Facturas Surtidas",
                        "cantidad_pedida": 1,
                        "precio_unitario": 6200.0,
                        "requiere_cocina": False,
                        "local_id": PANADERIA_ID,
                        "local_codigo": "PANADERIA_PASTELERIA",
                    },
                    {
                        "producto_id": "aaaa1111-1111-1111-1111-111111111111",
                        "nombre_snapshot": "Hamburguesa La Vienesa Completa",
                        "cantidad_pedida": 1,
                        "precio_unitario": 9500.0,
                        "requiere_cocina": True,
                        "local_id": RESTOBAR_ID,
                        "local_codigo": "RESTOBAR",
                    },
                ],
            },
        )
        assert resp_create.status_code == 201
        pedido = resp_create.json()
        assert pedido["total"] == 22400.0
        assert settings.BANK_ALIAS in pedido["resumen_whatsapp"]
        assert settings.BANK_CBU in pedido["resumen_whatsapp"]
        assert "antes de la salida de la moto" in pedido["resumen_whatsapp"]

        resp_list = client.get(f"/api/v1/pedidos?local_id={PANADERIA_ID}")
        assert resp_list.status_code == 200
        assert any(p["id"] == pedido["id"] for p in resp_list.json())

        # Ajuste por stock
        first_item_id = pedido["items"][0]["id"]
        resp_adj = client.patch(
            f"/api/v1/pedidos/{pedido['id']}/ajuste-stock",
            json={
                "operador": "operador_central",
                "ajustes": [
                    {
                        "item_id": first_item_id,
                        "cantidad_final": 0,
                        "motivo_ajuste": "Sin stock en Shop Shell",
                    }
                ],
            },
        )
        assert resp_adj.status_code == 200
        assert resp_adj.json()["total"] == 17200.0

        # Antes de confirmar comprobante: no entra a Caja ni habilita Comanda Moto
        resp_caja_antes = client.get("/api/v1/caja/resumen?fecha_operativa=2026-12-03")
        assert resp_caja_antes.status_code == 200
        assert resp_caja_antes.json()["cantidad_pedidos"] == 0

        resp_ruta_bloqueada = client.post(
            "/api/v1/rutas",
            json={
                "local_origen_id": RESTOBAR_ID,
                "repartidor_nombre": "Martín Moto",
                "moto_patente": "A123BCD",
                "pedido_ids": [pedido["id"]],
            },
        )
        assert resp_ruta_bloqueada.status_code == 400

        # Confirmar recepción del comprobante -> pedido pasa a 'confirmado'
        resp_comp = client.patch(
            f"/api/v1/pedidos/{pedido['id']}/comprobante",
            json={
                "comprobante_verificado": True,
                "comprobante_nota": "Transferencia acreditada",
                "operador": "operador_central",
            },
        )
        assert resp_comp.status_code == 200
        assert resp_comp.json()["estado"] == "confirmado"
        assert resp_comp.json()["comprobante_verificado"] is True

        # Comanda de ruta moto (ya habilitada tras confirmar)
        resp_ruta = client.post(
            "/api/v1/rutas",
            json={
                "local_origen_id": RESTOBAR_ID,
                "repartidor_nombre": "Martín Moto",
                "moto_patente": "A123BCD",
                "pedido_ids": [pedido["id"]],
            },
        )
        assert resp_ruta.status_code == 201
        assert resp_ruta.json()["codigo_ruta"].startswith("MOTO-")

        # Resumen y cierre de caja
        resp_caja = client.get(
            f"/api/v1/caja/resumen?local_id={RESTOBAR_ID}&fecha_operativa=2026-12-03"
        )
        assert resp_caja.status_code == 200
        assert resp_caja.json()["estado"] == "abierta"
