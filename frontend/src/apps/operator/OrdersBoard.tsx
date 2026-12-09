import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { EstadoPedido, Pedido } from "../../types/domain";
import { formatARS } from "../../lib/api";
import { StockAdjustmentModal } from "./StockAdjustmentModal";
import {
  buildDelayWhatsAppMessage,
  buildWhatsAppLink,
  cleanItemSnapshotName,
  DEMORAS_DISPONIBLES,
  ESTADO_PEDIDO_META,
  groupItemsByBusinessUnit,
} from "./orderUtils";

interface Props {
  pedidos: Pedido[];
  loading?: boolean;
  onRefresh: () => void;
  onAdjustStock: (
    pedidoId: string,
    ajustes: Array<{ item_id: string; cantidad_final: number; motivo_ajuste: string }>
  ) => Promise<Pedido | void>;
  onUpdateStatus: (
    pedidoId: string,
    estado: EstadoPedido,
    demoraEstimadaMin?: number
  ) => Promise<void>;
  onUpdateComprobante: (
    pedidoId: string,
    comprobanteVerificado: boolean,
    comprobanteNota?: string
  ) => Promise<void>;
}

type EstadoFiltro =
  | "todos"
  | "pendiente"
  | "confirmado"
  | "en_preparacion"
  | "ajuste_stock"
  | "en_ruta"
  | "entregado";

const FILTROS_ESTADO: Array<{ id: EstadoFiltro; label: string }> = [
  { id: "todos", label: "Todos" },
  { id: "pendiente", label: "Pendiente" },
  { id: "confirmado", label: "Confirmado" },
  { id: "en_preparacion", label: "En Preparación" },
  { id: "ajuste_stock", label: "Ajuste Stock" },
  { id: "en_ruta", label: "En Ruta" },
  { id: "entregado", label: "Entregado" },
];

const NEXT_STATUS_ACTION: Partial<
  Record<EstadoPedido, { next: EstadoPedido; label: string }>
> = {
  pendiente: { next: "confirmado", label: "Confirmar" },
  confirmado: { next: "en_preparacion", label: "A Preparación" },
  en_preparacion: { next: "en_ruta", label: "Sacar a Ruta" },
  ajuste_stock: { next: "confirmado", label: "Reconfirmar" },
  en_ruta: { next: "entregado", label: "Marcar Entregado" },
};

export function OrdersBoard({
  pedidos,
  loading = false,
  onRefresh,
  onAdjustStock,
  onUpdateStatus,
  onUpdateComprobante,
}: Props) {
  const [estadoFiltro, setEstadoFiltro] = useState<EstadoFiltro>("todos");
  const [searchText, setSearchText] = useState("");
  const [editingOrder, setEditingOrder] = useState<Pedido | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const countsByStatus = useMemo(() => {
    const counts: Record<EstadoFiltro, number> = {
      todos: pedidos.length,
      pendiente: 0,
      confirmado: 0,
      en_preparacion: 0,
      ajuste_stock: 0,
      en_ruta: 0,
      entregado: 0,
    };
    for (const p of pedidos) {
      if (p.estado in counts) {
        counts[p.estado as EstadoFiltro] += 1;
      }
    }
    return counts;
  }, [pedidos]);

  const filteredPedidos = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return pedidos.filter((p) => {
      if (estadoFiltro !== "todos" && p.estado !== estadoFiltro) return false;
      if (!q) return true;
      return (
        String(p.numero_pedido).includes(q) ||
        p.cliente_nombre.toLowerCase().includes(q) ||
        p.direccion_entrega.toLowerCase().includes(q) ||
        p.cliente_whatsapp.toLowerCase().includes(q)
      );
    });
  }, [pedidos, estadoFiltro, searchText]);

  const handleStatusChange = async (
    pedido: Pedido,
    nuevoEstado: EstadoPedido,
    demoraMin?: number
  ) => {
    setBusyId(pedido.id);
    setActionError(null);
    try {
      await onUpdateStatus(
        pedido.id,
        nuevoEstado,
        demoraMin ?? pedido.demora_estimada_min ?? 35
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "No se pudo actualizar el estado del pedido"
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleComprobante = async (pedido: Pedido, verified: boolean, nota?: string) => {
    setBusyId(pedido.id);
    setActionError(null);
    try {
      await onUpdateComprobante(
        pedido.id,
        verified,
        nota ?? noteDrafts[pedido.id] ?? pedido.comprobante_nota ?? ""
      );
      setEditingNoteId(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "No se pudo actualizar el comprobante"
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-3.5">
      {/* Barra superior de filtros por estado + buscador */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200/90 bg-white p-3.5 shadow-sm">
        <div
          role="group"
          aria-label="Filtrar pedidos por estado"
          className="flex flex-wrap items-center gap-1.5"
        >
          {FILTROS_ESTADO.map((f) => {
            const active = estadoFiltro === f.id;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={active}
                onClick={() => setEstadoFiltro(f.id)}
                className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                  active
                    ? "border-stone-950 bg-[#141210] text-white shadow-sm"
                    : "border-stone-200 bg-stone-50 text-stone-800 hover:border-stone-300 hover:bg-stone-100"
                }`}
              >
                <span>{f.label}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                    active
                      ? "bg-amber-400 text-stone-950"
                      : "bg-stone-200 text-stone-800"
                  }`}
                >
                  {countsByStatus[f.id]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="relative min-w-[200px] flex-1 sm:w-64 sm:flex-none">
            <label htmlFor="orders-search" className="sr-only">
              Buscar pedido por número, cliente, calle o teléfono
            </label>
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-500"
              aria-hidden="true"
            />
            <input
              id="orders-search"
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Buscar #pedido, cliente o calle..."
              className="w-full rounded-xl border border-stone-300 bg-stone-50 py-1.5 pl-8 pr-3 text-xs font-medium text-stone-900 placeholder:text-stone-500 transition-colors focus:border-amber-700 focus:bg-white"
            />
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-800 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Actualizar
          </button>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-900"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Lista densa de pedidos para PC Windows */}
      {filteredPedidos.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white py-12 text-center text-sm font-medium text-stone-600">
          No hay pedidos que coincidan con el filtro seleccionado.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredPedidos.map((pedido) => {
            const groupedUnits = groupItemsByBusinessUnit(pedido.items);
            const estadoMeta =
              ESTADO_PEDIDO_META[pedido.estado] || ESTADO_PEDIDO_META.pendiente;
            const demoraActual = pedido.demora_estimada_min ?? 35;
            const isTransferencia = pedido.metodo_pago === "transferencia";
            const compVerificado = Boolean(pedido.comprobante_verificado);
            const pendingReceiptAlert =
              isTransferencia && !compVerificado && pedido.estado !== "cancelado";
            const quickNext = NEXT_STATUS_ACTION[pedido.estado];
            const isBusy = busyId === pedido.id;

            const waDelayUrl = buildWhatsAppLink(
              pedido.cliente_whatsapp,
              buildDelayWhatsAppMessage(pedido, demoraActual)
            );
            const waSummaryUrl = buildWhatsAppLink(
              pedido.cliente_whatsapp,
              pedido.resumen_whatsapp ||
                buildDelayWhatsAppMessage(pedido, demoraActual)
            );

            return (
              <article
                key={pedido.id}
                className={`rounded-2xl border border-l-4 bg-white p-4 shadow-sm transition-colors ${
                  pendingReceiptAlert
                    ? "border-red-200 border-l-red-600 ring-1 ring-red-200/70"
                    : `border-stone-200/90 ${estadoMeta.cardAccentClass}`
                }`}
              >
                {/* Fila superior: Identificación, cliente, comprobante, estado y total */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-200/80 pb-3">
                  <div className="flex min-w-0 flex-wrap items-start gap-3">
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="rounded-xl bg-[#141210] px-2.5 py-1 font-mono text-sm font-extrabold text-amber-300 tabular-nums">
                        #{pedido.numero_pedido}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-bold ${estadoMeta.pillClass}`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 rounded-full ${estadoMeta.dotClass}`}
                        />
                        {estadoMeta.label}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-extrabold text-stone-950">
                          {pedido.cliente_nombre}
                        </h3>
                        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-stone-200 bg-stone-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-stone-800">
                          <Phone className="h-3 w-3 text-stone-600" aria-hidden="true" />
                          {pedido.cliente_whatsapp}
                        </span>
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-stone-700">
                        <MapPin
                          className="h-3.5 w-3.5 shrink-0 text-stone-500"
                          aria-hidden="true"
                        />
                        <span className="font-bold text-stone-900">
                          {pedido.direccion_entrega}
                        </span>
                        {pedido.referencias && (
                          <span className="text-stone-600">· Ref: {pedido.referencias}</span>
                        )}
                        <span
                          className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            pedido.es_dentro_perimetro
                              ? "bg-emerald-100 text-emerald-900"
                              : "bg-amber-100 text-amber-950"
                          }`}
                        >
                          {pedido.es_dentro_perimetro
                            ? "Dentro Perímetro"
                            : "Fuera Perímetro"}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Derecha: Medio de pago + Comprobante + Total */}
                  <div className="flex flex-wrap items-center gap-2.5">
                    {isTransferencia ? (
                      <div className="flex flex-col items-end gap-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleToggleComprobante(pedido, !compVerificado)
                            }
                            title="Confirmar recepción del comprobante (pasa automáticamente a confirmado y habilita Caja y Comanda Moto)"
                            className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                              compVerificado
                                ? "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                                : "border-red-700 bg-red-700 text-white shadow-sm hover:bg-red-800"
                            }`}
                          >
                            {compVerificado ? (
                              <ShieldCheck
                                className="h-4 w-4 shrink-0 text-emerald-700"
                                aria-hidden="true"
                              />
                            ) : (
                              <ShieldAlert
                                className="h-4 w-4 shrink-0 text-white"
                                aria-hidden="true"
                              />
                            )}
                            {compVerificado
                              ? "Comprobante OK"
                              : "Confirmar Comprobante"}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(
                                editingNoteId === pedido.id ? null : pedido.id
                              );
                              setNoteDrafts((prev) => ({
                                ...prev,
                                [pedido.id]:
                                  prev[pedido.id] ?? pedido.comprobante_nota ?? "",
                              }));
                            }}
                            className="cursor-pointer rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-bold text-stone-700 transition-colors hover:bg-stone-100"
                          >
                            Nota
                          </button>
                        </div>
                        {pedido.comprobante_nota && editingNoteId !== pedido.id && (
                          <span className="text-[11px] font-medium text-stone-600">
                            Ref. comp: {pedido.comprobante_nota}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-right text-xs">
                        <span className="font-extrabold uppercase text-stone-900">
                          {pedido.metodo_pago}
                        </span>
                        {pedido.metodo_pago === "efectivo" && pedido.paga_con != null && (
                          <p className="font-mono text-[11px] font-semibold text-stone-700 tabular-nums">
                            Paga {formatARS(pedido.paga_con)} · Vuelto{" "}
                            {formatARS(pedido.vuelto)}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="rounded-xl bg-[#141210] px-3.5 py-1.5 text-right text-white">
                      <span className="block text-[10px] font-semibold uppercase tracking-wider text-stone-300 tabular-nums">
                        Total (Envío {formatARS(pedido.costo_envio)})
                      </span>
                      <span className="font-mono text-base font-extrabold text-amber-300 tabular-nums">
                        {formatARS(pedido.total)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Editor inline de nota de comprobante */}
                {editingNoteId === pedido.id && isTransferencia && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-stone-300 bg-stone-50 p-2.5">
                    <label
                      htmlFor={`nota-comp-${pedido.id}`}
                      className="sr-only"
                    >
                      Nota del comprobante para pedido #{pedido.numero_pedido}
                    </label>
                    <input
                      id={`nota-comp-${pedido.id}`}
                      type="text"
                      value={noteDrafts[pedido.id] ?? ""}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({
                          ...prev,
                          [pedido.id]: e.target.value,
                        }))
                      }
                      placeholder="Ej: Transferencia MP #4821 de Sofía, acreditada"
                      className="min-w-[200px] flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900 placeholder:text-stone-500"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleToggleComprobante(
                          pedido,
                          true,
                          noteDrafts[pedido.id] ?? ""
                        )
                      }
                      className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Guardar y Verificar
                    </button>
                  </div>
                )}

                {/* Ítems agrupados por unidad de negocio para coordinar por teléfono */}
                <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-3">
                  {groupedUnits.map(({ unidad, items }) => {
                    const unitSubtotal = items.reduce(
                      (acc, it) =>
                        acc + (it.estado_item === "sin_stock" ? 0 : it.subtotal_item),
                      0
                    );
                    return (
                      <div
                        key={unidad.codigo}
                        className={`rounded-xl border border-stone-200 border-l-4 bg-stone-50/75 p-2.5 ${unidad.borderClass}`}
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-stone-200 pb-1">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-extrabold text-stone-950">
                              {unidad.nombre}
                            </p>
                            <p className="truncate text-[11px] text-stone-600">
                              {unidad.direccion}
                            </p>
                          </div>
                          <span className="shrink-0 font-mono text-xs font-extrabold text-stone-900 tabular-nums">
                            {formatARS(unitSubtotal)}
                          </span>
                        </div>

                        <ul className="space-y-1 text-xs">
                          {items.map((it) => (
                            <li
                              key={it.id}
                              className="flex items-start justify-between gap-2"
                            >
                              {it.estado_item === "sin_stock" ? (
                                <span className="font-medium text-red-700 line-through">
                                  {it.cantidad_pedida}x{" "}
                                  {cleanItemSnapshotName(it.nombre_snapshot)}
                                </span>
                              ) : (
                                <span className="text-stone-900">
                                  <strong className="font-mono font-extrabold tabular-nums">
                                    {it.cantidad_final}x
                                  </strong>{" "}
                                  {cleanItemSnapshotName(it.nombre_snapshot)}
                                  {it.estado_item === "ajustado" && (
                                    <span className="ml-1 inline-block whitespace-nowrap rounded bg-amber-200 px-1 text-[10px] font-bold text-amber-950">
                                      (antes {it.cantidad_pedida})
                                    </span>
                                  )}
                                </span>
                              )}
                              <span className="shrink-0 font-mono text-[11px] font-semibold text-stone-700 tabular-nums">
                                {formatARS(it.subtotal_item)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>

                {pedido.observaciones && (
                  <p className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                    <strong>Observaciones cliente:</strong> {pedido.observaciones}
                  </p>
                )}

                {/* Barra de acciones operativas: Demora + WA Demora + Estado + Editar Stock */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-stone-200/80 pt-3">
                  {/* Selector rápido de demora estimada + WhatsApp directo demora */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-stone-700">
                      <Clock className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                      Demora:
                    </span>
                    <div
                      role="group"
                      aria-label={`Demora estimada para pedido #${pedido.numero_pedido}`}
                      className="inline-flex rounded-xl border border-stone-300 bg-stone-50 p-0.5"
                    >
                      {DEMORAS_DISPONIBLES.map((min) => {
                        const selected = demoraActual === min;
                        return (
                          <button
                            key={min}
                            type="button"
                            disabled={isBusy}
                            aria-pressed={selected}
                            onClick={() =>
                              handleStatusChange(pedido, pedido.estado, min)
                            }
                            className={`cursor-pointer rounded-lg px-2.5 py-1 font-mono text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                              selected
                                ? "bg-amber-400 text-stone-950 shadow-xs"
                                : "text-stone-700 hover:bg-stone-200/80"
                            }`}
                          >
                            {min}m
                          </button>
                        );
                      })}
                    </div>

                    <a
                      href={waDelayUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-emerald-800"
                    >
                      <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Avisar Demora ({demoraActual}m)
                    </a>
                  </div>

                  {/* Controles de estado + Editar Stock + Resumen WA */}
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={pedido.estado}
                      disabled={isBusy}
                      onChange={(e) =>
                        handleStatusChange(pedido, e.target.value as EstadoPedido)
                      }
                      aria-label={`Cambiar estado de pedido #${pedido.numero_pedido}`}
                      className="cursor-pointer rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-bold text-stone-900 transition-colors hover:border-stone-400 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <option value="pendiente">Pendiente</option>
                      <option value="confirmado">Confirmado</option>
                      <option value="en_preparacion">En Preparación</option>
                      <option value="ajuste_stock">Ajuste Stock</option>
                      <option value="en_ruta">En Ruta</option>
                      <option value="entregado">Entregado</option>
                      <option value="cancelado">Cancelado</option>
                    </select>

                    {quickNext && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleStatusChange(pedido, quickNext.next)}
                        className="cursor-pointer whitespace-nowrap rounded-xl bg-[#141210] px-3 py-1.5 text-xs font-extrabold text-white transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {quickNext.label}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setEditingOrder(pedido)}
                      className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-950 transition-colors hover:bg-amber-100"
                    >
                      <Edit3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Editar Stock
                    </button>

                    <a
                      href={waSummaryUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl border border-emerald-700/40 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-900 transition-colors hover:bg-emerald-100"
                      title="Enviar resumen completo por WhatsApp"
                    >
                      <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Resumen WA
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editingOrder && (
        <StockAdjustmentModal
          pedido={editingOrder}
          onClose={() => setEditingOrder(null)}
          onSave={onAdjustStock}
        />
      )}
    </div>
  );
}
