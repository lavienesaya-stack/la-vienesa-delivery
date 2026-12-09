import { formatARS } from "../../lib/api";
import type {
  EstadoPedido,
  Pedido,
  PedidoItem,
  UnidadNegocioCodigo,
} from "../../types/domain";

export interface UnidadOperativaMeta {
  orden: number;
  codigo: UnidadNegocioCodigo;
  nombre: string;
  nombreCorto: string;
  direccion: string;
  badgeClass: string;
  dotClass: string;
  borderClass: string;
}

export const UNIDADES_OPERATIVAS: Record<UnidadNegocioCodigo, UnidadOperativaMeta> = {
  SHOP_SHELL: {
    orden: 1,
    codigo: "SHOP_SHELL",
    nombre: "Shop Shell",
    nombreCorto: "1° Shop Shell",
    direccion: "Ruta 205 y Av. Pereyra",
    badgeClass: "bg-red-50 text-red-900 border-red-200",
    dotClass: "bg-red-600",
    borderClass: "border-l-red-600",
  },
  PANADERIA_PASTELERIA: {
    orden: 2,
    codigo: "PANADERIA_PASTELERIA",
    nombre: "Panadería y Pastelería",
    nombreCorto: "2° Panadería",
    direccion: "Av. Moreno 3100",
    badgeClass: "bg-amber-50 text-amber-950 border-amber-200",
    dotClass: "bg-amber-600",
    borderClass: "border-l-amber-500",
  },
  RESTOBAR: {
    orden: 3,
    codigo: "RESTOBAR",
    nombre: "Restobar",
    nombreCorto: "3° Restobar",
    direccion: "Moreno y Mitre",
    badgeClass: "bg-stone-100 text-stone-900 border-stone-300",
    dotClass: "bg-stone-800",
    borderClass: "border-l-stone-800",
  },
};

export const UNIDAD_ORDEN: UnidadNegocioCodigo[] = [
  "SHOP_SHELL",
  "PANADERIA_PASTELERIA",
  "RESTOBAR",
];

export const ESTADO_PEDIDO_META: Record<
  EstadoPedido,
  { label: string; pillClass: string; dotClass: string; cardAccentClass: string }
> = {
  pendiente: {
    label: "Pendiente",
    pillClass: "bg-amber-50 text-amber-950 border-amber-300",
    dotClass: "bg-amber-600",
    cardAccentClass: "border-l-amber-500",
  },
  confirmado: {
    label: "Confirmado",
    pillClass: "bg-sky-50 text-sky-950 border-sky-300",
    dotClass: "bg-sky-600",
    cardAccentClass: "border-l-sky-600",
  },
  en_preparacion: {
    label: "En Preparación",
    pillClass: "bg-indigo-50 text-indigo-950 border-indigo-300",
    dotClass: "bg-indigo-600",
    cardAccentClass: "border-l-indigo-600",
  },
  ajuste_stock: {
    label: "Ajuste Stock",
    pillClass: "bg-orange-50 text-orange-950 border-orange-300",
    dotClass: "bg-orange-600",
    cardAccentClass: "border-l-orange-600",
  },
  en_ruta: {
    label: "En Ruta",
    pillClass: "bg-violet-50 text-violet-950 border-violet-300",
    dotClass: "bg-violet-600",
    cardAccentClass: "border-l-violet-600",
  },
  entregado: {
    label: "Entregado",
    pillClass: "bg-emerald-50 text-emerald-950 border-emerald-300",
    dotClass: "bg-emerald-700",
    cardAccentClass: "border-l-emerald-700",
  },
  cancelado: {
    label: "Cancelado",
    pillClass: "bg-rose-50 text-rose-950 border-rose-300",
    dotClass: "bg-rose-700",
    cardAccentClass: "border-l-rose-600",
  },
};

export const DEMORAS_DISPONIBLES = [25, 35, 45, 60] as const;

export function resolveItemUnidadCodigo(item: PedidoItem): UnidadNegocioCodigo {
  const candidates = [
    item.unidad_negocio_codigo,
    item.local_codigo,
    item.local_nombre,
    item.nombre_snapshot,
  ]
    .filter(Boolean)
    .join(" ")
    .toUpperCase();

  if (
    candidates.includes("SHOP_SHELL") ||
    candidates.includes("SHELL") ||
    item.local_id === "33333333-3333-3333-3333-333333333333"
  ) {
    return "SHOP_SHELL";
  }
  if (
    candidates.includes("PANADERIA") ||
    candidates.includes("PANADERÍA") ||
    candidates.includes("PASTELERIA") ||
    item.local_id === "22222222-2222-2222-2222-222222222222"
  ) {
    return "PANADERIA_PASTELERIA";
  }
  return "RESTOBAR";
}

export function cleanItemSnapshotName(nombreSnapshot: string): string {
  return nombreSnapshot
    .replace(/^\[(Shop Shell|Panadería y Pastelería|Panadería|Restobar)\]\s*/i, "")
    .trim();
}

export function groupItemsByBusinessUnit(items: PedidoItem[]): Array<{
  unidad: UnidadOperativaMeta;
  items: PedidoItem[];
}> {
  const buckets: Record<UnidadNegocioCodigo, PedidoItem[]> = {
    SHOP_SHELL: [],
    PANADERIA_PASTELERIA: [],
    RESTOBAR: [],
  };

  for (const item of items) {
    const code = resolveItemUnidadCodigo(item);
    buckets[code].push(item);
  }

  return UNIDAD_ORDEN.filter((code) => buckets[code].length > 0).map((code) => ({
    unidad: UNIDADES_OPERATIVAS[code],
    items: buckets[code],
  }));
}

export function sanitizePhoneForWhatsApp(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return "5492344000000";
  if (digits.startsWith("54")) return digits;
  if (digits.startsWith("0")) return `549${digits.slice(1)}`;
  return `549${digits}`;
}

export function buildWhatsAppLink(phone: string, text: string): string {
  return `https://wa.me/${sanitizePhoneForWhatsApp(phone)}?text=${encodeURIComponent(text)}`;
}

export function buildDelayWhatsAppMessage(pedido: Pedido, demoraMin: number): string {
  const lines = [
    `*LA VIENESAYA DELIVERY — SALADILLO*`,
    `Hola *${pedido.cliente_nombre}*! Tu pedido *#${pedido.numero_pedido}* ya está en marcha.`,
    `Demora estimada de entrega: *${demoraMin} minutos* aprox.`,
    `Dirección: ${pedido.direccion_entrega}`,
    `Total: *${formatARS(pedido.total)}* (${pedido.metodo_pago.toUpperCase()})`,
  ];

  if (pedido.metodo_pago === "transferencia" && !pedido.comprobante_verificado) {
    lines.push(
      `Recordá enviarnos el comprobante de transferencia por este medio antes de que salga la moto. ¡Muchas gracias!`
    );
  } else {
    lines.push(`¡Te avisamos cuando salga la moto! Muchas gracias.`);
  }

  return lines.join("\n");
}

export function buildStockAdjustmentWhatsAppMessage(
  pedido: Pedido,
  quantities: Record<string, number>,
  motivos: Record<string, string>
): string {
  const nuevoSubtotal = pedido.items.reduce(
    (acc, it) => acc + (quantities[it.id] ?? it.cantidad_final) * it.precio_unitario,
    0
  );
  const nuevoTotal = Math.max(0, nuevoSubtotal + pedido.costo_envio - pedido.descuento);

  const lines: string[] = [
    `*LA VIENESAYA DELIVERY — PEDIDO #${pedido.numero_pedido} (ACTUALIZADO POR STOCK)*`,
    `Hola *${pedido.cliente_nombre}*, te informamos una actualización en tu pedido:`,
    ``,
  ];

  for (const group of groupItemsByBusinessUnit(pedido.items)) {
    lines.push(`*[${group.unidad.nombre}]*`);
    for (const item of group.items) {
      const qtyFinal = quantities[item.id] ?? item.cantidad_final;
      const motivo = motivos[item.id] || "Sin stock en el local";
      const nombre = cleanItemSnapshotName(item.nombre_snapshot);

      if (qtyFinal <= 0) {
        lines.push(`~${item.cantidad_pedida}x ${nombre}~ -> *SIN STOCK* (${motivo})`);
      } else if (qtyFinal < item.cantidad_pedida) {
        lines.push(
          `- *${qtyFinal}x* ${nombre} (antes ${item.cantidad_pedida}) = ${formatARS(
            qtyFinal * item.precio_unitario
          )} (${motivo})`
        );
      } else {
        lines.push(
          `- ${qtyFinal}x ${nombre} = ${formatARS(qtyFinal * item.precio_unitario)}`
        );
      }
    }
  }

  lines.push(``);
  lines.push(`Subtotal actualizado: ${formatARS(nuevoSubtotal)}`);
  lines.push(`Envío: ${formatARS(pedido.costo_envio)}`);
  if (pedido.descuento > 0) {
    lines.push(`Descuento: -${formatARS(pedido.descuento)}`);
  }
  lines.push(`*NUEVO TOTAL: ${formatARS(nuevoTotal)}*`);
  lines.push(`Medio de pago: ${pedido.metodo_pago.toUpperCase()}`);

  if (
    pedido.metodo_pago === "efectivo" &&
    pedido.paga_con !== null &&
    pedido.paga_con !== undefined &&
    pedido.paga_con >= nuevoTotal
  ) {
    lines.push(
      `Paga con: ${formatARS(pedido.paga_con)} | Nuevo vuelto: ${formatARS(
        pedido.paga_con - nuevoTotal
      )}`
    );
  }

  if (pedido.metodo_pago === "transferencia") {
    lines.push(`Si todavía no transferiste, por favor transferí el *nuevo total*.`);
  }

  return lines.join("\n");
}

export function getArgentinaDateYYYYMMDD(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}
