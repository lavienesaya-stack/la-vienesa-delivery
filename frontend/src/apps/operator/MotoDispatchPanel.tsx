import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bike,
  Check,
  Copy,
  MapPin,
  Phone,
  Printer,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { api, formatARS } from "../../lib/api";
import type {
  ComandaRuta,
  PasoRetiroComanda,
  Pedido,
  UnidadNegocioCodigo,
} from "../../types/domain";
import {
  cleanItemSnapshotName,
  resolveItemUnidadCodigo,
  UNIDAD_ORDEN,
  UNIDADES_OPERATIVAS,
} from "./orderUtils";

interface Props {
  localId: string;
  pedidos: Pedido[];
  onRouteCreated: () => void;
}

interface CircuitoPasoView {
  orden: number;
  tipo: "retiro" | "entrega";
  titulo: string;
  subtitulo: string;
  items: Array<{
    numeroPedido?: number;
    cantidad: number;
    nombre: string;
    clienteNombre?: string;
  }>;
}

function buildStepsFromOrders(selectedOrders: Pedido[]): CircuitoPasoView[] {
  const byUnit: Record<
    UnidadNegocioCodigo,
    Array<{ numeroPedido: number; cantidad: number; nombre: string; clienteNombre: string }>
  > = {
    SHOP_SHELL: [],
    PANADERIA_PASTELERIA: [],
    RESTOBAR: [],
  };

  for (const order of selectedOrders) {
    for (const item of order.items) {
      if (item.estado_item === "sin_stock" || item.cantidad_final <= 0) continue;
      const unitCode = resolveItemUnidadCodigo(item);
      byUnit[unitCode].push({
        numeroPedido: order.numero_pedido,
        cantidad: item.cantidad_final,
        nombre: cleanItemSnapshotName(item.nombre_snapshot),
        clienteNombre: order.cliente_nombre,
      });
    }
  }

  const retiroSteps: CircuitoPasoView[] = UNIDAD_ORDEN.map((code, idx) => {
    const meta = UNIDADES_OPERATIVAS[code];
    return {
      orden: idx + 1,
      tipo: "retiro",
      titulo: `${idx + 1}° ${meta.nombre}`,
      subtitulo: meta.direccion,
      items: byUnit[code],
    };
  });

  retiroSteps.push({
    orden: 4,
    tipo: "entrega",
    titulo: "4° Entrega en domicilio",
    subtitulo: `${selectedOrders.length} ${
      selectedOrders.length === 1 ? "parada" : "paradas"
    } en Saladillo`,
    items: [],
  });

  return retiroSteps;
}

function buildStepsFromComanda(
  pasosBackend: PasoRetiroComanda[] | undefined,
  fallbackOrders: Pedido[]
): CircuitoPasoView[] {
  if (!pasosBackend || pasosBackend.length === 0) {
    return buildStepsFromOrders(fallbackOrders);
  }

  return pasosBackend.map((paso) => ({
    orden: paso.orden,
    tipo: paso.tipo || (paso.orden >= 4 ? "entrega" : "retiro"),
    titulo: `${paso.orden}° ${paso.unidad_nombre}`,
    subtitulo: paso.direccion || paso.detalle || "",
    items: (paso.items || []).map((it) => ({
      numeroPedido: it.numero_pedido,
      cantidad: it.cantidad_final,
      nombre: cleanItemSnapshotName(it.nombre_snapshot),
      clienteNombre: it.cliente_nombre,
    })),
  }));
}

function buildComandaWhatsAppCopy(
  comanda: ComandaRuta,
  pasos: CircuitoPasoView[],
  ordersById: Map<string, Pedido>
): string {
  if (comanda.resumen_whatsapp_moto && comanda.resumen_whatsapp_moto.includes("Shop Shell")) {
    return comanda.resumen_whatsapp_moto;
  }

  const lines: string[] = [
    `*COMANDA MOTO ${comanda.codigo_ruta}*`,
    `Repartidor: ${comanda.repartidor_nombre}${
      comanda.moto_patente ? ` (${comanda.moto_patente})` : ""
    }`,
    `Circuito: 1° Shop Shell -> 2° Panadería -> 3° Restobar -> 4° Entregas`,
    ``,
    `*RETIROS POR LOCAL:*`,
  ];

  for (const paso of pasos.filter((p) => p.tipo === "retiro")) {
    lines.push(`*${paso.titulo}* (${paso.subtitulo})`);
    if (paso.items.length === 0) {
      lines.push(`   - Sin retiros`);
    } else {
      for (const it of paso.items) {
        lines.push(
          `   - ${it.cantidad}x ${it.nombre}${
            it.numeroPedido ? ` [Ped #${it.numeroPedido}]` : ""
          }`
        );
      }
    }
  }

  lines.push(``);
  lines.push(`*4° ENTREGAS EN DOMICILIO:*`);
  for (const parada of comanda.paradas) {
    const order = ordersById.get(parada.pedido_id);
    const zona = parada.zona_nombre || order?.zona_nombre || "Saladillo";
    const cobro =
      parada.a_cobrar_efectivo > 0
        ? `COBRAR EFECTIVO ${formatARS(parada.a_cobrar_efectivo)}`
        : `PAGADO (${parada.metodo_pago.toUpperCase()})`;
    lines.push(
      `Parada ${parada.orden_entrega} | Ped #${parada.numero_pedido} - ${parada.cliente_nombre}`
    );
    lines.push(`   Tel: ${parada.cliente_whatsapp}`);
    lines.push(
      `   Dir: ${parada.direccion_entrega}${
        parada.referencias ? ` (Ref: ${parada.referencias})` : ""
      }`
    );
    lines.push(`   Zona: ${zona} | ${cobro}`);
  }

  lines.push(``);
  lines.push(`*TOTAL EFECTIVO A RENDIR: ${formatARS(comanda.total_a_rendir_efectivo)}*`);
  return lines.join("\n");
}

export function MotoDispatchPanel({ localId, pedidos, onRouteCreated }: Props) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [repartidor, setRepartidor] = useState("Moto 1 - Saladillo");
  const [patente, setPatente] = useState("");
  const [comanda, setComanda] = useState<ComandaRuta | null>(null);
  const [comandaOrdersSnapshot, setComandaOrdersSnapshot] = useState<Pedido[]>([]);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pedidosById = useMemo(
    () => new Map(pedidos.map((p) => [p.id, p])),
    [pedidos]
  );

  const disponibles = useMemo(
    () =>
      pedidos.filter(
        (p) => p.estado === "confirmado" || p.estado === "en_preparacion"
      ),
    [pedidos]
  );

  const pendientesSinConfirmar = useMemo(
    () =>
      pedidos.filter(
        (p) => p.estado === "pendiente" || p.estado === "ajuste_stock"
      ).length,
    [pedidos]
  );

  const selectedOrders = useMemo(
    () =>
      selectedIds
        .map((id) => pedidosById.get(id))
        .filter((p): p is Pedido => Boolean(p)),
    [selectedIds, pedidosById]
  );

  const togglePedido = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const moveSelected = (index: number, direction: -1 | 1) => {
    setSelectedIds((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const handleCreateRoute = async () => {
    if (selectedIds.length === 0) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const snapshot = [...selectedOrders];
      const res = await api.crearComandaMoto({
        local_origen_id: localId,
        repartidor_nombre: repartidor.trim() || "Moto 1 - Saladillo",
        moto_patente: patente.trim(),
        pedido_ids: selectedIds,
      });
      setComanda(res);
      setComandaOrdersSnapshot(snapshot);
      setSelectedIds([]);
      onRouteCreated();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "No se pudo generar la comanda de moto"
      );
    } finally {
      setLoading(false);
    }
  };

  // Vista activa en hoja de ruta: la comanda generada o una vista previa en vivo de los pedidos tildados
  const activeOrdersForSheet = comanda ? comandaOrdersSnapshot : selectedOrders;
  const activeSteps = useMemo(() => {
    if (comanda) {
      return buildStepsFromComanda(comanda.pasos_retiro, comandaOrdersSnapshot);
    }
    return buildStepsFromOrders(selectedOrders);
  }, [comanda, comandaOrdersSnapshot, selectedOrders]);

  const activeParadas = useMemo(() => {
    if (comanda) {
      return comanda.paradas.map((parada) => {
        const refOrder =
          pedidosById.get(parada.pedido_id) ||
          comandaOrdersSnapshot.find((o) => o.id === parada.pedido_id);
        return {
          ...parada,
          zona_nombre:
            parada.zona_nombre ||
            refOrder?.zona_nombre ||
            (refOrder?.es_dentro_perimetro === false
              ? "Fuera del Perímetro Urbano"
              : "Dentro del Perímetro Urbano"),
          comprobante_verificado:
            parada.comprobante_verificado ?? refOrder?.comprobante_verificado,
          paga_con: refOrder?.paga_con,
          vuelto: refOrder?.vuelto,
        };
      });
    }

    return selectedOrders.map((order, idx) => ({
      pedido_id: order.id,
      numero_pedido: order.numero_pedido,
      orden_entrega: idx + 1,
      cliente_nombre: order.cliente_nombre,
      cliente_whatsapp: order.cliente_whatsapp,
      direccion_entrega: order.direccion_entrega,
      referencias: order.referencias,
      zona_nombre: order.zona_nombre,
      es_dentro_perimetro: order.es_dentro_perimetro,
      metodo_pago: order.metodo_pago,
      total: order.total,
      a_cobrar_efectivo: order.metodo_pago === "efectivo" ? order.total : 0,
      comprobante_verificado: order.comprobante_verificado,
      paga_con: order.paga_con,
      vuelto: order.vuelto,
      estado_entrega: "pendiente" as const,
    }));
  }, [comanda, comandaOrdersSnapshot, pedidosById, selectedOrders]);

  const totalEfectivoRendir = comanda
    ? comanda.total_a_rendir_efectivo
    : activeParadas.reduce((acc, p) => acc + p.a_cobrar_efectivo, 0);

  const handleCopyWhatsApp = async () => {
    if (!comanda) return;
    const text = buildComandaWhatsAppCopy(comanda, activeSteps, pedidosById);
    await navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const hasSheetContent = Boolean(comanda) || selectedOrders.length > 0;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 print:block">
      {/* Panel izquierdo: Armador (oculto al imprimir) */}
      <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm lg:col-span-5 print:hidden">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-900">
              <Bike className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-base font-extrabold text-stone-950">
              Armar Comanda para la Moto
            </h2>
          </div>
          <span className="whitespace-nowrap rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 font-mono text-xs font-bold text-stone-800 tabular-nums">
            {disponibles.length} disponibles
          </span>
        </div>

        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="moto-repartidor"
              className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-stone-700"
            >
              Repartidor
            </label>
            <input
              id="moto-repartidor"
              type="text"
              value={repartidor}
              onChange={(e) => setRepartidor(e.target.value)}
              placeholder="Nombre repartidor"
              className="w-full rounded-xl border border-stone-300 bg-stone-50/70 px-3 py-2 text-sm font-medium text-stone-950 placeholder:text-stone-500 transition-colors focus:border-amber-700 focus:bg-white"
            />
          </div>
          <div>
            <label
              htmlFor="moto-patente"
              className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-stone-700"
            >
              Patente / Moto
            </label>
            <input
              id="moto-patente"
              type="text"
              value={patente}
              onChange={(e) => setPatente(e.target.value)}
              placeholder="Ej: A123BCD"
              className="w-full rounded-xl border border-stone-300 bg-stone-50/70 px-3 py-2 text-sm font-medium text-stone-950 placeholder:text-stone-500 transition-colors focus:border-amber-700 focus:bg-white"
            />
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mb-3 flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-900"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {pendientesSinConfirmar > 0 && (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-800" aria-hidden="true" />
            <span>
              {pendientesSinConfirmar}{" "}
              {pendientesSinConfirmar === 1
                ? "pedido pendiente de confirmar comprobante"
                : "pedidos pendientes de confirmar comprobante"}{" "}
              en Bandeja de Pedidos. Solo los pedidos confirmados habilitan la comanda.
            </span>
          </div>
        )}

        <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
          {disponibles.length === 0 ? (
            <p className="rounded-xl border border-dashed border-stone-300 py-8 text-center text-xs font-medium text-stone-600">
              No hay pedidos confirmados listos para asignar a la moto.
            </p>
          ) : (
            disponibles.map((p) => {
              const checked = selectedIds.includes(p.id);
              const orderIndex = selectedIds.indexOf(p.id);
              const isTransfPend =
                p.metodo_pago === "transferencia" && !p.comprobante_verificado;

              return (
                <div
                  key={p.id}
                  className={`rounded-xl border p-3 transition-colors ${
                    checked
                      ? "border-amber-500 bg-amber-50/60 ring-1 ring-amber-400/50"
                      : "border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex flex-1 cursor-pointer items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePedido(p.id)}
                        className="mt-1 h-4 w-4 cursor-pointer accent-amber-600"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-extrabold text-stone-950 tabular-nums">
                            #{p.numero_pedido}
                          </span>
                          <span className="text-xs font-bold text-stone-900">
                            {p.cliente_nombre}
                          </span>
                          {checked && (
                            <span className="whitespace-nowrap rounded bg-[#141210] px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                              Parada {orderIndex + 1}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-stone-700">
                          {p.direccion_entrega} ·{" "}
                          <span className="font-semibold">{p.zona_nombre}</span>
                        </p>
                        {isTransfPend && (
                          <span className="mt-1 inline-flex items-center gap-1 whitespace-nowrap rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-900">
                            <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                            Comprobante pendiente
                          </span>
                        )}
                      </div>
                    </label>

                    <div className="shrink-0 text-right text-xs">
                      <p className="font-mono font-extrabold text-stone-950 tabular-nums">
                        {formatARS(p.total)}
                      </p>
                      <p className="text-[10px] font-bold uppercase text-stone-600">
                        {p.metodo_pago}
                      </p>
                      {checked && selectedIds.length > 1 && (
                        <div className="mt-1 flex justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => moveSelected(orderIndex, -1)}
                            disabled={orderIndex === 0}
                            aria-label={`Subir prioridad de pedido #${p.numero_pedido}`}
                            className="cursor-pointer rounded border border-stone-300 bg-white p-1 text-stone-700 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-30"
                            title="Subir prioridad de parada"
                          >
                            <ArrowUp className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveSelected(orderIndex, 1)}
                            disabled={orderIndex === selectedIds.length - 1}
                            aria-label={`Bajar prioridad de pedido #${p.numero_pedido}`}
                            className="cursor-pointer rounded border border-stone-300 bg-white p-1 text-stone-700 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-30"
                            title="Bajar prioridad de parada"
                          >
                            <ArrowDown className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <button
          type="button"
          disabled={loading || selectedIds.length === 0}
          onClick={handleCreateRoute}
          className="mt-4 w-full cursor-pointer rounded-xl bg-[#141210] py-2.5 text-sm font-extrabold text-amber-300 shadow-sm transition-colors hover:bg-stone-900 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {loading
            ? "Generando comanda de ruta..."
            : `Generar Comanda Oficial (${selectedIds.length} ${
                selectedIds.length === 1 ? "parada" : "paradas"
              })`}
        </button>
      </section>

      {/* Panel derecho: Hoja de Ruta / Comanda Imprimible */}
      <section className="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-sm sm:p-6 lg:col-span-7 print:col-span-full print:border-0 print:p-0 print:shadow-none">
        {/* Toolbar de acciones (oculta en impresión) */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 pb-3 print:hidden">
          <div>
            <h3 className="text-base font-extrabold text-stone-950">
              {comanda
                ? `Comanda Generada: ${comanda.codigo_ruta}`
                : "Vista Previa de Comanda de Moto"}
            </h3>
            <p className="text-xs text-stone-600">
              Circuito operativo: 1° Shop Shell → 2° Panadería → 3° Restobar → 4° Domicilio
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {comanda && (
              <button
                type="button"
                onClick={handleCopyWhatsApp}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-900 transition-colors hover:bg-stone-100"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copied ? "Copiado para WA" : "Copiar WhatsApp Moto"}
              </button>
            )}
            <button
              type="button"
              disabled={!hasSheetContent}
              onClick={() => window.print()}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl bg-amber-400 px-3.5 py-1.5 text-xs font-extrabold text-stone-950 shadow-xs transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Imprimir Comanda
            </button>
          </div>
        </div>

        {!hasSheetContent ? (
          <div className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 py-16 text-center text-sm font-medium text-stone-600 print:hidden">
            Seleccioná uno o más pedidos a la izquierda para previsualizar el circuito de
            retiro e imprimir la comanda de moto.
          </div>
        ) : (
          <div className="space-y-5 text-stone-900">
            {/* Encabezado de impresión */}
            <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border-2 border-stone-900 bg-stone-50 p-4 print:bg-white">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-widest text-stone-500">
                  LA VIENESAYA DELIVERY — SALADILLO
                </p>
                <h4 className="text-xl font-black tracking-tight text-stone-950">
                  COMANDA DE RUTA{" "}
                  {comanda ? comanda.codigo_ruta : "(BORRADOR / VISTA PREVIA)"}
                </h4>
                <p className="mt-1 text-xs font-semibold text-stone-700">
                  Repartidor:{" "}
                  <strong>{comanda ? comanda.repartidor_nombre : repartidor}</strong>
                  {(comanda?.moto_patente || patente) && (
                    <span>
                      {" "}
                      • Moto:{" "}
                      <strong className="font-mono">
                        {comanda ? comanda.moto_patente : patente}
                      </strong>
                    </span>
                  )}
                </p>
              </div>

              <div className="rounded-xl border border-stone-900 bg-white px-4 py-2 text-right">
                <span className="block text-[10px] font-bold uppercase text-stone-500">
                  Total Efectivo a Rendir
                </span>
                <span className="font-mono text-xl font-black text-stone-950">
                  {formatARS(totalEfectivoRendir)}
                </span>
                <span className="block text-[11px] font-semibold text-stone-600">
                  {activeParadas.length}{" "}
                  {activeParadas.length === 1 ? "entrega" : "entregas"}
                </span>
              </div>
            </div>

            {/* Circuito ordenado 1° -> 2° -> 3° -> 4° */}
            <div>
              <h5 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-stone-600">
                Secuencia Operativa de Retiro en Locales
              </h5>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3 print:grid-cols-3">
                {activeSteps
                  .filter((step) => step.tipo === "retiro")
                  .map((step) => {
                    const hasItems = step.items.length > 0;
                    return (
                      <div
                        key={step.orden}
                        className={`rounded-xl border p-3 ${
                          hasItems
                            ? "border-stone-900 bg-white"
                            : "border-dashed border-stone-300 bg-stone-50/70 opacity-75"
                        }`}
                      >
                        <div className="mb-1.5 border-b border-stone-200 pb-1">
                          <p className="text-xs font-black text-stone-950">{step.titulo}</p>
                          <p className="text-[11px] font-medium text-stone-600">
                            {step.subtitulo}
                          </p>
                        </div>

                        {hasItems ? (
                          <ul className="space-y-1 text-xs">
                            {step.items.map((it, idx) => (
                              <li key={idx} className="flex items-start justify-between gap-1.5">
                                <span className="font-semibold text-stone-900">
                                  <span className="mr-1 inline-block h-3 w-3 rounded-xs border border-stone-500 align-middle" />
                                  {it.cantidad}x {it.nombre}
                                </span>
                                {it.numeroPedido && (
                                  <span className="shrink-0 font-mono text-[10px] font-bold text-stone-600">
                                    #{it.numeroPedido}
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-[11px] italic text-stone-500">
                            Sin retiros en esta salida
                          </p>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Paso 4°: Entregas en Domicilio con datos completos del cliente */}
            <div>
              <h5 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-stone-600">
                4° Entregas en Domicilio (Datos Completos)
              </h5>
              <div className="space-y-2.5">
                {activeParadas.map((parada) => {
                  const isEfectivo = parada.a_cobrar_efectivo > 0;
                  return (
                    <div
                      key={parada.pedido_id}
                      className="rounded-xl border border-stone-300 bg-white p-3.5 print:break-inside-avoid"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-stone-900 px-2 py-0.5 font-mono text-xs font-extrabold text-white print:border print:border-stone-900 print:bg-white print:text-black">
                              PARADA {parada.orden_entrega}
                            </span>
                            <span className="font-mono text-xs font-extrabold text-stone-900">
                              Pedido #{parada.numero_pedido}
                            </span>
                            <span className="text-sm font-black text-stone-950">
                              {parada.cliente_nombre}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-800">
                            <span className="inline-flex items-center gap-1 font-semibold">
                              <Phone className="h-3.5 w-3.5 text-stone-500" />
                              {parada.cliente_whatsapp}
                            </span>
                            <span className="inline-flex items-center gap-1 font-bold">
                              <MapPin className="h-3.5 w-3.5 text-stone-500" />
                              {parada.direccion_entrega}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="rounded border border-stone-300 bg-stone-50 px-2 py-0.5 text-[11px] font-bold text-stone-800">
                              Zona: {parada.zona_nombre}
                            </span>
                            {parada.referencias && (
                              <span className="text-stone-700">
                                <strong>Ref:</strong> {parada.referencias}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="text-right">
                          {isEfectivo ? (
                            <div className="rounded-lg border-2 border-stone-900 bg-amber-50 px-3 py-1.5 print:bg-white">
                              <span className="block text-[10px] font-extrabold uppercase text-stone-600">
                                COBRAR EN EFECTIVO
                              </span>
                              <span className="font-mono text-base font-black text-stone-950">
                                {formatARS(parada.a_cobrar_efectivo)}
                              </span>
                              {parada.paga_con != null && (
                                <span className="block font-mono text-[10px] text-stone-700">
                                  Paga {formatARS(parada.paga_con)} • Llevar vuelto{" "}
                                  {formatARS(parada.vuelto || 0)}
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="rounded-lg border border-stone-300 bg-stone-50 px-3 py-1.5">
                              <span className="block text-[10px] font-bold uppercase text-stone-500">
                                {parada.metodo_pago} ({formatARS(parada.total)})
                              </span>
                              <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-800">
                                {parada.comprobante_verificado ? (
                                  <>
                                    <ShieldCheck className="h-3.5 w-3.5" />
                                    NO COBRAR (VERIFICADO)
                                  </>
                                ) : (
                                  "VERIFICAR COMPROBANTE"
                                )}
                              </span>
                            </div>
                          )}

                          <p className="mt-1.5 hidden font-mono text-[11px] font-bold print:block">
                            [ ] Entregado
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {activeOrdersForSheet.length === 0 && comanda && (
              <pre className="whitespace-pre-wrap rounded-xl bg-stone-100 p-3 text-xs text-stone-800">
                {comanda.resumen_whatsapp_moto}
              </pre>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
