import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  MessageCircle,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import type { Pedido } from "../../types/domain";
import { formatARS } from "../../lib/api";
import {
  buildStockAdjustmentWhatsAppMessage,
  buildWhatsAppLink,
  cleanItemSnapshotName,
  resolveItemUnidadCodigo,
  UNIDADES_OPERATIVAS,
} from "./orderUtils";

interface Props {
  pedido: Pedido;
  onClose: () => void;
  onSave: (
    pedidoId: string,
    ajustes: Array<{ item_id: string; cantidad_final: number; motivo_ajuste: string }>
  ) => Promise<Pedido | void>;
}

const MOTIVO_PRESETS = [
  "Sin stock en local",
  "Stock parcial disponible",
  "Fuera de horario de cocina",
];

export function StockAdjustmentModal({ pedido, onClose, onSave }: Props) {
  const [quantities, setQuantities] = useState<Record<string, number>>(
    Object.fromEntries(pedido.items.map((it) => [it.id, it.cantidad_final]))
  );
  const [motivos, setMotivos] = useState<Record<string, string>>(
    Object.fromEntries(
      pedido.items.map((it) => [it.id, it.motivo_ajuste || "Sin stock en local"])
    )
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  // Cerrar con Escape para ergonomía en PC Windows
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving]);

  const nuevoSubtotal = useMemo(
    () =>
      pedido.items.reduce(
        (acc, it) => acc + (quantities[it.id] ?? it.cantidad_final) * it.precio_unitario,
        0
      ),
    [pedido.items, quantities]
  );

  const nuevoTotal = Math.max(0, nuevoSubtotal + pedido.costo_envio - pedido.descuento);
  const diferenciaTotal = nuevoTotal - pedido.total;

  const nuevoVuelto =
    pedido.metodo_pago === "efectivo" &&
    pedido.paga_con !== null &&
    pedido.paga_con !== undefined &&
    pedido.paga_con >= nuevoTotal
      ? pedido.paga_con - nuevoTotal
      : 0;

  const liveWhatsAppText = useMemo(
    () => buildStockAdjustmentWhatsAppMessage(pedido, quantities, motivos),
    [pedido, quantities, motivos]
  );

  const buildAjustesPayload = () =>
    pedido.items.map((it) => ({
      item_id: it.id,
      cantidad_final: quantities[it.id] ?? it.cantidad_final,
      motivo_ajuste:
        (quantities[it.id] ?? it.cantidad_final) < it.cantidad_pedida
          ? motivos[it.id] || "Sin stock en local"
          : "",
    }));

  const handleSubmit = async (openWhatsAppAfter: boolean) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const updated = await onSave(pedido.id, buildAjustesPayload());
      if (openWhatsAppAfter) {
        const msg =
          updated && updated.resumen_whatsapp
            ? updated.resumen_whatsapp
            : liveWhatsAppText;
        const url = buildWhatsAppLink(pedido.cliente_whatsapp, msg);
        window.open(url, "_blank", "noopener,noreferrer");
      }
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "No se pudo guardar el ajuste de stock"
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/65 p-3 sm:p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-stone-300 bg-white shadow-2xl">
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-3 border-b border-stone-200 bg-stone-50 px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-900">
              <AlertCircle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3
                id="stock-modal-title"
                className="text-base font-extrabold text-stone-950"
              >
                Edición Rápida por Falta de Stock — Pedido #{pedido.numero_pedido}
              </h3>
              <p className="text-xs text-stone-600">
                Cliente: <strong className="text-stone-900">{pedido.cliente_nombre}</strong> ·{" "}
                {pedido.cliente_whatsapp} · Total original:{" "}
                <strong className="font-mono text-stone-900 tabular-nums">
                  {formatARS(pedido.total)}
                </strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal de ajuste de stock"
            className="shrink-0 cursor-pointer rounded-lg p-1.5 text-stone-600 transition-colors hover:bg-stone-200 hover:text-stone-950"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Lista de ítems */}
        <div className="flex-1 space-y-2.5 overflow-y-auto px-5 py-4 sm:px-6">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-900"
            >
              {errorMsg}
            </div>
          )}

          {pedido.items.map((item) => {
            const qty = quantities[item.id] ?? item.cantidad_final;
            const unitMeta = UNIDADES_OPERATIVAS[resolveItemUnidadCodigo(item)];
            const isSinStock = qty === 0;
            const isAjustado = qty > 0 && qty < item.cantidad_pedida;
            const itemName = cleanItemSnapshotName(item.nombre_snapshot);

            return (
              <div
                key={item.id}
                className={`rounded-xl border p-3 transition-colors ${
                  isSinStock
                    ? "border-red-300 bg-red-50/70"
                    : isAjustado
                      ? "border-amber-400 bg-amber-50/60"
                      : "border-stone-200 bg-white"
                }`}
              >
                <div className="grid grid-cols-1 items-center gap-3 md:grid-cols-12">
                  <div className="md:col-span-5">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${unitMeta.badgeClass}`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 rounded-full ${unitMeta.dotClass}`}
                        />
                        {unitMeta.nombre}
                      </span>
                      {isSinStock && (
                        <span className="whitespace-nowrap rounded bg-red-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          SIN STOCK
                        </span>
                      )}
                      {isAjustado && (
                        <span className="whitespace-nowrap rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-extrabold text-stone-950">
                          AJUSTADO
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-sm font-bold ${
                        isSinStock ? "text-red-900 line-through" : "text-stone-950"
                      }`}
                    >
                      {itemName}
                    </p>
                    <p className="text-xs text-stone-600 tabular-nums">
                      Pedido original: <strong>{item.cantidad_pedida} u.</strong> ×{" "}
                      <span className="font-mono">{formatARS(item.precio_unitario)}</span> ={" "}
                      <strong className="font-mono text-stone-900">
                        {formatARS(qty * item.precio_unitario)}
                      </strong>
                    </p>
                  </div>

                  {/* Controles +/- y Quitar */}
                  <div className="flex flex-wrap items-center gap-1.5 md:col-span-4">
                    <button
                      type="button"
                      aria-label={`Restar 1 a ${itemName}`}
                      onClick={() =>
                        setQuantities((prev) => ({
                          ...prev,
                          [item.id]: Math.max(0, qty - 1),
                        }))
                      }
                      className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-stone-300 bg-white text-stone-800 transition-colors hover:bg-stone-100"
                      title="Restar 1"
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    <input
                      type="number"
                      aria-label={`Cantidad final de ${itemName}`}
                      min={0}
                      max={item.cantidad_pedida}
                      value={qty}
                      onChange={(e) =>
                        setQuantities((prev) => ({
                          ...prev,
                          [item.id]: Math.max(
                            0,
                            Math.min(item.cantidad_pedida, Number(e.target.value) || 0)
                          ),
                        }))
                      }
                      className="h-8 w-14 rounded-lg border border-stone-300 bg-white px-2 text-center font-mono text-sm font-bold text-stone-950 tabular-nums"
                    />

                    <button
                      type="button"
                      aria-label={`Sumar 1 a ${itemName}`}
                      onClick={() =>
                        setQuantities((prev) => ({
                          ...prev,
                          [item.id]: Math.min(item.cantidad_pedida, qty + 1),
                        }))
                      }
                      className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-stone-300 bg-white text-stone-800 transition-colors hover:bg-stone-100"
                      title="Sumar 1"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    {qty > 0 ? (
                      <button
                        type="button"
                        onClick={() => setQuantities((prev) => ({ ...prev, [item.id]: 0 }))}
                        className="inline-flex h-8 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-bold text-red-900 transition-colors hover:bg-red-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Quitar
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setQuantities((prev) => ({
                            ...prev,
                            [item.id]: item.cantidad_pedida,
                          }))
                        }
                        className="inline-flex h-8 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border border-stone-300 bg-stone-200 px-2.5 text-xs font-bold text-stone-900 transition-colors hover:bg-stone-300"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        Restaurar
                      </button>
                    )}
                  </div>

                  {/* Motivo del ajuste */}
                  <div className="space-y-1.5 md:col-span-3">
                    <input
                      type="text"
                      aria-label={`Motivo del ajuste para ${itemName}`}
                      value={motivos[item.id] || ""}
                      onChange={(e) =>
                        setMotivos((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder="Motivo del ajuste"
                      className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900 placeholder:text-stone-500"
                    />
                    <div className="flex flex-wrap gap-1">
                      {MOTIVO_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() =>
                            setMotivos((prev) => ({ ...prev, [item.id]: preset }))
                          }
                          className="cursor-pointer rounded border border-stone-200 bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-700 transition-colors hover:bg-stone-200"
                        >
                          {preset.split(" ").slice(0, 2).join(" ")}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Vista previa rápida de WhatsApp */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              aria-expanded={showPreview}
              className="cursor-pointer text-xs font-bold text-emerald-800 underline underline-offset-2 transition-colors hover:text-emerald-950"
            >
              {showPreview
                ? "Ocultar vista previa de mensaje WhatsApp"
                : "Ver vista previa del aviso actualizado para WhatsApp"}
            </button>
            {showPreview && (
              <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl border border-emerald-300 bg-emerald-50/80 p-3 font-sans text-xs text-stone-900">
                {liveWhatsAppText}
              </pre>
            )}
          </div>
        </div>

        {/* Resumen financiero recalculado + Acciones */}
        <div className="border-t border-stone-200 bg-stone-50 px-5 py-4 sm:px-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
              <div>
                <span className="text-stone-600">Subtotal productos: </span>
                <strong className="font-mono text-sm text-stone-950">
                  {formatARS(nuevoSubtotal)}
                </strong>
              </div>
              <div>
                <span className="text-stone-600">Envío: </span>
                <strong className="font-mono text-sm text-stone-950">
                  {formatARS(pedido.costo_envio)}
                </strong>
              </div>
              {pedido.descuento > 0 && (
                <div>
                  <span className="text-stone-600">Desc.: </span>
                  <strong className="font-mono text-sm text-stone-950">
                    -{formatARS(pedido.descuento)}
                  </strong>
                </div>
              )}
              {pedido.metodo_pago === "efectivo" && pedido.paga_con != null && (
                <div>
                  <span className="text-stone-600">Nuevo vuelto: </span>
                  <strong className="font-mono text-sm text-emerald-800">
                    {formatARS(nuevoVuelto)}
                  </strong>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3">
              {diferenciaTotal !== 0 && (
                <span className="whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-0.5 font-mono text-xs font-extrabold text-amber-950 tabular-nums">
                  {diferenciaTotal < 0
                    ? `-${formatARS(Math.abs(diferenciaTotal))}`
                    : `+${formatARS(diferenciaTotal)}`}
                </span>
              )}
              <div className="text-right">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-600">
                  Nuevo Total
                </span>
                <span className="font-mono text-lg font-extrabold text-stone-950 tabular-nums">
                  {formatARS(nuevoTotal)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <a
              href={buildWhatsAppLink(pedido.cliente_whatsapp, liveWhatsAppText)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-700/40 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900 transition-colors hover:bg-emerald-100"
            >
              <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              Solo abrir aviso WhatsApp
            </a>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-stone-800 transition-colors hover:bg-stone-100"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSubmit(false)}
                className="cursor-pointer rounded-xl bg-[#141210] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? "Guardando..." : "Aplicar Ajuste"}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSubmit(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {saving ? "Guardando..." : "Aplicar y Avisar por WhatsApp"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
