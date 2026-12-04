import { useMemo, useState } from "react";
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl">
        {/* Cabecera */}
        <div className="flex items-center justify-between border-b border-stone-200 bg-stone-50 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <AlertCircle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-stone-900">
                Edición Rápida por Falta de Stock — Pedido #{pedido.numero_pedido}
              </h3>
              <p className="text-xs text-stone-500">
                Cliente: <strong className="text-stone-700">{pedido.cliente_nombre}</strong> •{" "}
                {pedido.cliente_whatsapp} • Total original:{" "}
                <strong className="font-mono">{formatARS(pedido.total)}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-200 hover:text-stone-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Lista de ítems */}
        <div className="flex-1 space-y-2.5 overflow-y-auto px-6 py-4">
          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              {errorMsg}
            </div>
          )}

          {pedido.items.map((item) => {
            const qty = quantities[item.id] ?? item.cantidad_final;
            const unitMeta = UNIDADES_OPERATIVAS[resolveItemUnidadCodigo(item)];
            const isSinStock = qty === 0;
            const isAjustado = qty > 0 && qty < item.cantidad_pedida;

            return (
              <div
                key={item.id}
                className={`rounded-xl border p-3 transition ${
                  isSinStock
                    ? "border-red-200 bg-red-50/60"
                    : isAjustado
                      ? "border-amber-300 bg-amber-50/50"
                      : "border-stone-200 bg-white"
                }`}
              >
                <div className="grid grid-cols-12 items-center gap-3">
                  <div className="col-span-5">
                    <div className="mb-1 flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${unitMeta.badgeClass}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${unitMeta.dotClass}`} />
                        {unitMeta.nombre}
                      </span>
                      {isSinStock && (
                        <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          SIN STOCK
                        </span>
                      )}
                      {isAjustado && (
                        <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-stone-950">
                          AJUSTADO
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-sm font-bold ${
                        isSinStock ? "text-red-800 line-through" : "text-stone-900"
                      }`}
                    >
                      {cleanItemSnapshotName(item.nombre_snapshot)}
                    </p>
                    <p className="text-xs text-stone-500">
                      Pedido original: <strong>{item.cantidad_pedida} u.</strong> ×{" "}
                      <span className="font-mono">{formatARS(item.precio_unitario)}</span> ={" "}
                      <strong className="font-mono text-stone-800">
                        {formatARS(qty * item.precio_unitario)}
                      </strong>
                    </p>
                  </div>

                  {/* Controles +/- y Quitar */}
                  <div className="col-span-4 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setQuantities((prev) => ({
                          ...prev,
                          [item.id]: Math.max(0, qty - 1),
                        }))
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
                      title="Restar 1"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>

                    <input
                      type="number"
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
                      className="h-8 w-14 rounded-lg border border-stone-300 bg-white px-2 text-center font-mono text-sm font-bold text-stone-900"
                    />

                    <button
                      type="button"
                      onClick={() =>
                        setQuantities((prev) => ({
                          ...prev,
                          [item.id]: Math.min(item.cantidad_pedida, qty + 1),
                        }))
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
                      title="Sumar 1"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>

                    {qty > 0 ? (
                      <button
                        type="button"
                        onClick={() => setQuantities((prev) => ({ ...prev, [item.id]: 0 }))}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-red-100 px-2.5 text-xs font-bold text-red-700 hover:bg-red-200"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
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
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-stone-200 px-2.5 text-xs font-bold text-stone-800 hover:bg-stone-300"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Restaurar
                      </button>
                    )}
                  </div>

                  {/* Motivo del ajuste */}
                  <div className="col-span-3 space-y-1">
                    <input
                      type="text"
                      value={motivos[item.id] || ""}
                      onChange={(e) =>
                        setMotivos((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder="Motivo del ajuste"
                      className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <div className="flex flex-wrap gap-1">
                      {MOTIVO_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() =>
                            setMotivos((prev) => ({ ...prev, [item.id]: preset }))
                          }
                          className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-600 hover:bg-stone-200"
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
              className="text-xs font-semibold text-emerald-700 underline hover:text-emerald-900"
            >
              {showPreview
                ? "Ocultar vista previa de mensaje WhatsApp"
                : "Ver vista previa del aviso actualizado para WhatsApp"}
            </button>
            {showPreview && (
              <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 font-sans text-xs text-stone-800">
                {liveWhatsAppText}
              </pre>
            )}
          </div>
        </div>

        {/* Resumen financiero recalculado + Acciones */}
        <div className="border-t border-stone-200 bg-stone-50 px-6 py-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div>
                <span className="text-stone-500">Subtotal productos: </span>
                <strong className="font-mono text-sm text-stone-900">
                  {formatARS(nuevoSubtotal)}
                </strong>
              </div>
              <div>
                <span className="text-stone-500">Envío: </span>
                <strong className="font-mono text-sm text-stone-900">
                  {formatARS(pedido.costo_envio)}
                </strong>
              </div>
              {pedido.descuento > 0 && (
                <div>
                  <span className="text-stone-500">Desc.: </span>
                  <strong className="font-mono text-sm text-stone-900">
                    -{formatARS(pedido.descuento)}
                  </strong>
                </div>
              )}
              {pedido.metodo_pago === "efectivo" && pedido.paga_con != null && (
                <div>
                  <span className="text-stone-500">Nuevo vuelto: </span>
                  <strong className="font-mono text-sm text-emerald-700">
                    {formatARS(nuevoVuelto)}
                  </strong>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3">
              {diferenciaTotal !== 0 && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-mono text-xs font-bold text-amber-900">
                  {diferenciaTotal < 0
                    ? `-${formatARS(Math.abs(diferenciaTotal))}`
                    : `+${formatARS(diferenciaTotal)}`}
                </span>
              )}
              <div className="text-right">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-500">
                  Nuevo Total
                </span>
                <span className="font-mono text-lg font-extrabold text-stone-900">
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
            >
              <MessageCircle className="h-4 w-4" />
              Solo abrir aviso WhatsApp
            </a>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-stone-700 hover:bg-stone-100"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSubmit(false)}
                className="rounded-xl bg-stone-900 px-4 py-2 text-xs font-bold text-white hover:bg-stone-800 disabled:opacity-50"
              >
                {saving ? "Guardando..." : "Aplicar Ajuste"}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSubmit(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
              >
                <MessageCircle className="h-4 w-4" />
                {saving ? "Guardando..." : "Aplicar y Avisar por WhatsApp"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
