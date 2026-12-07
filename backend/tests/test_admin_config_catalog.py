from datetime import datetime
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app.core.security import OperatorPrincipal, require_operator
from app.main import app
from app.schemas.admin import (
    ConfiguracionSistemaSchema,
    HorarioUnidadAdminUpdate,
    ProductoAdminCreate,
    ProductoAdminUpdate,
)
from app.schemas.pedido import PedidoItemOut, PedidoOut
from app.services import admin_service, order_service
from app.services.catalog_service import PANADERIA_ID, RESTOBAR_ID, SHOP_SHELL_ID
from app.services.whatsapp_service import build_whatsapp_order_summary

client = TestClient(app)
ARG_TZ = ZoneInfo("America/Argentina/Buenos_Aires")


@pytest.fixture(autouse=True)
def _reset_state():
    app.dependency_overrides[require_operator] = lambda: OperatorPrincipal(
        user_id="test-operator-id",
        email="operador.test@lavienesaya.com.ar",
        role="admin",
    )
    admin_service.reset_admin_memory_state()
    order_service._MEMORY_ORDERS.clear()
    try:
        yield
    finally:
        app.dependency_overrides.pop(require_operator, None)
        admin_service.reset_admin_memory_state()
        order_service._MEMORY_ORDERS.clear()


def _make_fixed_dt_cls(fixed_dt: datetime):
    class FixedDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            return fixed_dt.astimezone(tz) if tz else fixed_dt

    return FixedDateTime


def test_admin_configuracion_refleja_en_config_pago_cotizar_y_whatsapp():
    with patch("app.services.admin_service.get_supabase_client", return_value=None):
        resp_get = client.get("/api/v1/admin/configuracion")
        assert resp_get.status_code == 200
        initial = resp_get.json()
        assert initial["bank_alias"] == "LAVIENESA.SALADILLO"

        nuevo_payload = {
            "bank_alias": "VIENESA.NUEVO.ALIAS",
            "bank_cbu": "0170099920000012345678",
            "bank_titular": "La Vienesa Delivery SAS",
            "whatsapp_operaciones": "5492344998877",
            "tarifa_envio_dentro": 1950.0,
            "tarifa_envio_fuera": 3400.0,
            "updated_by": "admin_saladillo",
        }
        resp_put = client.put("/api/v1/admin/configuracion", json=nuevo_payload)
        assert resp_put.status_code == 200
        assert resp_put.json() == nuevo_payload

        # Reflejo inmediato en GET /api/v1/pedidos/config-pago
        resp_pago = client.get("/api/v1/pedidos/config-pago")
        assert resp_pago.status_code == 200
        assert resp_pago.json() == {
            "alias": "VIENESA.NUEVO.ALIAS",
            "cbu": "0170099920000012345678",
            "titular": "La Vienesa Delivery SAS",
            "whatsapp_operaciones": "5492344998877",
        }

        # Reflejo inmediato en POST /api/v1/pedidos/cotizar-envio (dentro y fuera del perímetro)
        resp_in = client.post(
            "/api/v1/pedidos/cotizar-envio",
            json={"lat": -35.6375, "lng": -59.7788, "direccion": "San Martín 2500"},
        )
        assert resp_in.status_code == 200
        assert resp_in.json()["es_dentro_perimetro"] is True
        assert resp_in.json()["costo_envio"] == 1950.0
        assert resp_in.json()["recargo_fuera_perimetro"] == 0.0

        resp_out = client.post(
            "/api/v1/pedidos/cotizar-envio",
            json={"lat": -35.6600, "lng": -59.8100, "direccion": "Zona Quintas"},
        )
        assert resp_out.status_code == 200
        assert resp_out.json()["es_dentro_perimetro"] is False
        assert resp_out.json()["costo_envio"] == 3400.0
        assert resp_out.json()["recargo_fuera_perimetro"] == 1450.0

        # Reflejo en resumen de WhatsApp
        pedido_mock = PedidoOut(
            id="ord-wa-cfg",
            numero_pedido=2001,
            local_id=RESTOBAR_ID,
            local_codigo="RESTOBAR",
            cliente_nombre="Luciano Test",
            cliente_whatsapp="5492344001122",
            estado="pendiente",
            direccion_entrega="Moreno y Mitre, Saladillo",
            lat=-35.6378,
            lng=-59.7785,
            es_dentro_perimetro=True,
            zona_nombre="Dentro del Perímetro Urbano",
            subtotal=9500.0,
            costo_envio=1950.0,
            descuento=0.0,
            total=11450.0,
            metodo_pago="transferencia",
            items=[
                PedidoItemOut(
                    id="it-1",
                    producto_id="p-1",
                    nombre_snapshot="Hamburguesa Completa",
                    cantidad_pedida=1,
                    cantidad_final=1,
                    precio_unitario=9500.0,
                    subtotal_item=9500.0,
                    local_id=RESTOBAR_ID,
                    local_codigo="RESTOBAR",
                    local_nombre="Restobar",
                )
            ],
        )
        wa_text = build_whatsapp_order_summary(pedido_mock)
        assert "VIENESA.NUEVO.ALIAS" in wa_text
        assert "0170099920000012345678" in wa_text
        assert "La Vienesa Delivery SAS" in wa_text
        assert "5492344998877" in wa_text


def test_admin_crud_productos_por_comercio_y_reflejo_en_catalogo():
    with (
        patch("app.services.admin_service.get_supabase_client", return_value=None),
        patch("app.api.v1.routes.catalogo.get_supabase_client", return_value=None),
    ):
        # 1. Categorías disponibles
        resp_cats = client.get("/api/v1/admin/categorias")
        assert resp_cats.status_code == 200
        cats = resp_cats.json()
        assert len(cats) >= 5
        assert any(c["id"] == "cat-shop" for c in cats)

        # 2. Crear producto nuevo en Shop Shell
        resp_create = client.post(
            "/api/v1/admin/productos",
            json={
                "sku": "SHP-TOST-01",
                "nombre": "Tostado Shell Select",
                "descripcion": "Jamón y queso en pan árabe",
                "categoria_id": "cat-shop",
                "local_id": SHOP_SHELL_ID,
                "precio_base": 4900.0,
                "requiere_cocina": False,
                "activo": True,
            },
        )
        assert resp_create.status_code == 201
        created = resp_create.json()
        prod_id = created["id"]
        assert created["local_id"] == SHOP_SHELL_ID
        assert created["local_codigo"] == "SHOP_SHELL"
        assert created["precio_base"] == 4900.0

        # SKU duplicado -> 400
        resp_dup = client.post(
            "/api/v1/admin/productos",
            json={
                "sku": "SHP-TOST-01",
                "nombre": "Otro",
                "categoria_id": "cat-shop",
                "local_id": SHOP_SHELL_ID,
                "precio_base": 1000.0,
            },
        )
        assert resp_dup.status_code == 400

        # Comercio inexistente -> 404
        resp_bad_local = client.post(
            "/api/v1/admin/productos",
            json={
                "sku": "BAD-001",
                "nombre": "Inválido",
                "categoria_id": "cat-shop",
                "local_id": "no-existe",
                "precio_base": 1000.0,
            },
        )
        assert resp_bad_local.status_code == 404

        # 3. Listar en Admin filtrado por comercio y reflejo en App Cliente
        resp_admin_shell = client.get(f"/api/v1/admin/productos?local_id={SHOP_SHELL_ID}")
        assert resp_admin_shell.status_code == 200
        assert any(p["id"] == prod_id for p in resp_admin_shell.json())

        resp_cli_shell = client.get("/api/v1/catalogo/productos?local_codigo=SHOP_SHELL")
        assert resp_cli_shell.status_code == 200
        assert any(
            p["id"] == prod_id and p["precio_base"] == 4900.0 for p in resp_cli_shell.json()
        )

        # 4. Editar precio y desactivar -> desaparece de catálogo cliente pero sigue en admin
        resp_upd = client.put(
            f"/api/v1/admin/productos/{prod_id}",
            json={"precio_base": 5500.0, "activo": False},
        )
        assert resp_upd.status_code == 200
        assert resp_upd.json()["precio_base"] == 5500.0
        assert resp_upd.json()["activo"] is False

        resp_admin_after = client.get(f"/api/v1/admin/productos?local_id={SHOP_SHELL_ID}")
        assert any(p["id"] == prod_id and p["activo"] is False for p in resp_admin_after.json())

        resp_cli_hidden = client.get("/api/v1/catalogo/productos?local_codigo=SHOP_SHELL")
        assert all(p["id"] != prod_id for p in resp_cli_hidden.json())

        # Reactivar -> vuelve a App Cliente con precio actualizado
        resp_react = client.put(
            f"/api/v1/admin/productos/{prod_id}",
            json={"nombre": "Tostado Shell Grande", "precio_base": 5800.0, "activo": True},
        )
        assert resp_react.status_code == 200
        resp_cli_vis = client.get("/api/v1/catalogo/productos?local_codigo=SHOP_SHELL")
        matched = [p for p in resp_cli_vis.json() if p["id"] == prod_id]
        assert len(matched) == 1
        assert matched[0]["nombre"] == "Tostado Shell Grande"
        assert matched[0]["precio_base"] == 5800.0

        # 5. Eliminar producto
        resp_del = client.delete(f"/api/v1/admin/productos/{prod_id}")
        assert resp_del.status_code == 200
        assert resp_del.json()["deleted"] is True

        resp_admin_final = client.get(f"/api/v1/admin/productos?local_id={SHOP_SHELL_ID}")
        assert all(p["id"] != prod_id for p in resp_admin_final.json())

        resp_del_again = client.delete(f"/api/v1/admin/productos/{prod_id}")
        assert resp_del_again.status_code == 404


def test_admin_horarios_actualizacion_y_reflejo_en_catalogo_y_pedidos():
    fixed_19_30 = datetime(2026, 12, 3, 19, 30, tzinfo=ARG_TZ)
    fixed_22_35 = datetime(2026, 12, 3, 22, 35, tzinfo=ARG_TZ)

    with (
        patch("app.services.admin_service.get_supabase_client", return_value=None),
        patch("app.api.v1.routes.catalogo.get_supabase_client", return_value=None),
    ):
        resp_list = client.get("/api/v1/admin/horarios")
        assert resp_list.status_code == 200
        horarios = resp_list.json()
        assert len(horarios) == 3

        # Formato inválido -> 422
        resp_bad = client.put(
            f"/api/v1/admin/horarios/{PANADERIA_ID}",
            json={"hora_apertura": "25:99", "hora_cierre": "20:00", "activo": True},
        )
        assert resp_bad.status_code == 422

        # Cambiar horario de Panadería a 08:00 - 19:00
        resp_upd_pan = client.put(
            f"/api/v1/admin/horarios/{PANADERIA_ID}",
            json={
                "hora_apertura": "08:00",
                "hora_cierre": "19:00",
                "hora_corte_cocina": None,
                "activo": True,
            },
        )
        assert resp_upd_pan.status_code == 200
        assert resp_upd_pan.json()["hora_apertura"] == "08:00"
        assert resp_upd_pan.json()["hora_cierre"] == "19:00"

        # Reflejo en /catalogo/locales
        resp_locales = client.get("/api/v1/catalogo/locales")
        assert resp_locales.status_code == 200
        pan_loc = next(l for l in resp_locales.json() if l["id"] == PANADERIA_ID)
        assert pan_loc["horario_apertura"] == "08:00"
        assert pan_loc["horario_cierre"] == "19:00"

        # A las 19:30 hs Panadería debe estar cerrada en catálogo y productos
        with patch("app.services.schedule_service.datetime", _make_fixed_dt_cls(fixed_19_30)):
            resp_estado_pan = client.get(f"/api/v1/catalogo/locales/{PANADERIA_ID}/horario")
            assert resp_estado_pan.status_code == 200
            assert resp_estado_pan.json()["local_abierto"] is False

            resp_prods_pan = client.get(
                "/api/v1/catalogo/productos?local_codigo=PANADERIA_PASTELERIA"
            )
            assert resp_prods_pan.status_code == 200
            assert all(p["disponible_ahora"] is False for p in resp_prods_pan.json())

        # Cambiar corte de cocina de Restobar a 22:30 hs -> a las 22:35 cocina cerrada, bebidas disponibles
        resp_upd_resto = client.put(
            f"/api/v1/admin/horarios/{RESTOBAR_ID}",
            json={
                "hora_apertura": "07:00",
                "hora_cierre": "23:59",
                "hora_corte_cocina": "22:30",
                "activo": True,
            },
        )
        assert resp_upd_resto.status_code == 200
        assert resp_upd_resto.json()["hora_corte_cocina"] == "22:30"

        with patch("app.services.schedule_service.datetime", _make_fixed_dt_cls(fixed_22_35)):
            resp_estado_resto = client.get(f"/api/v1/catalogo/locales/{RESTOBAR_ID}/horario")
            assert resp_estado_resto.status_code == 200
            assert resp_estado_resto.json()["local_abierto"] is True
            assert resp_estado_resto.json()["cocina_habilitada"] is False

            resp_prods_resto = client.get("/api/v1/catalogo/productos?local_codigo=RESTOBAR")
            assert resp_prods_resto.status_code == 200
            for prod in resp_prods_resto.json():
                if prod["requiere_cocina"]:
                    assert prod["disponible_ahora"] is False
                else:
                    assert prod["disponible_ahora"] is True


def test_admin_supabase_persistence_for_config_schedules_and_products():
    mock_client = MagicMock()
    mock_tables: dict[str, MagicMock] = {}

    def table_router(name: str):
        if name not in mock_tables:
            tbl = MagicMock()
            tbl.select.return_value = tbl
            tbl.eq.return_value = tbl
            tbl.order.return_value = tbl
            tbl.limit.return_value = tbl
            tbl.upsert.return_value = tbl
            tbl.insert.return_value = tbl
            tbl.update.return_value = tbl
            tbl.delete.return_value = tbl
            tbl.execute.return_value = MagicMock(data=[])
            mock_tables[name] = tbl
        return mock_tables[name]

    mock_client.table.side_effect = table_router

    # 1. Configuracion sistema -> upsert en configuracion_sistema
    cfg_updated = admin_service.update_system_config(
        ConfiguracionSistemaSchema(
            bank_alias="SUPA.ALIAS",
            bank_cbu="0000111122223333444455",
            bank_titular="La Vienesa SRL",
            whatsapp_operaciones="5492344123123",
            tarifa_envio_dentro=1750.0,
            tarifa_envio_fuera=2950.0,
            updated_by="admin_supa",
        ),
        supabase_client=mock_client,
    )
    assert cfg_updated.bank_alias == "SUPA.ALIAS"
    mock_tables["configuracion_sistema"].upsert.assert_called_once()

    # 2. Horario unidad -> upsert de los 7 días (0..6) en horarios_local
    sched_updated = admin_service.update_unit_schedule(
        RESTOBAR_ID,
        HorarioUnidadAdminUpdate(
            hora_apertura="09:00",
            hora_cierre="23:59",
            hora_corte_cocina="23:00",
            activo=True,
        ),
        supabase_client=mock_client,
    )
    assert sched_updated.hora_apertura == "09:00"
    upsert_args = mock_tables["horarios_local"].upsert.call_args
    assert upsert_args is not None
    rows_7_days = upsert_args.args[0]
    assert len(rows_7_days) == 7
    assert [r["dia_semana"] for r in rows_7_days] == list(range(7))

    # 3. Productos CRUD -> insert / update / delete en productos
    created = admin_service.create_product_admin(
        ProductoAdminCreate(
            sku="SUPA-001",
            nombre="Producto Supabase",
            descripcion="Test",
            categoria_id="cat-shop",
            local_id=SHOP_SHELL_ID,
            precio_base=3200.0,
            requiere_cocina=False,
            activo=True,
        ),
        supabase_client=mock_client,
    )
    assert created.sku == "SUPA-001"
    mock_tables["productos"].insert.assert_called_once()

    updated = admin_service.update_product_admin(
        created.id,
        ProductoAdminUpdate(precio_base=3600.0),
        supabase_client=mock_client,
    )
    assert updated is not None
    assert updated.precio_base == 3600.0
    mock_tables["productos"].update.assert_called_once()

    deleted = admin_service.delete_product_admin(created.id, supabase_client=mock_client)
    assert deleted is True
    mock_tables["productos"].delete.assert_called_once()


def test_admin_productos_imagen_url_y_reflejo_en_catalogo():
    with (
        patch("app.services.admin_service.get_supabase_client", return_value=None),
        patch("app.api.v1.routes.catalogo.get_supabase_client", return_value=None),
    ):
        url_inicial = "https://cdn.example.com/productos/medialuna-v1.jpg"
        resp_create = client.post(
            "/api/v1/admin/productos",
            json={
                "sku": "PAN-MED-IMG",
                "nombre": "Medialuna con Foto",
                "descripcion": "Recién horneada",
                "categoria_id": "cat-panaderia",
                "local_id": PANADERIA_ID,
                "precio_base": 1200.0,
                "requiere_cocina": False,
                "activo": True,
                "imagen_url": url_inicial,
            },
        )
        assert resp_create.status_code == 201
        created = resp_create.json()
        prod_id = created["id"]
        assert created["imagen_url"] == url_inicial

        resp_cli_1 = client.get("/api/v1/catalogo/productos?local_codigo=PANADERIA_PASTELERIA")
        assert resp_cli_1.status_code == 200
        match_1 = [p for p in resp_cli_1.json() if p["id"] == prod_id]
        assert len(match_1) == 1
        assert match_1[0]["imagen_url"] == url_inicial

        url_actualizada = "https://cdn.example.com/productos/medialuna-v2.webp"
        resp_patch = client.patch(
            f"/api/v1/admin/productos/{prod_id}",
            json={"imagen_url": url_actualizada},
        )
        assert resp_patch.status_code == 200
        assert resp_patch.json()["imagen_url"] == url_actualizada

        resp_cli_2 = client.get("/api/v1/catalogo/productos?local_codigo=PANADERIA_PASTELERIA")
        assert resp_cli_2.status_code == 200
        match_2 = [p for p in resp_cli_2.json() if p["id"] == prod_id]
        assert len(match_2) == 1
        assert match_2[0]["imagen_url"] == url_actualizada


def test_admin_upload_imagen_supabase_y_validaciones():
    fake_png = b"\x89PNG\r\n\x1a\n" + b"0" * 128

    # 1. Mock Supabase Storage retornando string URL
    mock_bucket_str = MagicMock()
    mock_bucket_str.get_public_url.return_value = (
        "https://supa.example.co/storage/v1/object/public/productos-fotos/productos/foto1.png"
    )
    mock_supa_str = MagicMock()
    mock_supa_str.storage.from_.return_value = mock_bucket_str

    with patch("app.services.admin_service.get_supabase_client", return_value=mock_supa_str):
        resp = client.post(
            "/api/v1/admin/productos/upload-imagen",
            files={"file": ("cafe.png", fake_png, "image/png")},
        )
        assert resp.status_code == 200
        assert (
            resp.json()["imagen_url"]
            == "https://supa.example.co/storage/v1/object/public/productos-fotos/productos/foto1.png"
        )
        mock_supa_str.storage.from_.assert_called_with("productos-fotos")
        upload_call = mock_bucket_str.upload.call_args
        assert upload_call is not None
        assert upload_call.args[0].startswith("productos/")
        assert upload_call.args[0].endswith(".png")
        assert upload_call.args[1] == fake_png
        assert upload_call.args[2] == {"content-type": "image/png", "upsert": "true"}

    # 2. Mock Supabase Storage retornando dict con publicUrl
    mock_bucket_dict = MagicMock()
    mock_bucket_dict.get_public_url.return_value = {
        "publicUrl": "https://supa.example.co/storage/v1/object/public/productos-fotos/productos/foto2.webp"
    }
    mock_supa_dict = MagicMock()
    mock_supa_dict.storage.from_.return_value = mock_bucket_dict

    with patch("app.services.admin_service.get_supabase_client", return_value=mock_supa_dict):
        resp_dict = client.post(
            "/api/v1/admin/productos/upload-imagen",
            files={"file": ("burger.webp", fake_png, "image/webp")},
        )
        assert resp_dict.status_code == 200
        assert (
            resp_dict.json()["imagen_url"]
            == "https://supa.example.co/storage/v1/object/public/productos-fotos/productos/foto2.webp"
        )

        # 3. Validación de tipo inválido -> 400
        resp_bad_type = client.post(
            "/api/v1/admin/productos/upload-imagen",
            files={"file": ("menu.pdf", b"%PDF-1.4", "application/pdf")},
        )
        assert resp_bad_type.status_code == 400

        # 4. Validación de tamaño > 3.5 MB -> 400
        oversized = b"x" * (int(3.5 * 1024 * 1024) + 1)
        resp_big = client.post(
            "/api/v1/admin/productos/upload-imagen",
            files={"file": ("grande.jpg", oversized, "image/jpeg")},
        )
        assert resp_big.status_code == 400

    # 5. Modo offline sin Supabase -> Data URL base64 para <= 512 KB y 400 si supera 512 KB
    with patch("app.services.admin_service.get_supabase_client", return_value=None):
        resp_offline = client.post(
            "/api/v1/admin/productos/upload-imagen",
            files={"file": ("local.png", fake_png, "image/png")},
        )
        assert resp_offline.status_code == 200
        assert resp_offline.json()["imagen_url"].startswith("data:image/png;base64,")

        resp_offline_big = client.post(
            "/api/v1/admin/productos/upload-imagen",
            files={"file": ("local_big.jpg", b"x" * (512 * 1024 + 1), "image/jpeg")},
        )
        assert resp_offline_big.status_code == 400
