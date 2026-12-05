from collections import defaultdict

from app.schemas.operaciones import ComandaRutaOut
from app.schemas.pedido import PedidoItemOut, PedidoOut
from app.services.admin_service import get_system_config


def format_ars(amount: float) -> str:
    """Formatea montos en pesos argentinos (ej. $12.500)."""
    rounded = int(round(amount))
    return f"${rounded:,}".replace(",", ".")


def _group_items_by_unit(items: list[PedidoItemOut]) -> list[tuple[str, list[PedidoItemOut]]]:
    """Agrupa ítems conservando el orden de aparición según su unidad de negocio."""
    grouped: dict[str, list[PedidoItemOut]] = defaultdict(list)
    for item in items:
        unit_label = item.local_nombre or item.local_codigo or "General"
        grouped[unit_label].append(item)
    return list(grouped.items())


def build_whatsapp_order_summary(pedido: PedidoOut, is_stock_adjustment: bool = False) -> str:
    """
    Genera el resumen formateado para WhatsApp con desglose por unidad de negocio,
    datos bancarios de transferencia (alias/CBU) y aclaración de envío de comprobante
    al Centro de Operaciones antes de la salida de la moto.
    """
    header = (
        f"*LA VIENESAYA DELIVERY - PEDIDO #{pedido.numero_pedido} (AJUSTADO POR STOCK)*"
        if is_stock_adjustment
        else f"*LA VIENESAYA DELIVERY - PEDIDO #{pedido.numero_pedido}*"
    )

    lines = [
        header,
        f"Cliente: {pedido.cliente_nombre}",
        f"WhatsApp: {pedido.cliente_whatsapp}",
        f"Dirección: {pedido.direccion_entrega}",
    ]
    if pedido.referencias:
        lines.append(f"Referencias: {pedido.referencias}")

    zona_tag = "Dentro del perímetro" if pedido.es_dentro_perimetro else "Fuera del perímetro"
    lines.append(f"Zona: {zona_tag}")
    lines.append("")
    lines.append("*Detalle del pedido por unidad de negocio:*")

    for unit_name, unit_items in _group_items_by_unit(pedido.items):
        lines.append(f"*[{unit_name}]*")
        unit_subtotal = 0.0
        for item in unit_items:
            if item.estado_item == "sin_stock":
                lines.append(
                    f"~{item.cantidad_pedida}x {item.nombre_snapshot}~ -> *SIN STOCK (Quitado)*"
                )
            elif item.estado_item == "ajustado":
                lines.append(
                    f"- {item.cantidad_final}x {item.nombre_snapshot} "
                    f"(pedidas {item.cantidad_pedida}) = {format_ars(item.subtotal_item)}"
                )
                unit_subtotal += item.subtotal_item
            else:
                lines.append(
                    f"- {item.cantidad_final}x {item.nombre_snapshot} = {format_ars(item.subtotal_item)}"
                )
                unit_subtotal += item.subtotal_item
        lines.append(f"Subtotal {unit_name}: {format_ars(unit_subtotal)}")

    lines.append("")
    lines.append(f"Subtotal productos: {format_ars(pedido.subtotal)}")
    lines.append(f"Envío: {format_ars(pedido.costo_envio)}")
    if pedido.descuento > 0:
        lines.append(f"Descuento: -{format_ars(pedido.descuento)}")
    lines.append(f"*TOTAL A PAGAR: {format_ars(pedido.total)}*")
    lines.append(f"Medio de pago: {pedido.metodo_pago.upper()}")

    if pedido.metodo_pago == "efectivo" and pedido.paga_con is not None:
        lines.append(
            f"Paga con: {format_ars(pedido.paga_con)} | Vuelto: {format_ars(pedido.vuelto)}"
        )

    if pedido.metodo_pago == "transferencia":
        sys_cfg = get_system_config()
        lines.append("")
        lines.append("*Datos para transferencia:*")
        lines.append(f"Alias: {sys_cfg.bank_alias}")
        lines.append(f"CBU: {sys_cfg.bank_cbu}")
        lines.append(f"Titular: {sys_cfg.bank_titular}")
        lines.append(
            f"*IMPORTANTE:* Enviar el comprobante al Centro de Operaciones "
            f"({sys_cfg.whatsapp_operaciones}) antes de la salida de la moto."
        )

    if pedido.observaciones:
        lines.append(f"Obs: {pedido.observaciones}")

    return "\n".join(lines)


def build_whatsapp_delay_message(pedido: PedidoOut) -> str:
    """Genera el mensaje de WhatsApp informando estado y demora estimada al cliente."""
    estado_labels = {
        "pendiente": "Pendiente de confirmación",
        "confirmado": "Confirmado",
        "en_preparacion": "En preparación",
        "ajuste_stock": "Ajustado por stock",
        "en_ruta": "En camino con nuestro repartidor",
        "entregado": "Entregado",
        "cancelado": "Cancelado",
    }
    estado_txt = estado_labels.get(pedido.estado, pedido.estado)
    lines = [
        f"*LA VIENESAYA DELIVERY - PEDIDO #{pedido.numero_pedido}*",
        f"Hola {pedido.cliente_nombre}! Te actualizamos sobre tu pedido:",
        f"Estado: *{estado_txt}*",
        f"Demora estimada: *{pedido.demora_estimada_min} minutos*",
        f"Dirección: {pedido.direccion_entrega}",
    ]
    if pedido.metodo_pago == "transferencia" and not pedido.comprobante_verificado:
        sys_cfg = get_system_config()
        lines.append(
            f"Recordá enviar el comprobante de transferencia al {sys_cfg.whatsapp_operaciones} "
            "antes de la salida de la moto."
        )
    lines.append("¡Gracias por elegir La VienesaYa!")
    return "\n".join(lines)


def build_whatsapp_moto_route(comanda: ComandaRutaOut) -> str:
    """
    Genera la comanda de ruta lista para copiar o enviar por WhatsApp al repartidor,
    respetando estrictamente el orden de retiro operativo:
    1. Shop Shell (Ruta 205 y Av. Pereyra)
    2. Panadería y Pastelería (Av. Moreno 3100)
    3. Restobar (Moreno y Mitre)
    4. Entrega al domicilio del cliente (nombre, teléfono, dirección, referencia, zona).
    """
    lines = [
        f"*COMANDA DE RUTA {comanda.codigo_ruta}*",
        f"Repartidor: {comanda.repartidor_nombre}"
        + (f" ({comanda.moto_patente})" if comanda.moto_patente else ""),
        f"Paradas de entrega: {len(comanda.paradas)}",
        "",
    ]

    if comanda.pasos_retiro:
        lines.append("*ORDEN DE RETIRO Y ENTREGA:*")
        for idx, paso in enumerate(comanda.pasos_retiro, start=1):
            if paso.tipo == "retiro":
                lines.append(f"{idx}. *RETIRO - {paso.titulo}* ({paso.direccion})")
                for item_desc in paso.items:
                    lines.append(f"   • {item_desc}")
            else:
                lines.append(f"{idx}. *ENTREGA AL DOMICILIO*")
                lines.append(f"   Cliente: {paso.cliente_nombre or '-'}")
                lines.append(f"   Tel: {paso.cliente_whatsapp or '-'}")
                lines.append(f"   Dirección: {paso.direccion}")
                if paso.referencias:
                    lines.append(f"   Referencia: {paso.referencias}")
                if paso.zona_nombre:
                    lines.append(f"   Zona: {paso.zona_nombre}")
                if paso.detalle:
                    lines.append(f"   {paso.detalle}")
        lines.append("")

    if comanda.paradas:
        lines.append("*DETALLE DE COBROS POR PARADA:*")
        for parada in comanda.paradas:
            cobro = (
                f"COBRAR EFECTIVO {format_ars(parada.a_cobrar_efectivo)}"
                if parada.a_cobrar_efectivo > 0
                else f"PAGADO ({parada.metodo_pago.upper()})"
            )
            lines.append(
                f"#{parada.orden_entrega} | Pedido #{parada.numero_pedido} - {parada.cliente_nombre}"
            )
            lines.append(f"   Dir: {parada.direccion_entrega}")
            if parada.referencias:
                lines.append(f"   Ref: {parada.referencias}")
            if parada.zona_nombre:
                lines.append(f"   Zona: {parada.zona_nombre}")
            lines.append(f"   Tel: {parada.cliente_whatsapp} | {cobro}")

    lines.append("")
    lines.append(f"*TOTAL EFECTIVO A RENDIR: {format_ars(comanda.total_a_rendir_efectivo)}*")
    return "\n".join(lines)
