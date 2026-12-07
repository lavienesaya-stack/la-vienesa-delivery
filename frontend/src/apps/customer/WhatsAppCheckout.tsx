import { useState } from "react";
import {
  Bike,
  Check,
  Copy,
  Landmark,
  MessageCircle,
  ShieldCheck,
} from "lucide-react";
import type {
  CartItem,
  ConfigPago,
  GeoCheckResponse,
  MetodoPago,
  Pedido,
  UnidadNegocioCodigo,
} from "../../types/domain";
import { formatARS } from "../../lib/api";

interface Props {
  clienteNombre: string;
  clienteWhatsapp: string;
  direccion: string;
  referencias: string;
  metodoPago: MetodoPago;
  pagaCon: string;
  observaciones: string;
  cartItems: CartItem[];
  subtotal: number;
  costoEnvio: number;
  geoResult: GeoCheckResponse | null;
  configPago: ConfigPago;
  pedidoConfirmado: Pedido | null;
  submitting: boolean;
  onClienteNombreChange: (v: string) => void;
  onClienteWhatsappChange: (v: string) => void;
  onMetodoPagoChange: (v: MetodoPago) => void;
  onPagaConChange: (v: string) => void;
  onObservacionesChange: (v: string) => void;
  onConfirmOrder: () => void;
}

function CopyableField({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback silencioso si clipboard no está disponible
    }
  };

  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2">
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
          {label}
        </p>
        <p className="truncate font-mono text-xs font-semibold text-stone-900">
          {value}
        </p>
      </div>
      <button
        type="button"
        onClick={handleCopy}
        className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition active:scale-95 ${
          copied
            ? "bg-emerald-600 text-white"
            : "bg-stone-100 text-stone-800 hover:bg-amber-100 hover:text-amber-950"
        }`}
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? "Copiado" : "Copiar"}
      </button>
    </div>
  );
}

function buildUnifiedWhatsAppMessage(params: {
  pedido: Pedido | null;
  clienteNombre: string;
  clienteWhatsapp: string;
  direccion: string;
  referencias: string;
  cartItems: CartItem[];
  subtotal: number;
  costoEnvio: number;
  total: number;
  geoResult: GeoCheckResponse | null;
  configPago: ConfigPago;
  observaciones: string;
  metodoPago: MetodoPago;
}): string {
  const {
    pedido,
    clienteNombre,
    clienteWhatsapp,
    direccion,
    referencias,
    cartItems,
    subtotal,
    costoEnvio,
    total,
    geoResult,
    configPago,
    observaciones,
    metodoPago,
  } = params;

  const grouped = cartItems.reduce<
    Record<UnidadNegocioCodigo, { nombre: string; items: CartItem[] }>
  >(
    (acc, it) => {
      if (!acc[it.unidadCodigo]) {
        acc[it.unidadCodigo] = { nombre: it.unidadNombre, items: [] };
      }
      acc[it.unidadCodigo].items.push(it);
      return acc;
    },
    {} as Record<UnidadNegocioCodigo, { nombre: string; items: CartItem[] }>
  );

  const lines: string[] = [
    `*LA VIENESAYA DELIVERY — SALADILLO*`,
    pedido ? `*Pedido #${pedido.numero_pedido}*` : `*Nuevo Pedido Unificado*`,
    `Cliente: ${clienteNombre || "Cliente Saladillo"} (${clienteWhatsapp || "s/n"})`,
    `Dirección: ${direccion}${referencias ? ` (${referencias})` : ""}`,
    `Zona: ${
      geoResult?.es_dentro_perimetro === false
        ? "Fuera de perímetro (con recargo)"
        : "Dentro del perímetro urbano"
    }`,
    ``,
    `*Detalle por unidad:*`,
  ];

  Object.values(grouped).forEach((g) => {
    lines.push(`• *${g.nombre}*`);
    g.items.forEach((it) => {
      lines.push(
        `   - ${it.cantidad}x ${it.producto.nombre} (${formatARS(
          it.producto.precio_base * it.cantidad
        )})`
      );
    });
  });

  lines.push(``);
  lines.push(`Subtotal: ${formatARS(subtotal)}`);
  lines.push(`Envío: ${formatARS(costoEnvio)}`);
  lines.push(`*TOTAL: ${formatARS(total)}*`);
  lines.push(
    `Medio de pago: ${
      metodoPago === "transferencia"
        ? `Transferencia a ${configPago.alias}`
        : metodoPago.toUpperCase()
    }`
  );
  if (observaciones.trim()) {
    lines.push(`Obs: ${observaciones.trim()}`);
  }
  if (metodoPago === "transferencia") {
    lines.push(``);
    lines.push(
      `📎 *Adjunto comprobante de transferencia antes de la salida de la moto.*`
    );
  }

  return lines.join("\n");
}

export function WhatsAppCheckout({
  clienteNombre,
  clienteWhatsapp,
  direccion,
  referencias,
  metodoPago,
  pagaCon,
  observaciones,
  cartItems,
  subtotal,
  costoEnvio,
  geoResult,
  configPago,
  pedidoConfirmado,
  submitting,
  onClienteNombreChange,
  onClienteWhatsappChange,
  onMetodoPagoChange,
  onPagaConChange,
  onObservacionesChange,
  onConfirmOrder,
}: Props) {
  const total = subtotal + costoEnvio;
  const pagaConNum = Number(pagaCon) || 0;
  const vuelto = metodoPago === "efectivo" && pagaConNum >= total ? pagaConNum - total : 0;

  const waPhone = (configPago.whatsapp_centro_operaciones || "5492344400000").replace(
    /\D/g,
    ""
  );
  const waText = buildUnifiedWhatsAppMessage({
    pedido: pedidoConfirmado,
    clienteNombre,
    clienteWhatsapp,
    direccion,
    referencias,
    cartItems,
    subtotal,
    costoEnvio,
    total,
    geoResult,
    configPago,
    observaciones,
    metodoPago,
  });
  const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(waText)}`;

  return (
    <section className="rounded-3xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
          <Landmark className="h-4 w-4" />
        </div>
        <div>
          <h2 className="font-display text-base font-bold text-stone-900">
            Checkout y Transferencia Única
          </h2>
          <p className="text-[11px] text-stone-500">
            Cuenta única La Vienesa • Validación previa a salida de moto
          </p>
        </div>
      </div>

      <div className="space-y-3">
        {/* Datos del cliente */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              Tu nombre y apellido
            </label>
            <input
              type="text"
              value={clienteNombre}
              onChange={(e) => onClienteNombreChange(e.target.value)}
              placeholder="Ej: Sofía Gómez"
              className="w-full rounded-xl border border-stone-300 bg-stone-50/50 px-3 py-2.5 text-sm focus:border-amber-600 focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-700">
              Tu WhatsApp
            </label>
            <input
              type="tel"
              value={clienteWhatsapp}
              onChange={(e) => onClienteWhatsappChange(e.target.value)}
              placeholder="Ej: 2344 555111"
              className="w-full rounded-xl border border-stone-300 bg-stone-50/50 px-3 py-2.5 text-sm focus:border-amber-600 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {/* Selector de medio de pago (Transferencia destacada por defecto) */}
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-stone-700">
            Medio de pago
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onMetodoPagoChange("transferencia")}
              className={`rounded-xl border px-3 py-2.5 text-left transition ${
                metodoPago === "transferencia"
                  ? "border-stone-900 bg-stone-900 text-white"
                  : "border-stone-200 bg-stone-50 text-stone-700"
              }`}
            >
              <span className="block text-xs font-bold">Transferencia Bancaria</span>
              <span className="block text-[10px] opacity-80">
                Cuenta única La Vienesa
              </span>
            </button>

            <button
              type="button"
              onClick={() => onMetodoPagoChange("efectivo")}
              className={`rounded-xl border px-3 py-2.5 text-left transition ${
                metodoPago === "efectivo"
                  ? "border-stone-900 bg-stone-900 text-white"
                  : "border-stone-200 bg-stone-50 text-stone-700"
              }`}
            >
              <span className="block text-xs font-bold">Efectivo al recibir</span>
              <span className="block text-[10px] opacity-80">
                Pago en puerta a la moto
              </span>
            </button>
          </div>
        </div>

        {/* Datos bancarios copiables de /pedidos/config-pago */}
        {metodoPago === "transferencia" && (
          <div className="space-y-2 rounded-2xl border border-amber-200 bg-[#FAF7F2] p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-200/70 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-950">
                  <ShieldCheck className="h-3 w-3" />
                  Cuenta Única Oficial
                </span>
                <p className="mt-1 text-xs font-bold text-stone-900">
                  Titular: {configPago.titular}
                </p>
                {(configPago.banco || configPago.cuit) && (
                  <p className="text-[11px] text-stone-500">
                    {[configPago.banco, configPago.cuit ? `CUIT ${configPago.cuit}` : ""]
                      .filter(Boolean)
                      .join(" • ")}
                  </p>
                )}
              </div>
              {configPago.es_respaldo_local && (
                <span className="rounded-md bg-stone-200 px-1.5 py-0.5 text-[10px] font-semibold text-stone-600">
                  Config local
                </span>
              )}
            </div>

            <CopyableField label="Alias (copiable)" value={configPago.alias} />
            <CopyableField label="CBU (copiable)" value={configPago.cbu} />

            <div className="flex items-start gap-2 rounded-xl bg-amber-100/70 px-3 py-2 text-[11px] font-medium text-amber-950">
              <Bike className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
              <span>
                {configPago.instrucciones ||
                  "Transferí el total y enviá el comprobante al Centro de Operaciones por WhatsApp antes de la salida de la moto."}
              </span>
            </div>
          </div>
        )}

        {metodoPago === "efectivo" && (
          <div className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-stone-50 p-3">
            <input
              type="number"
              value={pagaCon}
              onChange={(e) => onPagaConChange(e.target.value)}
              placeholder="¿Con cuánto pagás?"
              className="w-1/2 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
            />
            <div className="text-xs font-medium text-stone-600">
              Vuelto estimado:{" "}
              <strong className="font-mono text-stone-900">{formatARS(vuelto)}</strong>
            </div>
          </div>
        )}

        <textarea
          value={observaciones}
          onChange={(e) => onObservacionesChange(e.target.value)}
          rows={2}
          placeholder="Observaciones (ej: sin cebolla, timbre roto, etc.)"
          className="w-full rounded-xl border border-stone-300 bg-stone-50/50 px-3 py-2 text-sm focus:border-amber-600 focus:bg-white focus:outline-none"
        />

        {/* Resumen económico: Subtotal, Envío y Total */}
        <div className="rounded-2xl bg-stone-900 p-4 text-white">
          <div className="space-y-1.5 text-xs text-stone-300">
            <div className="flex justify-between">
              <span>Subtotal productos</span>
              <span className="font-mono font-semibold text-white">
                {formatARS(subtotal)}
              </span>
            </div>
            <div className="flex justify-between">
              <span>
                Envío (
                {geoResult?.es_dentro_perimetro === false
                  ? "Fuera de perímetro"
                  : "Tarifa estándar"}
                )
              </span>
              <span className="font-mono font-semibold text-white">
                {formatARS(costoEnvio)}
              </span>
            </div>
          </div>

          <div className="mt-3 flex items-baseline justify-between border-t border-stone-700 pt-3">
            <span className="text-sm font-bold text-amber-300">
              {metodoPago === "transferencia" ? "Total a transferir" : "Total del pedido"}
            </span>
            <span className="font-mono text-2xl font-extrabold text-white">
              {formatARS(total)}
            </span>
          </div>
        </div>

        {/* Botón de confirmación */}
        <button
          type="button"
          onClick={onConfirmOrder}
          disabled={submitting || subtotal <= 0}
          className="w-full rounded-2xl bg-amber-500 py-3.5 text-sm font-extrabold text-stone-950 shadow-sm transition hover:bg-amber-400 active:scale-[0.99] disabled:opacity-45"
        >
          {submitting
            ? "Registrando pedido en Operaciones..."
            : pedidoConfirmado
              ? `Actualizar / Registrar nuevo pedido (${formatARS(total)})`
              : `Confirmar Pedido (${formatARS(total)})`}
        </button>

        {/* Confirmación + Botón directo a WhatsApp del Centro de Operaciones */}
        {pedidoConfirmado ? (
          <div className="animate-slide-up space-y-2.5 rounded-2xl border-2 border-emerald-500 bg-emerald-50 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-extrabold uppercase tracking-wide text-emerald-900">
                Pedido #{pedidoConfirmado.numero_pedido} registrado
              </p>
              <span className="inline-flex items-center justify-center rounded-full bg-emerald-200 px-3 py-1 text-center text-[10px] font-bold leading-none text-emerald-900">
                Listo para comprobante
              </span>
            </div>

            <p className="text-xs text-emerald-900">
              Enviá ahora tu comprobante al{" "}
              <strong>
                {configPago.nombre_centro_operaciones || "Centro de Operaciones"}
              </strong>{" "}
              para habilitar la salida de la moto.
            </p>

            <a
              href={waUrl}
              target="_blank"
              rel="noreferrer"
              className="flex h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-emerald-600 px-4 text-sm font-extrabold text-white shadow transition hover:bg-emerald-700 active:scale-[0.99]"
            >
              <MessageCircle className="h-6 w-6 shrink-0" />
              <span>Enviar comprobante por WhatsApp</span>
            </a>
          </div>
        ) : (
          <a
            href={waUrl}
            target="_blank"
            rel="noreferrer"
            className={`flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-600 bg-emerald-50 py-3 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 ${
              subtotal <= 0 ? "pointer-events-none opacity-40" : ""
            }`}
          >
            <MessageCircle className="h-4 w-4" />
            WhatsApp directo Centro de Operaciones (enviar comprobante)
          </a>
        )}
      </div>
    </section>
  );
}
