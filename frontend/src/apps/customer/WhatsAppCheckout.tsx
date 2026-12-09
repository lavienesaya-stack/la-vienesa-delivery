import { useState } from "react";
import {
  AlertCircle,
  Banknote,
  Bike,
  Check,
  Copy,
  CreditCard,
  Landmark,
  MessageCircle,
  ShieldCheck,
  Smartphone,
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

const PAYMENT_OPTIONS: Array<{
  id: MetodoPago;
  title: string;
  subtitle: string;
  icon: typeof Landmark;
}> = [
  {
    id: "transferencia",
    title: "Transferencia",
    subtitle: "Cuenta única oficial",
    icon: Landmark,
  },
  {
    id: "efectivo",
    title: "Efectivo",
    subtitle: "Pago en puerta / vuelto",
    icon: Banknote,
  },
  {
    id: "mercadopago",
    title: "Mercado Pago",
    subtitle: "Alias / CVU + comprobante",
    icon: Smartphone,
  },
  {
    id: "debito",
    title: "Débito",
    subtitle: "Coordinar posnet / link",
    icon: CreditCard,
  },
];

function formatPaymentLabel(metodoPago: MetodoPago, alias: string): string {
  switch (metodoPago) {
    case "transferencia":
      return `Transferencia a ${alias}`;
    case "mercadopago":
      return `Mercado Pago (Alias ${alias})`;
    case "debito":
      return "Tarjeta de Débito";
    case "efectivo":
      return "Efectivo al recibir";
  }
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
        <p className="text-[11px] font-bold uppercase tracking-wider text-stone-600">
          {label}
        </p>
        <p className="truncate font-mono text-xs font-bold text-stone-950">
          {value}
        </p>
      </div>
      <button
        type="button"
        onClick={handleCopy}
        aria-label={`Copiar ${label}`}
        className={`inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors active:scale-95 ${
          copied
            ? "bg-emerald-700 text-white"
            : "border border-stone-200 bg-stone-100 text-stone-900 hover:bg-amber-100 hover:text-amber-950"
        }`}
      >
        {copied ? (
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>{copied ? "Copiado" : "Copiar"}</span>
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
  pagaConNum: number;
  vuelto: number;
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
    pagaConNum,
    vuelto,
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
  lines.push(`Medio de pago: ${formatPaymentLabel(metodoPago, configPago.alias)}`);
  if (metodoPago === "efectivo" && pagaConNum >= total && pagaConNum > 0) {
    lines.push(`Paga con: ${formatARS(pagaConNum)} | Vuelto: ${formatARS(vuelto)}`);
  }
  if (observaciones.trim()) {
    lines.push(`Obs: ${observaciones.trim()}`);
  }
  if (metodoPago === "transferencia" || metodoPago === "mercadopago") {
    lines.push(``);
    lines.push(
      `*COMPROBANTE:* Adjunto comprobante de pago antes de la salida de la moto.`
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
  const pagaConInsuficiente =
    metodoPago === "efectivo" && pagaCon.trim() !== "" && pagaConNum > 0 && pagaConNum < total;
  const requiresReceipt =
    metodoPago === "transferencia" || metodoPago === "mercadopago";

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
    pagaConNum,
    vuelto,
  });
  const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(waText)}`;

  return (
    <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-sm">
      <div className="mb-3.5 flex items-center gap-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-900">
          <Landmark className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold text-stone-900">
            3. Pago y Envío por WhatsApp
          </h2>
          <p className="text-xs text-stone-600">
            Cuenta única La Vienesa · Validación previa a salida de moto
          </p>
        </div>
      </div>

      <div className="space-y-3.5">
        {/* Datos del cliente */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="checkout-nombre"
              className="mb-1 block text-xs font-bold text-stone-800"
            >
              Tu nombre y apellido
            </label>
            <input
              id="checkout-nombre"
              type="text"
              autoComplete="name"
              value={clienteNombre}
              onChange={(e) => onClienteNombreChange(e.target.value)}
              placeholder="Ej: Sofía Gómez"
              className="w-full rounded-xl border border-stone-300 bg-stone-50/70 px-3 py-2.5 text-sm text-stone-900 placeholder:text-stone-500 transition-colors focus:border-amber-700 focus:bg-white"
            />
          </div>
          <div>
            <label
              htmlFor="checkout-whatsapp"
              className="mb-1 block text-xs font-bold text-stone-800"
            >
              Tu WhatsApp
            </label>
            <input
              id="checkout-whatsapp"
              type="tel"
              autoComplete="tel"
              value={clienteWhatsapp}
              onChange={(e) => onClienteWhatsappChange(e.target.value)}
              placeholder="Ej: 2344 555111"
              className="w-full rounded-xl border border-stone-300 bg-stone-50/70 px-3 py-2.5 text-sm text-stone-900 placeholder:text-stone-500 transition-colors focus:border-amber-700 focus:bg-white"
            />
          </div>
        </div>

        {/* Selector de medio de pago (4 opciones: Transferencia, Efectivo, Mercado Pago, Débito) */}
        <fieldset>
          <legend className="mb-1.5 block text-xs font-bold text-stone-800">
            Medio de pago
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {PAYMENT_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const selected = metodoPago === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onMetodoPagoChange(opt.id)}
                  className={`flex cursor-pointer items-start gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                    selected
                      ? "border-stone-950 bg-[#171412] text-white shadow-sm"
                      : "border-stone-300 bg-stone-50/80 text-stone-800 hover:border-stone-400 hover:bg-white"
                  }`}
                >
                  <Icon
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      selected ? "text-amber-400" : "text-stone-700"
                    }`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-extrabold">
                      {opt.title}
                    </span>
                    <span
                      className={`block truncate text-[11px] ${
                        selected ? "text-stone-300" : "text-stone-600"
                      }`}
                    >
                      {opt.subtitle}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Datos bancarios copiables para Transferencia o Mercado Pago */}
        {requiresReceipt && (
          <div className="space-y-2.5 rounded-2xl border border-amber-300/90 bg-[#FAF6F0] p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-950">
                  <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  Cuenta Única Oficial
                </span>
                <p className="mt-1.5 text-xs font-extrabold text-stone-950">
                  Titular: {configPago.titular}
                </p>
                {(configPago.banco || configPago.cuit) && (
                  <p className="text-xs text-stone-600">
                    {[configPago.banco, configPago.cuit ? `CUIT ${configPago.cuit}` : ""]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
              </div>
              {configPago.es_respaldo_local && (
                <span className="rounded-md bg-stone-200 px-2 py-0.5 text-[11px] font-semibold text-stone-700">
                  Config local
                </span>
              )}
            </div>

            <CopyableField label="Alias (copiable)" value={configPago.alias} />
            <CopyableField label="CBU / CVU (copiable)" value={configPago.cbu} />

            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-100/80 px-3 py-2.5 text-xs font-semibold leading-snug text-amber-950">
              <Bike className="mt-0.5 h-4 w-4 shrink-0 text-amber-900" aria-hidden="true" />
              <span>
                {configPago.instrucciones ||
                  "Transferí el total y enviá el comprobante al Centro de Operaciones por WhatsApp antes de la salida de la moto."}
              </span>
            </div>
          </div>
        )}

        {/* Cálculo de vuelto para Efectivo */}
        {metodoPago === "efectivo" && (
          <div className="space-y-2 rounded-2xl border border-stone-200 bg-stone-50 p-3.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex-1">
                <label
                  htmlFor="checkout-paga-con"
                  className="mb-1 block text-xs font-bold text-stone-800"
                >
                  ¿Con cuánto pagás? ($ ARS)
                </label>
                <input
                  id="checkout-paga-con"
                  type="number"
                  min={0}
                  step={100}
                  value={pagaCon}
                  onChange={(e) => onPagaConChange(e.target.value)}
                  placeholder={`Ej: ${Math.ceil(total / 1000) * 1000}`}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-mono text-sm font-bold text-stone-950 placeholder:font-sans placeholder:font-normal placeholder:text-stone-500"
                />
              </div>
              <div className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 sm:text-right">
                <span className="block text-[11px] text-stone-600">Vuelto estimado</span>
                <strong className="font-mono text-base font-extrabold text-stone-950 tabular-nums">
                  {formatARS(vuelto)}
                </strong>
              </div>
            </div>
            {pagaConInsuficiente && (
              <p
                role="alert"
                className="flex items-center gap-1.5 text-xs font-semibold text-red-800"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                El monto ingresado es menor al total del pedido ({formatARS(total)}).
              </p>
            )}
          </div>
        )}

        {/* Aviso informativo para Tarjeta de Débito */}
        {metodoPago === "debito" && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-stone-200 bg-stone-50 p-3.5 text-xs font-medium text-stone-800">
            <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-stone-700" aria-hidden="true" />
            <span>
              Al confirmar, coordinamos el cobro con <strong>posnet en puerta o link de pago</strong> directamente por WhatsApp con el Centro de Operaciones.
            </span>
          </div>
        )}

        <div>
          <label
            htmlFor="checkout-observaciones"
            className="mb-1 block text-xs font-bold text-stone-800"
          >
            Observaciones del pedido (opcional)
          </label>
          <textarea
            id="checkout-observaciones"
            value={observaciones}
            onChange={(e) => onObservacionesChange(e.target.value)}
            rows={2}
            placeholder="Ej: sin cebolla, timbre roto, avisar al llegar"
            className="w-full rounded-xl border border-stone-300 bg-stone-50/70 px-3 py-2 text-sm text-stone-900 placeholder:text-stone-500 transition-colors focus:border-amber-700 focus:bg-white"
          />
        </div>

        {/* Resumen económico: Subtotal, Envío y Total */}
        <div className="lv-dark-surface rounded-2xl bg-[#171412] p-4 text-white">
          <div className="space-y-1.5 text-xs text-stone-300">
            <div className="flex justify-between gap-2">
              <span>Subtotal productos</span>
              <span className="font-mono font-bold text-white tabular-nums">
                {formatARS(subtotal)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span>
                Envío (
                {geoResult?.es_dentro_perimetro === false
                  ? "Fuera de perímetro"
                  : "Tarifa estándar"}
                )
              </span>
              <span className="font-mono font-bold text-white tabular-nums">
                {formatARS(costoEnvio)}
              </span>
            </div>
          </div>

          <div className="mt-3 flex items-baseline justify-between gap-2 border-t border-stone-700/80 pt-3">
            <span className="text-sm font-extrabold text-amber-300">
              {requiresReceipt ? "Total a transferir" : "Total del pedido"}
            </span>
            <span className="font-mono text-2xl font-extrabold text-white tabular-nums">
              {formatARS(total)}
            </span>
          </div>
        </div>

        {/* Botón de confirmación */}
        <button
          type="button"
          onClick={onConfirmOrder}
          disabled={submitting || subtotal <= 0}
          className="w-full cursor-pointer rounded-2xl bg-amber-400 px-4 py-3.5 text-sm font-extrabold text-stone-950 shadow-sm transition-colors hover:bg-amber-300 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {submitting
            ? "Registrando pedido en Operaciones..."
            : pedidoConfirmado
              ? `Actualizar / Registrar nuevo pedido (${formatARS(total)})`
              : `Confirmar Pedido (${formatARS(total)})`}
        </button>

        {/* Confirmación + Botón directo a WhatsApp del Centro de Operaciones */}
        {pedidoConfirmado ? (
          <div
            role="status"
            className="animate-slide-up space-y-3 rounded-2xl border-2 border-emerald-600 bg-emerald-50 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-extrabold uppercase tracking-wide text-emerald-950">
                Pedido #{pedidoConfirmado.numero_pedido} registrado
              </p>
              <span className="inline-flex items-center justify-center whitespace-nowrap rounded-full bg-emerald-200 px-3 py-1 text-center text-[11px] font-extrabold leading-none text-emerald-950">
                {requiresReceipt ? "Listo para comprobante" : "Listo para coordinar"}
              </span>
            </div>

            <p className="text-xs font-medium leading-relaxed text-emerald-950">
              {requiresReceipt ? (
                <>
                  Enviá ahora tu comprobante al{" "}
                  <strong>
                    {configPago.nombre_centro_operaciones || "Centro de Operaciones"}
                  </strong>{" "}
                  para habilitar la salida de la moto.
                </>
              ) : (
                <>
                  Enviá tu pedido por WhatsApp al{" "}
                  <strong>
                    {configPago.nombre_centro_operaciones || "Centro de Operaciones"}
                  </strong>{" "}
                  para confirmar la salida de la moto.
                </>
              )}
            </p>

            <a
              href={waUrl}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-extrabold text-white shadow-sm transition-colors hover:bg-emerald-800 active:scale-[0.99]"
            >
              <MessageCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>
                {requiresReceipt
                  ? "Enviar comprobante por WhatsApp"
                  : "Enviar pedido por WhatsApp"}
              </span>
            </a>
          </div>
        ) : (
          <a
            href={waUrl}
            target="_blank"
            rel="noreferrer"
            aria-disabled={subtotal <= 0}
            className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border border-emerald-700 bg-emerald-50 px-4 py-2.5 text-center text-xs font-extrabold text-emerald-900 transition-colors hover:bg-emerald-100 ${
              subtotal <= 0 ? "pointer-events-none opacity-45" : "cursor-pointer"
            }`}
          >
            <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {requiresReceipt
                ? "WhatsApp Centro de Operaciones (enviar comprobante)"
                : "WhatsApp directo Centro de Operaciones"}
            </span>
          </a>
        )}
      </div>
    </section>
  );
}
