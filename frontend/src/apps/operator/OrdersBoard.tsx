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
    <div className="space-y-4">
      {/* Barra superior de filtros por estado + buscador */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTROS_ESTADO.map((f) => {
            const active = estadoFiltro === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setEstadoFiltro(f.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                  active
                    ? "border-stone-900 bg-stone-900 text-white shadow-sm"
                    : "border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
                }`}
              >
                <span>{f.label}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] ${
                    active ? "bg-amber-500 text-stone-950" : "bg-stone-200 text-stone-700"
                  }`}
                >
                  {countsByStatus[f.id]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Buscar #pedido, cliente o calle..."
              className="w-60 rounded-xl border border-stone-300 bg-stone-50 py-1.5 pl-8 pr-3 text-xs focus:border-amber-500 focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Actualizar
          </button>
        </div>
      </div>

      {actionError && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-800">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Lista densa de pedidos para PC Windows */}
      {filteredPedidos.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white py-12 text-center text-sm text-stone-500">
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
                className={`rounded-2xl border bg-white p-4 shadow-sm transition ${
                  isTransferencia && !compVerificado && pedido.estado !== "cancelado"
                    ? "border-amber-300 ring-1 ring-amber-200/70"
                    : "border-stone-200"
                }`}
              >
                {/* Fila superior: Identificación, cliente, comprobante, estado y total */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 pb-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2">
                      <span className="rounded-xl bg-stone-900 px-2.5 py-1 font-mono text-sm font-extrabold text-amber-400">
                        #{pedido.numero_pedido}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-bold ${estadoMeta.pillClass}`}
                      >
                        {estadoMeta.label}
                      </span>
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-extrabold text-stone-900">
                          {pedido.cliente_nombre}
                        </h3>
                        <span className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-stone-700">
                          <Phone className="h-3 w-3 text-stone-500" />
                          {pedido.cliente_whatsapp}
                        </span>
                      </div>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-stone-600">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                        <span className="font-semibold text-stone-800">
                          {pedido.direccion_entrega}
                        </span>
                        {pedido.referencias && (
                          <span className="text-stone-500">• Ref: {pedido.referencias}</span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            pedido.es_dentro_perimetro
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-900"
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
                  <div className="flex flex-wrap items-center gap-3">
                    {isTransferencia ? (
                      <div className="flex flex-col items-end gap-1">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleToggleComprobante(pedido, !compVerificado)
                            }
                            title="Confirmar recepción del comprobante (habilita Control de Caja y Comanda Moto)"
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                              compVerificado
                                ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                                : "border-red-300 bg-red-50 text-red-800 hover:bg-red-100"
                            }`}
                          >
                            {compVerificado ? (
                              <ShieldCheck className="h-4 w-4 text-emerald-600" />
                            ) : (
                              <ShieldAlert className="h-4 w-4 text-red-600" />
                            )}
                            {compVerificado
                              ? "Comprobante Confirmado"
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
                            className="rounded-lg border border-stone-200 px-2 py-1.5 text-[11px] font-semibold text-stone-600 hover:bg-stone-100"
                          >
                            Nota
                          </button>
                        </div>
                        {pedido.comprobante_nota && editingNoteId !== pedido.id && (
                          <span className="text-[11px] text-stone-500">
                            Ref. comp: {pedido.comprobante_nota}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-right text-xs">
                        <span className="font-bold uppercase text-stone-800">
                          {pedido.metodo_pago}
                        </span>
                        {pedido.metodo_pago === "efectivo" && pedido.paga_con != null && (
                          <p className="font-mono text-[11px] text-stone-500">
                            Paga {formatARS(pedido.paga_con)} • Vuelto{" "}
                            {formatARS(pedido.vuelto)}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="rounded-xl bg-stone-900 px-3.5 py-1.5 text-right text-white">
                      <span className="block text-[10px] uppercase tracking-wider text-stone-400">
                        Total (Envío {formatARS(pedido.costo_envio)})
                      </span>
                      <span className="font-mono text-base font-extrabold text-amber-300">
                        {formatARS(pedido.total)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Editor inline de nota de comprobante */}
                {editingNoteId === pedido.id && isTransferencia && (
                  <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 p-2">
                    <input
                      type="text"
                      value={noteDrafts[pedido.id] ?? ""}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({
                          ...prev,
                          [pedido.id]: e.target.value,
                        }))
                      }
                      placeholder="Ej: Transferencia MP #4821 de Sofía, acreditada"
                      className="flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs"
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
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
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
                        className={`rounded-xl border border-stone-200 border-l-4 bg-stone-50/60 p-2.5 ${unidad.borderClass}`}
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-stone-200/80 pb-1">
                          <div>
                            <p className="text-xs font-extrabold text-stone-900">
                              {unidad.nombre}
                            </p>
                            <p className="text-[10px] text-stone-500">
                              {unidad.direccion}
                            </p>
                          </div>
                          <span className="font-mono text-xs font-bold text-stone-700">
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
                                <span className="text-red-600 line-through">
                                  {it.cantidad_pedida}x{" "}
                                  {cleanItemSnapshotName(it.nombre_snapshot)}
                                </span>
                              ) : (
                                <span className="text-stone-800">
                                  <strong className="font-mono">{it.cantidad_final}x</strong>{" "}
                                  {cleanItemSnapshotName(it.nombre_snapshot)}
                                  {it.estado_item === "ajustado" && (
                                    <span className="ml-1 rounded bg-amber-200 px-1 text-[10px] font-bold text-amber-950">
                                      (antes {it.cantidad_pedida})
                                    </span>
                                  )}
                                </span>
                              )}
                              <span className="shrink-0 font-mono text-[11px] text-stone-500">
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
                  <p className="mt-2.5 rounded-lg bg-amber-50/70 px-3 py-1.5 text-xs text-amber-950">
                    <strong>Observaciones cliente:</strong> {pedido.observaciones}
                  </p>
                )}

                {/* Barra de acciones operativas: Demora + WA Demora + Estado + Editar Stock */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3">
                  {/* Selector rápido de demora estimada + WhatsApp directo demora */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-stone-600">
                      <Clock className="h-3.5 w-3.5 text-amber-600" />
                      Demora:
                    </span>
                    <div className="inline-flex rounded-xl border border-stone-200 bg-stone-50 p-0.5">
                      {DEMORAS_DISPONIBLES.map((min) => {
                        const selected = demoraActual === min;
                        return (
                          <button
                            key={min}
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleStatusChange(pedido, pedido.estado, min)
                            }
                            className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold transition ${
                              selected
                                ? "bg-amber-500 text-stone-950 shadow-xs"
                                : "text-stone-600 hover:bg-stone-200/70"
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
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Avisar Demora ({demoraActual}m) por WA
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
                      className="rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-bold text-stone-800 focus:border-amber-500 focus:outline-none"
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
                        className="rounded-xl bg-stone-900 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-stone-800 disabled:opacity-50"
                      >
                        {quickNext.label}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setEditingOrder(pedido)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-950 transition hover:bg-amber-100"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Editar Stock
                    </button>

                    <a
                      href={waSummaryUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                      title="Enviar resumen completo por WhatsApp"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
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
