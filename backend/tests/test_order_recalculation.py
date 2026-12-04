from datetime import datetime
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

import pytest

from app.schemas.pedido import (
    AjusteItemStockInput,
    AjusteStockRequest,
    PedidoCreateRequest,
    PedidoItemCreate,
)
from app.services.catalog_service import PANADERIA_ID, RESTOBAR_ID, SHOP_SHELL_ID
from app.services.order_service import adjust_order_items_for_stock, create_order

ARG_TZ = ZoneInfo("America/Argentina/Buenos_Aires")


def test_remove_out_of_stock_item_and_recalculate_totals():
    dt = datetime(2026, 12, 3, 20, 30, tzinfo=ARG_TZ)
    with patch("app.services.order_service.get_supabase_client", return_value=None):
        pedido = create_order(
            PedidoCreateRequest(
                local_id=RESTOBAR_ID,
                local_codigo="RESTOBAR_CENTRO",
                cliente_nombre="Juan Pérez",
                cliente_whatsapp="5492344555111",
                direccion_entrega="Rivadavia 2850, Saladillo",
                lat=-35.6375,
                lng=-59.7788,
                metodo_pago="efectivo",
                paga_con=20000.0,
                items=[
                    PedidoItemCreate(
                        producto_id="p1",
                        nombre_snapshot="Hamburguesa Completa",
                        cantidad_pedida=1,
                        precio_unitario=9500.0,
                        requiere_cocina=True,
                    ),
                    PedidoItemCreate(
                        producto_id="p2",
                        nombre_snapshot="Coca-Cola 1.5L",
                        cantidad_pedida=2,
                        precio_unitario=3800.0,
                        requiere_cocina=False,
                    ),
                ],
            ),
            now=dt,
        )

        # Inicial: 9500 + 7600 = 17100 + 1500 envío = 18600 | vuelto = 1400
        assert pedido.subtotal == 17100.0
        assert pedido.costo_envio == 1500.0
        assert pedido.total == 18600.0
        assert pedido.vuelto == 1400.0

        # Quitar la hamburguesa por falta de stock y reducir Coca-Cola a 1
        item_hamburguesa = pedido.items[0]
        item_coca = pedido.items[1]
        actualizado = adjust_order_items_for_stock(
            pedido,
            AjusteStockRequest(
                operador="caja_centro",
                ajustes=[
                    AjusteItemStockInput(
                        item_id=item_hamburguesa.id,
                        cantidad_final=0,
                        motivo_ajuste="Sin medallones",
                    ),
                    AjusteItemStockInput(
                        item_id=item_coca.id,
                        cantidad_final=1,
                        motivo_ajuste="Solo quedaba 1 unidad",
                    ),
                ],
            ),
        )

    assert actualizado.estado == "ajuste_stock"
    assert actualizado.subtotal == 3800.0
    assert actualizado.total == 5300.0
    assert actualizado.vuelto == 14700.0
    assert "SIN STOCK (Quitado)" in actualizado.resumen_whatsapp


def test_create_multi_unit_order_validates_all_3_units():
    dt_ok = datetime(2026, 12, 3, 20, 0, tzinfo=ARG_TZ)
    req = PedidoCreateRequest(
        cliente_nombre="Lucía Fernández",
        cliente_whatsapp="5492344666777",
        direccion_entrega="Av. Moreno 3100, Saladillo",
        metodo_pago="transferencia",
        items=[
            PedidoItemCreate(
                producto_id="bbbb1111-1111-1111-1111-111111111111",
                nombre_snapshot="Combo Café con Leche + 3 Medialunas",
                cantidad_pedida=1,
                precio_unitario=5200.0,
                requiere_cocina=False,
                local_id=SHOP_SHELL_ID,
                local_codigo="SHOP_SHELL",
            ),
            PedidoItemCreate(
                producto_id="aaaa4444-4444-4444-4444-444444444444",
                nombre_snapshot="Docena de Facturas Surtidas",
                cantidad_pedida=1,
                precio_unitario=6200.0,
                requiere_cocina=False,
                local_id=PANADERIA_ID,
                local_codigo="PANADERIA_PASTELERIA",
            ),
            PedidoItemCreate(
                producto_id="aaaa1111-1111-1111-1111-111111111111",
                nombre_snapshot="Hamburguesa La Vienesa Completa",
                cantidad_pedida=1,
                precio_unitario=9500.0,
                requiere_cocina=True,
                local_id=RESTOBAR_ID,
                local_codigo="RESTOBAR",
            ),
        ],
    )

    with patch("app.services.order_service.get_supabase_client", return_value=None):
        pedido = create_order(req, now=dt_ok)

    assert pedido.unidades_negocio == ["SHOP_SHELL", "PANADERIA_PASTELERIA", "RESTOBAR"]
    assert pedido.subtotal == 20900.0
    assert pedido.costo_envio == 1500.0
    assert pedido.total == 22400.0
    assert "*[Shop Shell]*" in pedido.resumen_whatsapp
    assert "*[Panadería y Pastelería]*" in pedido.resumen_whatsapp
    assert "*[Restobar]*" in pedido.resumen_whatsapp

    # A las 22:30 Panadería está cerrada (07:00 a 22:00) -> debe rechazar el pedido combinado
    dt_panaderia_closed = datetime(2026, 12, 3, 22, 30, tzinfo=ARG_TZ)
    with patch("app.services.order_service.get_supabase_client", return_value=None):
        with pytest.raises(ValueError, match="Panadería y Pastelería"):
            create_order(req, now=dt_panaderia_closed)


def test_create_multi_unit_order_after_restobar_kitchen_cutoff():
    dt_late = datetime(2026, 12, 3, 23, 15, tzinfo=ARG_TZ)
    items_with_kitchen = [
        PedidoItemCreate(
            producto_id="bbbb1111-1111-1111-1111-111111111111",
            nombre_snapshot="Combo Café con Leche + 3 Medialunas",
            cantidad_pedida=1,
            precio_unitario=5200.0,
            requiere_cocina=False,
            local_codigo="SHOP_SHELL",
        ),
        PedidoItemCreate(
            producto_id="aaaa1111-1111-1111-1111-111111111111",
            nombre_snapshot="Hamburguesa La Vienesa Completa",
            cantidad_pedida=1,
            precio_unitario=9500.0,
            requiere_cocina=True,
            local_codigo="RESTOBAR",
        ),
    ]
    req_fail = PedidoCreateRequest(
        cliente_nombre="Diego",
        cliente_whatsapp="5492344111222",
        direccion_entrega="Moreno y Mitre, Saladillo",
        items=items_with_kitchen,
    )
    with patch("app.services.order_service.get_supabase_client", return_value=None):
        with pytest.raises(ValueError, match="23:00"):
            create_order(req_fail, now=dt_late)

    # Si en Restobar solo pide bebida (requiere_cocina=False) + Shop Shell -> permitido a las 23:15
    req_ok = PedidoCreateRequest(
        cliente_nombre="Diego",
        cliente_whatsapp="5492344111222",
        direccion_entrega="Moreno y Mitre, Saladillo",
        items=[
            items_with_kitchen[0],
            PedidoItemCreate(
                producto_id="aaaa5555-5555-5555-5555-555555555555",
                nombre_snapshot="Coca-Cola 1.5L",
                cantidad_pedida=1,
                precio_unitario=3800.0,
                requiere_cocina=False,
                local_codigo="RESTOBAR",
            ),
        ],
    )
    with patch("app.services.order_service.get_supabase_client", return_value=None):
        pedido = create_order(req_ok, now=dt_late)
    assert pedido.subtotal == 9000.0


def test_supabase_persistence_and_safe_fallback():
    dt = datetime(2026, 12, 3, 19, 0, tzinfo=ARG_TZ)
    mock_client = MagicMock()
    mock_table = MagicMock()
    mock_client.table.return_value = mock_table
    mock_table.insert.return_value.execute.return_value = MagicMock(
        data=[{"numero_pedido": 2055}]
    )
    mock_table.update.return_value.eq.return_value.execute.return_value = MagicMock(data=[])

    req = PedidoCreateRequest(
        cliente_nombre="Ana",
        cliente_whatsapp="5492344333444",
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
    )
    with patch("app.services.order_service.get_supabase_client", return_value=mock_client):
        pedido = create_order(req, now=dt)

    assert pedido.numero_pedido == 2055
    called_tables = [call.args[0] for call in mock_client.table.call_args_list]
    assert "pedidos" in called_tables
    assert "pedido_items" in called_tables
    assert "pedido_eventos_auditoria" in called_tables

    # Fallback seguro si Supabase lanza error
    failing_client = MagicMock()
    failing_client.table.side_effect = RuntimeError("Supabase down")
    with patch("app.services.order_service.get_supabase_client", return_value=failing_client):
        pedido_fallback = create_order(req, now=dt)
    assert pedido_fallback.total == 6700.0
