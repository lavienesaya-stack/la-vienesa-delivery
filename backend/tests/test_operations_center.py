import csv
import io
from datetime import datetime
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app.core.security import OperatorPrincipal, require_operator
from app.main import app
from app.schemas.pedido import (
    AjusteItemStockInput,
    AjusteStockRequest,
    PedidoCreateRequest,
    PedidoItemCreate,
)
from app.services import operations_service, order_service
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


def _reset_memory_state() -> None:
    order_service._MEMORY_ORDERS.clear()
    order_service._ORDER_COUNTER = 1000
    operations_service._MEMORY_ROUTES.clear()
    operations_service._MEMORY_CASH_CLOSES.clear()
    operations_service._ROUTE_SEQ = 0


def _make_fixed_dt_cls(fixed_dt: datetime):
    class FixedDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            return fixed_dt.astimezone(tz) if tz else fixed_dt

    return FixedDateTime


def test_patch_estado_demora_y_mensaje_whatsapp():
    _reset_memory_state()
    fixed_now = datetime(2026, 12, 3, 20, 0, tzinfo=ARG_TZ)

    with (
        patch("app.services.order_service.get_supabase_client", return_value=None),
        patch("app.services.schedule_service.datetime", _make_fixed_dt_cls(fixed_now)),
    ):
        resp_create = client.post(
            "/api/v1/pedidos",
            json={
                "cliente_nombre": "Valeria Ruiz",
                "cliente_whatsapp": "5492344100200",
                "direccion_entrega": "San Martín 2400, Saladillo",
                "metodo_pago": "transferencia",
                "items": [
                    {
                        "producto_id": "aaaa1111-1111-1111-1111-111111111111",
                        "nombre_snapshot": "Hamburguesa La Vienesa Completa",
                        "cantidad_pedida": 1,
                        "precio_unitario": 9500.0,
                        "requiere_cocina": True,
                        "local_id": RESTOBAR_ID,
                        "unidad_negocio_codigo": "RESTOBAR",
                    }
                ],
            },
        )
        assert resp_create.status_code == 201
        pedido = resp_create.json()
        assert pedido["demora_estimada_min"] == 35
        assert pedido["comprobante_verificado"] is False
        assert pedido["items"][0]["unidad_negocio_codigo"] == "RESTOBAR"

        # Actualizar estado y demora sin solicitar mensaje
        resp_estado = client.patch(
            f"/api/v1/pedidos/{pedido['id']}/estado",
            json={
                "estado": "en_preparacion",
                "operador": "op_centro",
                "demora_estimada_min": 50,
                "generar_mensaje_demora": False,
            },
        )
        assert resp_estado.status_code == 200
        data_estado = resp_estado.json()
        assert data_estado["estado"] == "en_preparacion"
        assert data_estado["demora_estimada_min"] == 50
        assert data_estado["mensaje_whatsapp_demora"] == ""

        # Actualizar estado solicitando mensaje WhatsApp de demora
        resp_estado_msg = client.patch(
            f"/api/v1/pedidos/{pedido['id']}/estado",
            json={
                "estado": "confirmado",
                "operador": "op_centro",
                "demora_estimada_min": 45,
                "generar_mensaje_demora": True,
            },
        )
        assert resp_estado_msg.status_code == 200
        data_msg = resp_estado_msg.json()
        assert data_msg["estado"] == "confirmado"
        assert data_msg["demora_estimada_min"] == 45
        assert "45 minutos" in data_msg["mensaje_whatsapp_demora"]
        assert "Valeria Ruiz" in data_msg["mensaje_whatsapp_demora"]
        assert f"#{pedido['numero_pedido']}" in data_msg["mensaje_whatsapp_demora"]


def test_patch_comprobante_y_filtro_pedidos_estado_fecha():
    _reset_memory_state()
    dt_day1 = datetime(2026, 12, 3, 19, 0, tzinfo=ARG_TZ)
    dt_day2 = datetime(2026, 12, 4, 19, 0, tzinfo=ARG_TZ)

    with patch("app.services.order_service.get_supabase_client", return_value=None):
        with patch("app.services.schedule_service.datetime", _make_fixed_dt_cls(dt_day1)):
            p1 = order_service.create_order(
                PedidoCreateRequest(
                    cliente_nombre="Cliente Día 1",
                    cliente_whatsapp="5492344111111",
                    direccion_entrega="Moreno y Mitre, Saladillo",
                    metodo_pago="transferencia",
                    items=[
                        PedidoItemCreate(
                            producto_id="bbbb1111-1111-1111-1111-111111111111",
                            nombre_snapshot="Combo Café",
                            cantidad_pedida=1,
                            precio_unitario=5200.0,
                            requiere_cocina=False,
                            local_codigo="SHOP_SHELL",
                        )
                    ],
                ),
                now=dt_day1,
            )

        with patch("app.services.schedule_service.datetime", _make_fixed_dt_cls(dt_day2)):
            p2 = order_service.create_order(
                PedidoCreateRequest(
                    cliente_nombre="Cliente Día 2",
                    cliente_whatsapp="5492344222222",
                    direccion_entrega="Av. Moreno 3100, Saladillo",
                    metodo_pago="efectivo",
                    items=[
                        PedidoItemCreate(
                            producto_id="aaaa4444-4444-4444-4444-444444444444",
                            nombre_snapshot="Docena de Facturas Surtidas",
                            cantidad_pedida=1,
                            precio_unitario=6200.0,
                            requiere_cocina=False,
                            local_codigo="PANADERIA_PASTELERIA",
                        )
                    ],
                ),
                now=dt_day2,
            )

        resp_comp = client.patch(
            f"/api/v1/pedidos/{p1.id}/comprobante",
            json={
                "comprobante_verificado": True,
                "comprobante_nota": "Transferencia MP #99812 acreditada",
                "operador": "caja_principal",
            },
        )
        assert resp_comp.status_code == 200
        comp_data = resp_comp.json()
        assert comp_data["comprobante_verificado"] is True
        assert comp_data["comprobante_nota"] == "Transferencia MP #99812 acreditada"

        # Cambiar estado de p2 a entregado
        resp_st = client.patch(
            f"/api/v1/pedidos/{p2.id}/estado",
            json={"estado": "entregado", "operador": "moto_1"},
        )
        assert resp_st.status_code == 200

        # Filtrar por fecha y estado
        resp_f1 = client.get("/api/v1/pedidos?fecha=2026-12-03")
        assert resp_f1.status_code == 200
        assert [p["id"] for p in resp_f1.json()] == [p1.id]

        resp_f2_ent = client.get("/api/v1/pedidos?fecha=2026-12-04&estado=entregado")
        assert resp_f2_ent.status_code == 200
        assert [p["id"] for p in resp_f2_ent.json()] == [p2.id]


def test_adjust_stock_syncs_supabase_when_available():
    _reset_memory_state()
    dt = datetime(2026, 12, 3, 20, 0, tzinfo=ARG_TZ)

    with patch("app.services.order_service.get_supabase_client", return_value=None):
        pedido = order_service.create_order(
            PedidoCreateRequest(
                cliente_nombre="Matías Sosa",
                cliente_whatsapp="5492344333999",
                direccion_entrega="Rivadavia 2850, Saladillo",
                metodo_pago="efectivo",
                items=[
                    PedidoItemCreate(
                        producto_id="aaaa1111-1111-1111-1111-111111111111",
                        nombre_snapshot="Hamburguesa La Vienesa Completa",
                        cantidad_pedida=2,
                        precio_unitario=9500.0,
                        requiere_cocina=True,
                        local_codigo="RESTOBAR",
                    )
                ],
            ),
            now=dt,
        )

    mock_client = MagicMock()
    mock_table = MagicMock()
    mock_client.table.return_value = mock_table
    mock_table.update.return_value.eq.return_value.execute.return_value = MagicMock(data=[])
    mock_table.insert.return_value.execute.return_value = MagicMock(data=[])

    with patch("app.services.order_service.get_supabase_client", return_value=mock_client):
        updated = order_service.adjust_order_items_for_stock(
            pedido,
            AjusteStockRequest(
                operador="op_supabase",
                ajustes=[
                    AjusteItemStockInput(
                        item_id=pedido.items[0].id,
                        cantidad_final=1,
                        motivo_ajuste="Stock limitado",
                    )
                ],
            ),
        )

    assert updated.estado == "ajuste_stock"
    assert updated.total == 11000.0
    called_tables = [c.args[0] for c in mock_client.table.call_args_list]
    assert "pedidos" in called_tables
    assert "pedido_items" in called_tables
    assert "pedido_eventos_auditoria" in called_tables


def test_comanda_moto_orden_estricto_retiro_y_omision_unidades_sin_items():
    _reset_memory_state()
    dt = datetime(2026, 12, 3, 20, 15, tzinfo=ARG_TZ)

    with patch("app.services.order_service.get_supabase_client", return_value=None):
        # Pedido cargado en orden inverso: Restobar -> Panadería -> Shop Shell
        pedido_3_unidades = order_service.create_order(
            PedidoCreateRequest(
                cliente_nombre="Camila Díaz",
                cliente_whatsapp="5492344777111",
                direccion_entrega="Belgrano 3200, Saladillo",
                referencias="Portón blanco",
                metodo_pago="efectivo",
                items=[
                    PedidoItemCreate(
                        producto_id="aaaa1111-1111-1111-1111-111111111111",
                        nombre_snapshot="Hamburguesa La Vienesa Completa",
                        cantidad_pedida=1,
                        precio_unitario=9500.0,
                        requiere_cocina=True,
                        local_id=RESTOBAR_ID,
                        unidad_negocio_codigo="RESTOBAR",
                    ),
                    PedidoItemCreate(
                        producto_id="aaaa4444-4444-4444-4444-444444444444",
                        nombre_snapshot="Docena de Facturas Surtidas",
                        cantidad_pedida=1,
                        precio_unitario=6200.0,
                        requiere_cocina=False,
                        local_id=PANADERIA_ID,
                        unidad_negocio_codigo="PANADERIA_PASTELERIA",
                    ),
                    PedidoItemCreate(
                        producto_id="bbbb1111-1111-1111-1111-111111111111",
                        nombre_snapshot="Combo Café con Leche + 3 Medialunas",
                        cantidad_pedida=1,
                        precio_unitario=5200.0,
                        requiere_cocina=False,
                        local_id=SHOP_SHELL_ID,
                        unidad_negocio_codigo="SHOP_SHELL",
                    ),
                ],
            ),
            now=dt,
        )

        # Pedido solo con Restobar y Shop Shell (sin Panadería)
        pedido_2_unidades = order_service.create_order(
            PedidoCreateRequest(
                cliente_nombre="Lucas Pereyra",
                cliente_whatsapp="5492344888222",
                direccion_entrega="Zona Quintas, Saladillo",
                referencias="Tranqueras verdes",
                metodo_pago="transferencia",
                items=[
                    PedidoItemCreate(
                        producto_id="aaaa3333-3333-3333-3333-333333333333",
                        nombre_snapshot="Pizza Muzzarella Grande",
                        cantidad_pedida=1,
                        precio_unitario=10800.0,
                        requiere_cocina=True,
                        local_codigo="RESTOBAR",
                    ),
                    PedidoItemCreate(
                        producto_id="bbbb3333-3333-3333-3333-333333333333",
                        nombre_snapshot="Agua Mineral Sin Gas 1.5L",
                        cantidad_pedida=1,
                        precio_unitario=2500.0,
                        requiere_cocina=False,
                        local_codigo="SHOP_SHELL",
                    ),
                ],
            ),
            now=dt,
        )

    with (
        patch("app.services.order_service.get_supabase_client", return_value=None),
        patch("app.services.operations_service.get_supabase_client", return_value=None),
    ):
        # Confirmar comprobantes de ambos pedidos antes de armar la comanda moto
        for pid in (pedido_3_unidades.id, pedido_2_unidades.id):
            resp_comp = client.patch(
                f"/api/v1/pedidos/{pid}/comprobante",
                json={"comprobante_verificado": True, "operador": "op_moto"},
            )
            assert resp_comp.status_code == 200
            assert resp_comp.json()["estado"] == "confirmado"

        # Caso 1: pedido con las 3 unidades -> Shop Shell -> Panadería -> Restobar -> Domicilio
        resp_3 = client.post(
            "/api/v1/rutas",
            json={
                "local_origen_id": RESTOBAR_ID,
                "repartidor_nombre": "Martín Moto",
                "moto_patente": "A123BCD",
                "pedido_ids": [pedido_3_unidades.id],
            },
        )
        assert resp_3.status_code == 201
        comanda_3 = resp_3.json()
        pasos_3 = comanda_3["pasos_retiro"]
        assert [p["tipo"] for p in pasos_3] == ["retiro", "retiro", "retiro", "entrega"]
        assert [p["unidad_negocio_codigo"] for p in pasos_3[:3]] == [
            "SHOP_SHELL",
            "PANADERIA_PASTELERIA",
            "RESTOBAR",
        ]
        assert pasos_3[0]["direccion"] == "Ruta 205 y Av. Pereyra"
        assert pasos_3[1]["direccion"] == "Av. Moreno 3100"
        assert pasos_3[2]["direccion"] == "Moreno y Mitre"
        assert pasos_3[3]["cliente_nombre"] == "Camila Díaz"
        assert pasos_3[3]["cliente_whatsapp"] == "5492344777111"
        assert pasos_3[3]["direccion"] == "Belgrano 3200, Saladillo"
        assert pasos_3[3]["referencias"] == "Portón blanco"
        assert "Dentro del Perímetro" in pasos_3[3]["zona_nombre"]

        # Parada también tiene pasos_retiro en el mismo orden
        assert [p["unidad_negocio_codigo"] for p in comanda_3["paradas"][0]["pasos_retiro"][:3]] == [
            "SHOP_SHELL",
            "PANADERIA_PASTELERIA",
            "RESTOBAR",
        ]

        wa = comanda_3["resumen_whatsapp_moto"]
        idx_shop = wa.index("Shop Shell")
        idx_pan = wa.index("Panadería y Pastelería")
        idx_resto = wa.index("Restobar")
        idx_entrega = wa.index("ENTREGA AL DOMICILIO")
        assert idx_shop < idx_pan < idx_resto < idx_entrega

        # Caso 2: pedido con 2 unidades -> omite Panadería, mantiene Shop Shell -> Restobar -> Domicilio
        resp_2 = client.post(
            "/api/v1/rutas",
            json={
                "local_origen_id": RESTOBAR_ID,
                "repartidor_nombre": "Martín Moto",
                "pedido_ids": [pedido_2_unidades.id],
            },
        )
        assert resp_2.status_code == 201
        comanda_2 = resp_2.json()
        pasos_2 = comanda_2["pasos_retiro"]
        assert [p["tipo"] for p in pasos_2] == ["retiro", "retiro", "entrega"]
        assert [p["unidad_negocio_codigo"] for p in pasos_2[:2]] == [
            "SHOP_SHELL",
            "RESTOBAR",
        ]
        assert "Panadería" not in comanda_2["resumen_whatsapp_moto"]
        assert "Fuera del Perímetro" in pasos_2[2]["zona_nombre"]


def test_resumen_caja_diario_entregados_transferencias_y_exportar_csv():
    _reset_memory_state()
    dt = datetime(2026, 12, 3, 20, 30, tzinfo=ARG_TZ)

    with patch("app.services.order_service.get_supabase_client", return_value=None):
        # Pedido 1: Efectivo, ENTREGADO (subtotal 9500, envío 1500, total 11000)
        p_ef = order_service.create_order(
            PedidoCreateRequest(
                cliente_nombre="Carlos Efectivo",
                cliente_whatsapp="5492344111001",
                direccion_entrega="Rivadavia 2850, Saladillo",
                metodo_pago="efectivo",
                items=[
                    PedidoItemCreate(
                        producto_id="aaaa1111-1111-1111-1111-111111111111",
                        nombre_snapshot="Hamburguesa La Vienesa Completa",
                        cantidad_pedida=1,
                        precio_unitario=9500.0,
                        requiere_cocina=True,
                        local_codigo="RESTOBAR",
                    )
                ],
            ),
            now=dt,
        )
        p_ef.estado = "entregado"

        # Pedido 2: Transferencia VERIFICADA, ENTREGADO (subtotal 6200, envío 1500, total 7700)
        p_tr_ok = order_service.create_order(
            PedidoCreateRequest(
                cliente_nombre="Ana Transf OK",
                cliente_whatsapp="5492344111002",
                direccion_entrega="Av. Moreno 3100, Saladillo",
                metodo_pago="transferencia",
                items=[
                    PedidoItemCreate(
                        producto_id="aaaa4444-4444-4444-4444-444444444444",
                        nombre_snapshot="Docena de Facturas Surtidas",
                        cantidad_pedida=1,
                        precio_unitario=6200.0,
                        requiere_cocina=False,
                        local_codigo="PANADERIA_PASTELERIA",
                    )
                ],
            ),
            now=dt,
        )
        p_tr_ok.estado = "entregado"
        p_tr_ok.comprobante_verificado = True
        p_tr_ok.comprobante_nota = "OK MP"

        # Pedido 3: Transferencia PENDIENTE verificación, en_preparacion (subtotal 5200, envío 1500, total 6700)
        p_tr_pend = order_service.create_order(
            PedidoCreateRequest(
                cliente_nombre="Pedro Transf Pendiente",
                cliente_whatsapp="5492344111003",
                direccion_entrega="Moreno y Mitre, Saladillo",
                metodo_pago="transferencia",
                items=[
                    PedidoItemCreate(
                        producto_id="bbbb1111-1111-1111-1111-111111111111",
                        nombre_snapshot="Combo Café con Leche + 3 Medialunas",
                        cantidad_pedida=1,
                        precio_unitario=5200.0,
                        requiere_cocina=False,
                        local_codigo="SHOP_SHELL",
                    )
                ],
            ),
            now=dt,
        )
        p_tr_pend.estado = "en_preparacion"

        # Pedido 4: Cancelado (no debe sumarse en métricas de caja)
        p_canc = order_service.create_order(
            PedidoCreateRequest(
                cliente_nombre="Pedido Cancelado",
                cliente_whatsapp="5492344111004",
                direccion_entrega="Moreno y Mitre, Saladillo",
                metodo_pago="efectivo",
                items=[
                    PedidoItemCreate(
                        producto_id="bbbb3333-3333-3333-3333-333333333333",
                        nombre_snapshot="Agua 1.5L",
                        cantidad_pedida=1,
                        precio_unitario=2500.0,
                        requiere_cocina=False,
                        local_codigo="SHOP_SHELL",
                    )
                ],
            ),
            now=dt,
        )
        p_canc.estado = "cancelado"

        resp_resumen = client.get("/api/v1/caja/resumen?local_id=ALL&fecha_operativa=2026-12-03")
        assert resp_resumen.status_code == 200
        resumen = resp_resumen.json()

        assert resumen["cantidad_pedidos"] == 3
        assert resumen["cantidad_entregados"] == 2
        assert resumen["total_facturacion_productos"] == 20900.0  # 9500 + 6200 + 5200
        assert resumen["total_envios"] == 4500.0  # 1500 * 3
        assert resumen["total_ventas_brutas"] == 25400.0  # 11000 + 7700 + 6700
        assert resumen["total_efectivo_esperado"] == 11000.0
        assert resumen["total_transferencias"] == 14400.0
        assert resumen["transferencias_verificadas"] == 7700.0
        assert resumen["transferencias_pendientes"] == 6700.0

        # Exportar CSV
        resp_csv = client.get("/api/v1/caja/exportar-csv?local_id=ALL&fecha_operativa=2026-12-03")
        assert resp_csv.status_code == 200
        assert "text/csv" in resp_csv.headers["content-type"]
        assert "cierre_caja_2026-12-03.csv" in resp_csv.headers["content-disposition"]

        rows = list(csv.reader(io.StringIO(resp_csv.text)))
        assert rows[0][0] == "numero_pedido"
        flat_text = resp_csv.text
        assert "Carlos Efectivo" in flat_text
        assert "Ana Transf OK" in flat_text
        assert "Pedro Transf Pendiente" in flat_text
        assert "cantidad_entregados,2" in flat_text
        assert "total_facturacion_productos,20900.00" in flat_text
        assert "transferencias_verificadas,7700.00" in flat_text
        assert "transferencias_pendientes,6700.00" in flat_text


def test_list_orders_supabase_filters_and_fallback():
    _reset_memory_state()
    mock_client = MagicMock()
    mock_pedidos_table = MagicMock()
    mock_items_table = MagicMock()

    def table_router(name: str):
        return mock_pedidos_table if name == "pedidos" else mock_items_table

    mock_client.table.side_effect = table_router

    chain = mock_pedidos_table.select.return_value.order.return_value
    chain.eq.return_value = chain
    chain.gte.return_value = chain
    chain.lte.return_value = chain
    chain.execute.return_value = MagicMock(
        data=[
            {
                "id": "ord-supa-1",
                "numero_pedido": 5001,
                "local_id": RESTOBAR_ID,
                "cliente_nombre": "Sofía Supabase",
                "cliente_whatsapp": "5492344900100",
                "estado": "confirmado",
                "direccion_entrega": "Moreno y Mitre, Saladillo",
                "lat": -35.6378,
                "lng": -59.7785,
                "es_dentro_perimetro": True,
                "subtotal": 9500.0,
                "costo_envio": 1500.0,
                "descuento": 0.0,
                "total": 11000.0,
                "metodo_pago": "transferencia",
                "demora_estimada_min": 40,
                "comprobante_verificado": True,
                "comprobante_nota": "Verificado",
                "created_at": "2026-12-03T21:00:00-03:00",
            }
        ]
    )
    mock_items_table.select.return_value.eq.return_value.execute.return_value = MagicMock(
        data=[
            {
                "id": "item-supa-1",
                "pedido_id": "ord-supa-1",
                "producto_id": "aaaa1111-1111-1111-1111-111111111111",
                "nombre_snapshot": "Hamburguesa La Vienesa Completa",
                "cantidad_pedida": 1,
                "cantidad_final": 1,
                "precio_unitario": 9500.0,
                "subtotal_item": 9500.0,
                "estado_item": "activo",
                "local_id": RESTOBAR_ID,
                "unidad_negocio_codigo": "RESTOBAR",
            }
        ]
    )

    with patch("app.services.order_service.get_supabase_client", return_value=mock_client):
        orders = order_service.list_memory_orders(
            local_id=RESTOBAR_ID,
            estado="confirmado",
            fecha="2026-12-03",
        )

    assert len(orders) == 1
    assert orders[0].id == "ord-supa-1"
    assert orders[0].demora_estimada_min == 40
    assert orders[0].comprobante_verificado is True
    assert orders[0].items[0].unidad_negocio_codigo == "RESTOBAR"

    # Fallback seguro si falla Supabase
    failing_client = MagicMock()
    failing_client.table.side_effect = RuntimeError("network error")
    with patch("app.services.order_service.get_supabase_client", return_value=failing_client):
        fallback_orders = order_service.list_memory_orders(estado="confirmado", fecha="2026-12-03")
    assert fallback_orders == []


def test_get_order_by_id_supabase_and_memory_fallback():
    _reset_memory_state()
    dt = datetime(2026, 12, 3, 20, 0, tzinfo=ARG_TZ)

    with patch("app.services.order_service.get_supabase_client", return_value=None):
        mem_order = order_service.create_order(
            PedidoCreateRequest(
                cliente_nombre="Cliente Memoria",
                cliente_whatsapp="5492344100999",
                direccion_entrega="Moreno y Mitre, Saladillo",
                metodo_pago="efectivo",
                items=[
                    PedidoItemCreate(
                        producto_id="bbbb1111-1111-1111-1111-111111111111",
                        nombre_snapshot="Combo Café",
                        cantidad_pedida=1,
                        precio_unitario=5200.0,
                        requiere_cocina=False,
                        local_codigo="SHOP_SHELL",
                    )
                ],
            ),
            now=dt,
        )

    mock_client = MagicMock()
    mock_pedidos_table = MagicMock()
    mock_items_table = MagicMock()
    mock_client.table.side_effect = lambda name: (
        mock_pedidos_table if name == "pedidos" else mock_items_table
    )
    mock_pedidos_table.select.return_value.eq.return_value.execute.return_value = MagicMock(
        data=[
            {
                "id": "ord-supa-only",
                "numero_pedido": 7777,
                "local_id": RESTOBAR_ID,
                "cliente_nombre": "Cliente Supabase",
                "cliente_whatsapp": "5492344555666",
                "estado": "confirmado",
                "direccion_entrega": "Moreno y Mitre, Saladillo",
                "lat": -35.6378,
                "lng": -59.7785,
                "es_dentro_perimetro": True,
                "subtotal": 9500.0,
                "costo_envio": 1500.0,
                "descuento": 0.0,
                "total": 11000.0,
                "metodo_pago": "efectivo",
                "created_at": "2026-12-03T20:10:00-03:00",
            }
        ]
    )
    mock_items_table.select.return_value.eq.return_value.execute.return_value = MagicMock(
        data=[
            {
                "id": "item-supa-only",
                "pedido_id": "ord-supa-only",
                "producto_id": "aaaa1111-1111-1111-1111-111111111111",
                "nombre_snapshot": "Hamburguesa La Vienesa Completa",
                "cantidad_pedida": 1,
                "cantidad_final": 1,
                "precio_unitario": 9500.0,
                "subtotal_item": 9500.0,
                "estado_item": "activo",
                "local_id": RESTOBAR_ID,
                "unidad_negocio_codigo": "RESTOBAR",
            }
        ]
    )

    with patch("app.services.order_service.get_supabase_client", return_value=mock_client):
        found = order_service.get_order_by_id("ord-supa-only")

    assert found is not None
    assert found.id == "ord-supa-only"
    assert found.numero_pedido == 7777
    assert found.items[0].unidad_negocio_codigo == "RESTOBAR"

    # Si Supabase falla, cae de forma segura a _MEMORY_ORDERS con warning
    failing_client = MagicMock()
    failing_client.table.side_effect = RuntimeError("timeout")
    with patch("app.services.order_service.get_supabase_client", return_value=failing_client):
        found_mem = order_service.get_order_by_id(mem_order.id)
    assert found_mem is not None
    assert found_mem.id == mem_order.id


def test_create_and_list_moto_routes_supabase_and_fallback():
    _reset_memory_state()
    mock_client = MagicMock()

    comandas_table = MagicMock()
    paradas_table = MagicMock()
    pedidos_table = MagicMock()
    items_table = MagicMock()
    audit_table = MagicMock()

    tables = {
        "comandas_ruta": comandas_table,
        "comanda_paradas": paradas_table,
        "pedidos": pedidos_table,
        "pedido_items": items_table,
        "pedido_eventos_auditoria": audit_table,
    }
    mock_client.table.side_effect = lambda name: tables[name]

    # Pedido existe solo en Supabase (no está en _MEMORY_ORDERS)
    pedidos_table.select.return_value.eq.return_value.execute.return_value = MagicMock(
        data=[
            {
                "id": "ord-route-supa",
                "numero_pedido": 6100,
                "local_id": RESTOBAR_ID,
                "cliente_nombre": "Diego Ruta",
                "cliente_whatsapp": "5492344000111",
                "estado": "confirmado",
                "direccion_entrega": "Rivadavia 2850, Saladillo",
                "referencias": "Timbre 2",
                "lat": -35.6378,
                "lng": -59.7785,
                "es_dentro_perimetro": True,
                "subtotal": 14700.0,
                "costo_envio": 1500.0,
                "descuento": 0.0,
                "total": 16200.0,
                "metodo_pago": "efectivo",
                "created_at": "2026-12-03T20:20:00-03:00",
            }
        ]
    )
    items_table.select.return_value.eq.return_value.execute.return_value = MagicMock(
        data=[
            {
                "id": "it-r1",
                "pedido_id": "ord-route-supa",
                "producto_id": "aaaa1111-1111-1111-1111-111111111111",
                "nombre_snapshot": "Hamburguesa La Vienesa Completa",
                "cantidad_pedida": 1,
                "cantidad_final": 1,
                "precio_unitario": 9500.0,
                "subtotal_item": 9500.0,
                "estado_item": "activo",
                "local_id": RESTOBAR_ID,
                "unidad_negocio_codigo": "RESTOBAR",
            },
            {
                "id": "it-r2",
                "pedido_id": "ord-route-supa",
                "producto_id": "bbbb1111-1111-1111-1111-111111111111",
                "nombre_snapshot": "Combo Café con Leche + 3 Medialunas",
                "cantidad_pedida": 1,
                "cantidad_final": 1,
                "precio_unitario": 5200.0,
                "subtotal_item": 5200.0,
                "estado_item": "activo",
                "local_id": SHOP_SHELL_ID,
                "unidad_negocio_codigo": "SHOP_SHELL",
            },
        ]
    )
    comandas_table.select.return_value.order.return_value.limit.return_value.execute.return_value = MagicMock(
        data=[{"codigo_ruta": "MOTO-004"}]
    )

    with (
        patch("app.services.order_service.get_supabase_client", return_value=mock_client),
        patch("app.services.operations_service.get_supabase_client", return_value=mock_client),
    ):
        comanda = operations_service.create_moto_route(
            operations_service.ComandaRutaCreateRequest(
                local_origen_id=RESTOBAR_ID,
                repartidor_nombre="Luciano Moto",
                moto_patente="B999XYZ",
                pedido_ids=["ord-route-supa"],
            )
        )

    assert comanda.codigo_ruta == "MOTO-005"
    assert [p.tipo for p in comanda.pasos_retiro] == ["retiro", "retiro", "entrega"]
    assert [p.unidad_negocio_codigo for p in comanda.pasos_retiro[:2]] == [
        "SHOP_SHELL",
        "RESTOBAR",
    ]
    comanda_insert_payload = comandas_table.insert.call_args.args[0]
    assert "pasos_retiro_json" in comanda_insert_payload
    assert len(comanda_insert_payload["pasos_retiro_json"]) == 3
    assert comanda_insert_payload["resumen_whatsapp_moto"] == comanda.resumen_whatsapp_moto
    paradas_table.insert.assert_called_once()
    pedidos_table.update.assert_called_with({"estado": "en_ruta"})
    audit_payload = audit_table.insert.call_args.args[0]
    assert audit_payload["tipo_evento"] == "asignacion_ruta"

    # Ahora probar GET /api/v1/rutas leyendo desde Supabase
    comandas_table.select.return_value.order.return_value.execute.return_value = MagicMock(
        data=[
            {
                "id": comanda.id,
                "codigo_ruta": comanda.codigo_ruta,
                "local_origen_id": RESTOBAR_ID,
                "repartidor_nombre": "Luciano Moto",
                "moto_patente": "B999XYZ",
                "estado": "en_camino",
                "total_a_rendir_efectivo": 16200.0,
                "pasos_retiro_json": [p.model_dump() for p in comanda.pasos_retiro],
                "resumen_whatsapp_moto": comanda.resumen_whatsapp_moto,
            }
        ]
    )
    paradas_table.select.return_value.eq.return_value.order.return_value.execute.return_value = MagicMock(
        data=[
            {
                "comanda_id": comanda.id,
                "pedido_id": "ord-route-supa",
                "orden_entrega": 1,
                "estado_entrega": "pendiente",
                "cobrado_efectivo": 16200.0,
            }
        ]
    )

    with (
        patch("app.services.order_service.get_supabase_client", return_value=mock_client),
        patch("app.services.operations_service.get_supabase_client", return_value=mock_client),
    ):
        resp_get = client.get(f"/api/v1/rutas?local_id={SHOP_SHELL_ID}")

    assert resp_get.status_code == 200
    rutas_data = resp_get.json()
    assert len(rutas_data) == 1
    assert rutas_data[0]["codigo_ruta"] == "MOTO-005"
    assert rutas_data[0]["paradas"][0]["pedido_id"] == "ord-route-supa"

    # Fallback seguro a _MEMORY_ROUTES si Supabase falla
    failing_client = MagicMock()
    failing_client.table.side_effect = RuntimeError("db down")
    with patch("app.services.operations_service.get_supabase_client", return_value=failing_client):
        resp_fallback = client.get("/api/v1/rutas")
    assert resp_fallback.status_code == 200
    assert len(resp_fallback.json()) == 1
    assert resp_fallback.json()[0]["codigo_ruta"] == "MOTO-005"


def test_caja_diaria_pedidos_combinados_por_local_y_cierre_supabase():
    _reset_memory_state()
    dt = datetime(2026, 12, 3, 20, 45, tzinfo=ARG_TZ)

    with patch("app.services.order_service.get_supabase_client", return_value=None):
        # Pedido combinado: cabecera Restobar, ítems de Shop Shell ($5200), Panadería ($6200), Restobar ($9500)
        # + 1 ítem de Panadería marcado sin_stock (no debe sumarse)
        pedido_comb = order_service.create_order(
            PedidoCreateRequest(
                local_id=RESTOBAR_ID,
                cliente_nombre="Laura Combinado",
                cliente_whatsapp="5492344666777",
                direccion_entrega="Moreno y Mitre, Saladillo",
                metodo_pago="efectivo",
                items=[
                    PedidoItemCreate(
                        producto_id="bbbb1111-1111-1111-1111-111111111111",
                        nombre_snapshot="Combo Café",
                        cantidad_pedida=1,
                        precio_unitario=5200.0,
                        requiere_cocina=False,
                        local_id=SHOP_SHELL_ID,
                        unidad_negocio_codigo="SHOP_SHELL",
                    ),
                    PedidoItemCreate(
                        producto_id="aaaa4444-4444-4444-4444-444444444444",
                        nombre_snapshot="Docena de Facturas",
                        cantidad_pedida=1,
                        precio_unitario=6200.0,
                        requiere_cocina=False,
                        local_id=PANADERIA_ID,
                        unidad_negocio_codigo="PANADERIA_PASTELERIA",
                    ),
                    PedidoItemCreate(
                        producto_id="cccc1111-1111-1111-1111-111111111111",
                        nombre_snapshot="Torta Sin Stock",
                        cantidad_pedida=1,
                        precio_unitario=5400.0,
                        requiere_cocina=False,
                        local_id=PANADERIA_ID,
                        unidad_negocio_codigo="PANADERIA_PASTELERIA",
                    ),
                    PedidoItemCreate(
                        producto_id="aaaa1111-1111-1111-1111-111111111111",
                        nombre_snapshot="Hamburguesa La Vienesa Completa",
                        cantidad_pedida=1,
                        precio_unitario=9500.0,
                        requiere_cocina=True,
                        local_id=RESTOBAR_ID,
                        unidad_negocio_codigo="RESTOBAR",
                    ),
                ],
            ),
            now=dt,
        )
        # Marcar sin stock el 3er ítem (Torta)
        order_service.adjust_order_items_for_stock(
            pedido_comb,
            AjusteStockRequest(
                operador="op",
                ajustes=[
                    AjusteItemStockInput(
                        item_id=pedido_comb.items[2].id,
                        cantidad_final=0,
                        motivo_ajuste="Sin stock",
                    )
                ],
            ),
        )
        pedido_comb.estado = "entregado"

        # Filtro por PANADERIA_ID: solo $6200 (sin imputar Restobar ni Shop Shell ni ítem sin_stock)
        res_pan = operations_service.calculate_daily_cash_close(
            local_id=PANADERIA_ID,
            fecha_operativa="2026-12-03",
        )
        assert res_pan.total_facturacion_productos == 6200.0
        assert res_pan.total_envios == 0.0
        assert res_pan.total_ventas_brutas == 6200.0

        # Filtro por RESTOBAR_ID: solo $9500 productos + $1500 envío = $11000 (sin imputar Shop Shell ni Panadería)
        res_resto = operations_service.calculate_daily_cash_close(
            local_id=RESTOBAR_ID,
            fecha_operativa="2026-12-03",
        )
        assert res_resto.total_facturacion_productos == 9500.0
        assert res_resto.total_envios == 1500.0
        assert res_resto.total_ventas_brutas == 11000.0

    # Probar persistencia de cierre con local_id="ALL" y lectura posterior desde Supabase
    mock_client = MagicMock()
    locales_table = MagicMock()
    cierres_table = MagicMock()
    pedidos_table = MagicMock()
    items_table = MagicMock()

    tables = {
        "locales": locales_table,
        "cierres_caja_diario": cierres_table,
        "pedidos": pedidos_table,
        "pedido_items": items_table,
    }
    mock_client.table.side_effect = lambda name: tables[name]

    locales_table.select.return_value.eq.return_value.execute.return_value = MagicMock(
        data=[{"id": RESTOBAR_ID}, {"id": PANADERIA_ID}, {"id": SHOP_SHELL_ID}]
    )
    pedidos_table.select.return_value.order.return_value.gte.return_value.lte.return_value.execute.return_value = MagicMock(
        data=[
            {
                "id": pedido_comb.id,
                "numero_pedido": pedido_comb.numero_pedido,
                "local_id": RESTOBAR_ID,
                "cliente_nombre": pedido_comb.cliente_nombre,
                "cliente_whatsapp": pedido_comb.cliente_whatsapp,
                "estado": "entregado",
                "direccion_entrega": pedido_comb.direccion_entrega,
                "lat": pedido_comb.lat,
                "lng": pedido_comb.lng,
                "es_dentro_perimetro": True,
                "subtotal": 20900.0,
                "costo_envio": 1500.0,
                "descuento": 0.0,
                "total": 22400.0,
                "metodo_pago": "efectivo",
                "created_at": "2026-12-03T20:45:00-03:00",
            }
        ]
    )
    items_table.select.return_value.eq.return_value.execute.return_value = MagicMock(
        data=[it.model_dump() for it in pedido_comb.items]
    )
    cierres_table.select.return_value.eq.return_value.eq.return_value.execute.return_value = MagicMock(
        data=[]
    )

    with (
        patch("app.services.order_service.get_supabase_client", return_value=mock_client),
        patch("app.services.operations_service.get_supabase_client", return_value=mock_client),
    ):
        cierre = operations_service.close_daily_cash(
            operations_service.CierreCajaRequest(
                local_id="ALL",
                fecha_operativa="2026-12-03",
                operador_cierre="caja_central",
                total_efectivo_real=22000.0,
                observaciones="Faltante $400 en cambio",
            )
        )

    assert cierre.estado == "cerrada"
    assert cierre.diferencia == -400.0
    insert_args = cierres_table.insert.call_args
    inserted_payload = insert_args.args[0]
    assert inserted_payload["alcance"] == "GLOBAL"
    assert inserted_payload["local_id"] is None
    assert inserted_payload["cantidad_entregados"] == 1
    assert inserted_payload["total_facturacion_productos"] == 20900.0
    assert inserted_payload["transferencias_verificadas"] == 0.0
    assert inserted_payload["transferencias_pendientes"] == 0.0

    # Consultar resumen cuando la caja ya figura cerrada en cierres_caja_diario (alcance GLOBAL)
    cierres_table.select.return_value.eq.return_value.eq.return_value.execute.return_value = MagicMock(
        data=[
            {
                "id": "cierre-global-1",
                "alcance": "GLOBAL",
                "local_id": None,
                "fecha_operativa": "2026-12-03",
                "estado": "cerrada",
                "total_efectivo_real": 22000.0,
                "observaciones": "Faltante $400 en cambio",
            }
        ]
    )
    with (
        patch("app.services.order_service.get_supabase_client", return_value=mock_client),
        patch("app.services.operations_service.get_supabase_client", return_value=mock_client),
    ):
        resumen_cerrado = operations_service.calculate_daily_cash_close(
            local_id="ALL",
            fecha_operativa="2026-12-03",
        )
    assert resumen_cerrado.estado == "cerrada"
    assert resumen_cerrado.total_efectivo_real == 22000.0
    assert resumen_cerrado.diferencia == -400.0
    assert resumen_cerrado.observaciones == "Faltante $400 en cambio"


def test_list_orders_sin_n_plus_1_embedded_y_batch():
    """Verifica que list_memory_orders no haga queries N+1 a pedido_items."""
    _reset_memory_state()

    base_orders = [
        {
            "id": f"ord-b-{i}",
            "numero_pedido": 9000 + i,
            "local_id": RESTOBAR_ID,
            "cliente_nombre": f"Cliente {i}",
            "cliente_whatsapp": f"549234400000{i}",
            "estado": "confirmado",
            "direccion_entrega": "Moreno y Mitre, Saladillo",
            "lat": -35.6378,
            "lng": -59.7785,
            "es_dentro_perimetro": True,
            "subtotal": 9500.0,
            "costo_envio": 1500.0,
            "descuento": 0.0,
            "total": 11000.0,
            "metodo_pago": "efectivo",
            "created_at": "2026-12-08T20:00:00-03:00",
        }
        for i in (1, 2, 3)
    ]

    # Caso A: PostgREST devuelve pedido_items embebidos -> 0 consultas extra a pedido_items
    embedded_rows = [
        {
            **row,
            "pedido_items": [
                {
                    "id": f"it-{row['id']}",
                    "pedido_id": row["id"],
                    "producto_id": "aaaa1111-1111-1111-1111-111111111111",
                    "nombre_snapshot": "Hamburguesa La Vienesa Completa",
                    "cantidad_pedida": 1,
                    "cantidad_final": 1,
                    "precio_unitario": 9500.0,
                    "subtotal_item": 9500.0,
                    "estado_item": "activo",
                    "local_id": RESTOBAR_ID,
                    "unidad_negocio_codigo": "RESTOBAR",
                }
            ],
        }
        for row in base_orders
    ]
    mock_client_a = MagicMock()
    pedidos_tbl_a = MagicMock()
    items_tbl_a = MagicMock()
    mock_client_a.table.side_effect = lambda name: (
        pedidos_tbl_a if name == "pedidos" else items_tbl_a
    )
    chain_a = pedidos_tbl_a.select.return_value.order.return_value
    chain_a.execute.return_value = MagicMock(data=embedded_rows)

    with patch("app.services.order_service.get_supabase_client", return_value=mock_client_a):
        res_a = order_service.list_memory_orders()

    assert len(res_a) == 3
    assert all(len(o.items) == 1 for o in res_a)
    pedidos_tbl_a.select.assert_called_once_with("*, pedido_items(*)")
    items_tbl_a.select.assert_not_called()

    # Caso B: filas sin pedido_items embebidos -> 1 sola consulta batch .in_('pedido_id', ids)
    mock_client_b = MagicMock()
    pedidos_tbl_b = MagicMock()
    items_tbl_b = MagicMock()
    mock_client_b.table.side_effect = lambda name: (
        pedidos_tbl_b if name == "pedidos" else items_tbl_b
    )
    pedidos_tbl_b.select.return_value.order.return_value.execute.return_value = MagicMock(
        data=base_orders
    )
    items_tbl_b.select.return_value.in_.return_value.execute.return_value = MagicMock(
        data=[
            {
                "id": f"it-batch-{i}",
                "pedido_id": f"ord-b-{i}",
                "producto_id": "aaaa1111-1111-1111-1111-111111111111",
                "nombre_snapshot": "Hamburguesa La Vienesa Completa",
                "cantidad_pedida": 1,
                "cantidad_final": 1,
                "precio_unitario": 9500.0,
                "subtotal_item": 9500.0,
                "estado_item": "activo",
                "local_id": RESTOBAR_ID,
                "unidad_negocio_codigo": "RESTOBAR",
            }
            for i in (1, 2, 3)
        ]
    )

    with patch("app.services.order_service.get_supabase_client", return_value=mock_client_b):
        res_b = order_service.list_memory_orders()

    assert len(res_b) == 3
    assert all(len(o.items) == 1 for o in res_b)
    items_tbl_b.select.assert_called_once_with("*")
    items_tbl_b.select.return_value.in_.assert_called_once_with(
        "pedido_id", ["ord-b-1", "ord-b-2", "ord-b-3"]
    )


def test_list_moto_routes_sin_n_plus_1_batch():
    """Verifica que list_moto_routes cargue comandas, paradas y pedidos por lote sin N+1."""
    _reset_memory_state()

    mock_client = MagicMock()
    comandas_tbl = MagicMock()
    paradas_tbl = MagicMock()
    pedidos_tbl = MagicMock()
    items_tbl = MagicMock()

    tables = {
        "comandas_ruta": comandas_tbl,
        "comanda_paradas": paradas_tbl,
        "pedidos": pedidos_tbl,
        "pedido_items": items_tbl,
    }
    mock_client.table.side_effect = lambda name: tables[name]

    # 2 comandas con 3 paradas en total (paradas embebidas)
    comandas_tbl.select.return_value.order.return_value.execute.return_value = MagicMock(
        data=[
            {
                "id": "cmd-1",
                "codigo_ruta": "MOTO-010",
                "local_origen_id": RESTOBAR_ID,
                "repartidor_nombre": "Moto 1",
                "moto_patente": "AAA111",
                "estado": "en_camino",
                "total_a_rendir_efectivo": 22000.0,
                "pasos_retiro_json": [],
                "resumen_whatsapp_moto": "",
                "comanda_paradas": [
                    {
                        "comanda_id": "cmd-1",
                        "pedido_id": "ord-r-2",
                        "orden_entrega": 2,
                        "estado_entrega": "pendiente",
                        "cobrado_efectivo": 11000.0,
                    },
                    {
                        "comanda_id": "cmd-1",
                        "pedido_id": "ord-r-1",
                        "orden_entrega": 1,
                        "estado_entrega": "pendiente",
                        "cobrado_efectivo": 11000.0,
                    },
                ],
            },
            {
                "id": "cmd-2",
                "codigo_ruta": "MOTO-011",
                "local_origen_id": SHOP_SHELL_ID,
                "repartidor_nombre": "Moto 2",
                "moto_patente": "BBB222",
                "estado": "en_camino",
                "total_a_rendir_efectivo": 0.0,
                "pasos_retiro_json": [],
                "resumen_whatsapp_moto": "",
                "comanda_paradas": [
                    {
                        "comanda_id": "cmd-2",
                        "pedido_id": "ord-r-3",
                        "orden_entrega": 1,
                        "estado_entrega": "pendiente",
                        "cobrado_efectivo": 0.0,
                    },
                ],
            },
        ]
    )

    # 1 sola consulta batch .in_('id', [...]) a pedidos con pedido_items embebidos
    pedidos_tbl.select.return_value.in_.return_value.execute.return_value = MagicMock(
        data=[
            {
                "id": f"ord-r-{i}",
                "numero_pedido": 8000 + i,
                "local_id": SHOP_SHELL_ID if i == 3 else RESTOBAR_ID,
                "cliente_nombre": f"Cliente Ruta {i}",
                "cliente_whatsapp": f"549234400010{i}",
                "estado": "en_ruta",
                "direccion_entrega": "Rivadavia 2850, Saladillo",
                "lat": -35.6378,
                "lng": -59.7785,
                "es_dentro_perimetro": True,
                "subtotal": 9500.0,
                "costo_envio": 1500.0,
                "descuento": 0.0,
                "total": 11000.0,
                "metodo_pago": "transferencia" if i == 3 else "efectivo",
                "created_at": "2026-12-08T20:10:00-03:00",
                "pedido_items": [
                    {
                        "id": f"it-r-{i}",
                        "pedido_id": f"ord-r-{i}",
                        "producto_id": "aaaa1111-1111-1111-1111-111111111111",
                        "nombre_snapshot": "Producto Test",
                        "cantidad_pedida": 1,
                        "cantidad_final": 1,
                        "precio_unitario": 9500.0,
                        "subtotal_item": 9500.0,
                        "estado_item": "activo",
                        "local_id": SHOP_SHELL_ID if i == 3 else RESTOBAR_ID,
                        "unidad_negocio_codigo": "SHOP_SHELL" if i == 3 else "RESTOBAR",
                    }
                ],
            }
            for i in (1, 2, 3)
        ]
    )

    with (
        patch("app.services.order_service.get_supabase_client", return_value=mock_client),
        patch("app.services.operations_service.get_supabase_client", return_value=mock_client),
    ):
        routes = operations_service.list_moto_routes()

    assert len(routes) == 2
    # Ordenamiento por orden_entrega preservado
    assert [p.pedido_id for p in routes[0].paradas] == ["ord-r-1", "ord-r-2"]
    assert [p.pedido_id for p in routes[1].paradas] == ["ord-r-3"]
    # Cero N+1: 1 sola llamada a comandas_ruta, 0 a comanda_paradas, 1 sola batch a pedidos, 0 a pedido_items
    comandas_tbl.select.assert_called_once_with("*, comanda_paradas(*)")
    paradas_tbl.select.assert_not_called()
    pedidos_tbl.select.assert_called_once_with("*, pedido_items(*)")
    pedidos_tbl.select.return_value.in_.assert_called_once()
    items_tbl.select.assert_not_called()


def test_cierre_caja_global_no_colisiona_con_restobar():
    """
    Verifica que cerrar la caja GLOBAL ('ALL') y cerrar la caja LOCAL del RESTOBAR
    en la misma fecha coexisten sin sobrescribirse (migración 012).
    """
    _reset_memory_state()
    dt = datetime(2026, 12, 8, 21, 0, tzinfo=ARG_TZ)

    with patch("app.services.order_service.get_supabase_client", return_value=None):
        p_resto = order_service.create_order(
            PedidoCreateRequest(
                local_id=RESTOBAR_ID,
                cliente_nombre="Cliente Restobar",
                cliente_whatsapp="5492344100001",
                direccion_entrega="Moreno y Mitre, Saladillo",
                metodo_pago="efectivo",
                items=[
                    PedidoItemCreate(
                        producto_id="aaaa1111-1111-1111-1111-111111111111",
                        nombre_snapshot="Hamburguesa",
                        cantidad_pedida=1,
                        precio_unitario=9500.0,
                        requiere_cocina=True,
                        local_id=RESTOBAR_ID,
                        unidad_negocio_codigo="RESTOBAR",
                    )
                ],
            ),
            now=dt,
        )
        p_resto.estado = "entregado"

        p_shell = order_service.create_order(
            PedidoCreateRequest(
                local_id=SHOP_SHELL_ID,
                cliente_nombre="Cliente Shell",
                cliente_whatsapp="5492344100002",
                direccion_entrega="Ruta 205 y Av. Pereyra, Saladillo",
                metodo_pago="efectivo",
                items=[
                    PedidoItemCreate(
                        producto_id="bbbb1111-1111-1111-1111-111111111111",
                        nombre_snapshot="Combo Café",
                        cantidad_pedida=1,
                        precio_unitario=5200.0,
                        requiere_cocina=False,
                        local_id=SHOP_SHELL_ID,
                        unidad_negocio_codigo="SHOP_SHELL",
                    )
                ],
            ),
            now=dt,
        )
        p_shell.estado = "entregado"

    # Tabla en memoria simulando public.cierres_caja_diario con índices únicos parciales 012
    stored_cierres: list[dict] = []

    class FakeCierresQuery:
        def __init__(self, op: str, payload=None):
            self.op = op
            self.payload = payload
            self.filters: list[tuple[str, object]] = []

        def eq(self, col: str, val):
            self.filters.append((col, val))
            return self

        def execute(self):
            if self.op == "select":
                matched = [
                    r
                    for r in stored_cierres
                    if all(r.get(col) == val for col, val in self.filters)
                ]
                return MagicMock(data=matched)
            if self.op == "insert":
                row = {"id": f"cierre-{len(stored_cierres) + 1}", **self.payload}
                # Enforzar unicidad parcial 012: (GLOBAL, fecha) y (LOCAL, local_id, fecha)
                for existing in stored_cierres:
                    if row["alcance"] == "GLOBAL":
                        assert not (
                            existing["alcance"] == "GLOBAL"
                            and existing["fecha_operativa"] == row["fecha_operativa"]
                        ), "Colisión única GLOBAL"
                    else:
                        assert not (
                            existing["alcance"] == "LOCAL"
                            and existing["local_id"] == row["local_id"]
                            and existing["fecha_operativa"] == row["fecha_operativa"]
                        ), "Colisión única LOCAL"
                stored_cierres.append(row)
                return MagicMock(data=[row])
            if self.op == "update":
                updated = []
                for existing in stored_cierres:
                    if all(existing.get(col) == val for col, val in self.filters):
                        existing.update(self.payload)
                        updated.append(existing)
                return MagicMock(data=updated)
            return MagicMock(data=[])

    class FakeCierresTable:
        def select(self, *_args):
            return FakeCierresQuery("select")

        def insert(self, payload):
            return FakeCierresQuery("insert", payload)

        def update(self, payload):
            return FakeCierresQuery("update", payload)

    fake_sb = MagicMock()
    fake_sb.table.side_effect = lambda name: FakeCierresTable() if name == "cierres_caja_diario" else MagicMock()

    with (
        patch("app.services.order_service.get_supabase_client", return_value=None),
        patch("app.services.operations_service.get_supabase_client", return_value=fake_sb),
    ):
        # 1. Cerrar caja GLOBAL (total efectivo esperado: 11000 + 6700 = 17700)
        cierre_global = operations_service.close_daily_cash(
            operations_service.CierreCajaRequest(
                local_id="ALL",
                fecha_operativa="2026-12-08",
                operador_cierre="admin_global",
                total_efectivo_real=17500.0,
                observaciones="Cierre Global Centro Operaciones",
            )
        )
        assert cierre_global.estado == "cerrada"
        assert cierre_global.total_efectivo_esperado == 17700.0
        assert cierre_global.diferencia == -200.0

        # 2. Consultar RESTOBAR -> sigue ABIERTA (no fue afectada por cierre GLOBAL)
        resto_abierta = operations_service.calculate_daily_cash_close(
            local_id=RESTOBAR_ID,
            fecha_operativa="2026-12-08",
        )
        assert resto_abierta.estado == "abierta"
        assert resto_abierta.total_efectivo_esperado == 11000.0

        # 3. Cerrar RESTOBAR el mismo día -> coexiste sin pisar GLOBAL
        cierre_resto = operations_service.close_daily_cash(
            operations_service.CierreCajaRequest(
                local_id=RESTOBAR_ID,
                fecha_operativa="2026-12-08",
                operador_cierre="caja_restobar",
                total_efectivo_real=11000.0,
                observaciones="Cierre Individual Restobar",
            )
        )
        assert cierre_resto.estado == "cerrada"
        assert cierre_resto.diferencia == 0.0

        # 4. Re-leer ambos cierres -> cada uno conserva sus datos exactos
        check_global = operations_service.calculate_daily_cash_close(
            local_id="ALL",
            fecha_operativa="2026-12-08",
        )
        check_resto = operations_service.calculate_daily_cash_close(
            local_id=RESTOBAR_ID,
            fecha_operativa="2026-12-08",
        )
        assert len(stored_cierres) == 2
        assert check_global.estado == "cerrada"
        assert check_global.total_efectivo_real == 17500.0
        assert check_global.observaciones == "Cierre Global Centro Operaciones"
        assert check_resto.estado == "cerrada"
        assert check_resto.total_efectivo_real == 11000.0
        assert check_resto.observaciones == "Cierre Individual Restobar"

        # 5. Re-cerrar GLOBAL actualiza la fila GLOBAL sin duplicar ni afectar RESTOBAR
        operations_service.close_daily_cash(
            operations_service.CierreCajaRequest(
                local_id="ALL",
                fecha_operativa="2026-12-08",
                operador_cierre="admin_global",
                total_efectivo_real=17700.0,
                observaciones="Cierre Global Recontado OK",
            )
        )
        assert len(stored_cierres) == 2
        recheck_global = operations_service.calculate_daily_cash_close("ALL", "2026-12-08")
        recheck_resto = operations_service.calculate_daily_cash_close(RESTOBAR_ID, "2026-12-08")
        assert recheck_global.total_efectivo_real == 17700.0
        assert recheck_global.diferencia == 0.0
        assert recheck_resto.observaciones == "Cierre Individual Restobar"

