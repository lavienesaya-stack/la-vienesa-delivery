from app.core.config import settings
from app.schemas.pedido import PedidoItemOut, PedidoOut
from app.services.whatsapp_service import build_whatsapp_order_summary


def test_whatsapp_summary_formatting():
    pedido = PedidoOut(
        id="ord-1",
        numero_pedido=1042,
        local_id="11111111-1111-1111-1111-111111111111",
        local_codigo="RESTOBAR",
        cliente_nombre="María Gómez",
        cliente_whatsapp="5492344123456",
        estado="confirmado",
        direccion_entrega="Belgrano 3200, Saladillo",
        referencias="Portón negro",
        lat=-35.638,
        lng=-59.779,
        es_dentro_perimetro=True,
        zona_nombre="Dentro del Perímetro Urbano",
        subtotal=12500.0,
        costo_envio=1500.0,
        descuento=0.0,
        total=14000.0,
        metodo_pago="transferencia",
        items=[
            PedidoItemOut(
                id="it-1",
                producto_id="p1",
                nombre_snapshot="Lomo Completo",
                cantidad_pedida=1,
                cantidad_final=1,
                precio_unitario=12500.0,
                subtotal_item=12500.0,
                estado_item="activo",
                local_id="11111111-1111-1111-1111-111111111111",
                local_codigo="RESTOBAR",
                local_nombre="Restobar",
            )
        ],
    )
    text = build_whatsapp_order_summary(pedido)
    assert "PEDIDO #1042" in text
    assert "María Gómez" in text
    assert "Dentro del perímetro" in text
    assert "*TOTAL A PAGAR: $14.000*" in text
    assert "TRANSFERENCIA" in text
    assert settings.BANK_ALIAS in text
    assert settings.BANK_CBU in text
    assert settings.BANK_TITULAR in text
    assert settings.WHATSAPP_OPERACIONES in text
    assert "antes de la salida de la moto" in text


def test_whatsapp_summary_multi_unit_breakdown():
    pedido = PedidoOut(
        id="ord-2",
        numero_pedido=1043,
        local_id="33333333-3333-3333-3333-333333333333",
        local_codigo="SHOP_SHELL",
        unidades_negocio=["SHOP_SHELL", "PANADERIA_PASTELERIA", "RESTOBAR"],
        cliente_nombre="Carlos López",
        cliente_whatsapp="5492344999888",
        estado="pendiente",
        direccion_entrega="Av. Moreno 3100, Saladillo",
        lat=-35.6392,
        lng=-59.7811,
        es_dentro_perimetro=True,
        zona_nombre="Dentro del Perímetro Urbano",
        subtotal=20900.0,
        costo_envio=1500.0,
        descuento=0.0,
        total=22400.0,
        metodo_pago="transferencia",
        items=[
            PedidoItemOut(
                id="it-1",
                producto_id="b1",
                nombre_snapshot="Combo Café + 3 Medialunas",
                cantidad_pedida=1,
                cantidad_final=1,
                precio_unitario=5200.0,
                subtotal_item=5200.0,
                local_codigo="SHOP_SHELL",
                local_nombre="Shop Shell",
            ),
            PedidoItemOut(
                id="it-2",
                producto_id="b2",
                nombre_snapshot="Docena de Facturas Surtidas",
                cantidad_pedida=1,
                cantidad_final=1,
                precio_unitario=6200.0,
                subtotal_item=6200.0,
                local_codigo="PANADERIA_PASTELERIA",
                local_nombre="Panadería y Pastelería",
            ),
            PedidoItemOut(
                id="it-3",
                producto_id="b3",
                nombre_snapshot="Hamburguesa La Vienesa Completa",
                cantidad_pedida=1,
                cantidad_final=1,
                precio_unitario=9500.0,
                subtotal_item=9500.0,
                local_codigo="RESTOBAR",
                local_nombre="Restobar",
            ),
        ],
    )
    text = build_whatsapp_order_summary(pedido)
    assert "*[Shop Shell]*" in text
    assert "Subtotal Shop Shell: $5.200" in text
    assert "*[Panadería y Pastelería]*" in text
    assert "Subtotal Panadería y Pastelería: $6.200" in text
    assert "*[Restobar]*" in text
    assert "Subtotal Restobar: $9.500" in text
    assert "*TOTAL A PAGAR: $22.400*" in text
