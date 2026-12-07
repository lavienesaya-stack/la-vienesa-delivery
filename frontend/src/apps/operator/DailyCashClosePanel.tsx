import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calculator,
  Calendar,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { api, formatARS, isAuthError } from "../../lib/api";
import type { CierreCaja, Pedido } from "../../types/domain";
import {
  ESTADO_PEDIDO_META,
  getArgentinaDateYYYYMMDD,
  groupItemsByBusinessUnit,
} from "./orderUtils";

interface Props {
  localId: string;
  pedidos: Pedido[];
  operatorEmail?: string | null;
  onUpdateComprobante: (
    pedidoId: string,
    comprobanteVerificado: boolean,
    comprobanteNota?: string
  ) => Promise<void>;
}

type ListaVista = "entregados" | "transferencias";

function isOrderOnDate(pedido: Pedido, targetDate: string, todayDate: string): boolean {
  if (pedido.creado_en) {
    return pedido.creado_en.slice(0, 10) === targetDate;
  }
  return targetDate === todayDate;
}

function generateLocalCsv(resumen: CierreCaja, orders: Pedido[]): string {
  const header = [
    "Fecha",
    "Numero Pedido",
    "Estado",
    "Cliente",
    "WhatsApp",
    "Zona",
    "Metodo Pago",
    "Comprobante Verificado",
    "Nota Comprobante",
    "Subtotal Productos",
    "Costo Envio",
    "Total",
  ];

  const rows = orders.map((p) => [
    resumen.fecha_operativa,
    String(p.numero_pedido),
    p.estado,
    `"${(p.cliente_nombre || "").replace(/"/g, '""')}"`,
    p.cliente_whatsapp,
    p.es_dentro_perimetro ? "Dentro Perimetro" : "Fuera Perimetro",
    p.metodo_pago,
    p.metodo_pago === "transferencia"
      ? p.comprobante_verificado
        ? "VERIFICADO"
        : "PENDIENTE"
      : "N/A",
    `"${(p.comprobante_nota || "").replace(/"/g, '""')}"`,
    String(p.subtotal),
    String(p.costo_envio),
    String(p.total),
  ]);

  return [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
}

export function DailyCashClosePanel({
  localId,
  pedidos,
  operatorEmail,
  onUpdateComprobante,
}: Props) {
  const today = useMemo(() => getArgentinaDateYYYYMMDD(), []);
  const [fechaOperativa, setFechaOperativa] = useState(today);
  const [resumen, setResumen] = useState<CierreCaja | null>(null);
  const [efectivoReal, setEfectivoReal] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [listaVista, setListaVista] = useState<ListaVista>("entregados");
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadResumen = useCallback(async () => {
    if (!localId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await api.resumenCaja(localId, fechaOperativa);
      setResumen(data);
      setEfectivoReal(String(data.total_efectivo_real ?? data.total_efectivo_esperado));
      if (data.observaciones) setObservaciones(data.observaciones);
    } catch (err) {
      setErrorMsg(
        isAuthError(err)
          ? `Acceso denegado (${err.status}): ${err.message}`
          : err instanceof Error
            ? err.message
            : "No se pudo cargar el resumen de caja"
      );
    } finally {
      setLoading(false);
    }
  }, [localId, fechaOperativa]);

  useEffect(() => {
    loadResumen();
  }, [loadResumen]);

  const pedidosDelDia = useMemo(() => {
    const confirmedCashStates = new Set([
      "confirmado",
      "en_preparacion",
      "en_ruta",
      "entregado",
    ]);
    return pedidos.filter(
      (p) =>
        confirmedCashStates.has(p.estado) &&
        isOrderOnDate(p, fechaOperativa, today)
    );
  }, [pedidos, fechaOperativa, today]);

  const entregadosDelDia = useMemo(
    () => pedidosDelDia.filter((p) => p.estado === "entregado"),
    [pedidosDelDia]
  );

  const transferenciasDelDia = useMemo(
    () => pedidosDelDia.filter((p) => p.metodo_pago === "transferencia"),
    [pedidosDelDia]
  );

  const statsCalculados = useMemo(() => {
    const entregados = entregadosDelDia;
    const transfVerificadasList = transferenciasDelDia.filter((p) =>
      Boolean(p.comprobante_verificado)
    );
    const transfPendientesList = transferenciasDelDia.filter(
      (p) => !p.comprobante_verificado
    );

    const facturacionProductosFallback = pedidosDelDia.reduce(
      (acc, p) => acc + p.subtotal,
      0
    );
    const enviosFallback = pedidosDelDia.reduce((acc, p) => acc + p.costo_envio, 0);

    return {
      cantidadEntregados:
        resumen?.cantidad_entregados ?? entregados.length,
      facturacionProductos:
        resumen?.total_facturacion_productos ??
        (resumen
          ? Math.max(0, resumen.total_ventas_brutas - resumen.total_envios)
          : facturacionProductosFallback),
      totalEnvios: resumen?.total_envios ?? enviosFallback,
      transferenciasVerificadasMonto:
        resumen?.transferencias_verificadas ??
        transfVerificadasList.reduce((acc, p) => acc + p.total, 0),
      transferenciasPendientesMonto:
        resumen?.transferencias_pendientes ??
        transfPendientesList.reduce((acc, p) => acc + p.total, 0),
      transferenciasVerificadasCount:
        resumen?.cantidad_transferencias_verificadas ?? transfVerificadasList.length,
      transferenciasPendientesCount:
        resumen?.cantidad_transferencias_pendientes ?? transfPendientesList.length,
    };
  }, [resumen, pedidosDelDia, entregadosDelDia, transferenciasDelDia]);

  const handleCloseCash = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const closed = await api.cerrarCaja({
        local_id: localId,
        fecha_operativa: fechaOperativa,
        operador_cierre: operatorEmail || "operador_pc",
        total_efectivo_real: Number(efectivoReal) || 0,
        observaciones,
      });
      setResumen(closed);
    } catch (err) {
      setErrorMsg(
        isAuthError(err)
          ? `Acceso denegado (${err.status}): ${err.message}`
          : err instanceof Error
            ? err.message
            : "No se pudo confirmar el cierre de turno"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    setErrorMsg(null);
    const filename = `lavienesaya_caja_${fechaOperativa}.csv`;

    try {
      const blob = await api.descargarCajaCsv(localId, fechaOperativa);
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      if (isAuthError(err)) {
        setErrorMsg(
          `No autorizado para exportar CSV (${err.status}): ${err.message}`
        );
        return;
      }
      if (resumen) {
        const csvContent = `\uFEFF${generateLocalCsv(resumen, pedidosDelDia)}`;
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = objectUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(objectUrl);
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : "No se pudo exportar el CSV de caja"
        );
      }
    } finally {
      setExporting(false);
    }
  };

  const handleToggleTransferencia = async (pedido: Pedido) => {
    setBusyOrderId(pedido.id);
    try {
      await onUpdateComprobante(
        pedido.id,
        !pedido.comprobante_verificado,
        pedido.comprobante_nota
      );
      await loadResumen();
    } finally {
      setBusyOrderId(null);
    }
  };

  if (!resumen && loading) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
        Cargando control de caja y entregados...
      </div>
    );
  }

  if (!resumen) return null;

  const diferenciaEnVivo =
    (Number(efectivoReal) || 0) - resumen.total_efectivo_esperado;

  return (
    <div className="space-y-5">
      {/* Cabecera con selector de fecha, estado de caja y exportación CSV */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Calculator className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-stone-900">
                Control de Caja y Pedidos Entregados por Día
              </h2>
              <p className="text-xs text-stone-500">
                Facturación de productos, ingresos por envío, conciliación de
                transferencias y cierre de turno
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-bold text-stone-700">
              <Calendar className="h-4 w-4 text-stone-500" />
              <span>Fecha:</span>
              <input
                type="date"
                value={fechaOperativa}
                onChange={(e) => setFechaOperativa(e.target.value)}
                className="bg-transparent font-mono text-xs font-extrabold text-stone-900 focus:outline-none"
              />
            </label>

            <button
              type="button"
              onClick={loadResumen}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold text-stone-700 hover:bg-stone-100"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Actualizar
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-600 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {exporting ? "Exportando..." : "Exportar CSV"}
            </button>

            <span
              className={`rounded-full px-3 py-1.5 text-xs font-extrabold uppercase ${
                resumen.estado === "cerrada"
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-amber-100 text-amber-900"
              }`}
            >
              Turno {resumen.estado}
            </span>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Tarjetas métricas del día */}
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-6">
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5">
            <p className="text-[11px] font-bold uppercase text-stone-500">
              Pedidos Entregados
            </p>
            <p className="mt-1 font-mono text-2xl font-black text-emerald-700">
              {statsCalculados.cantidadEntregados}
            </p>
            <p className="text-[11px] text-stone-500">
              de {resumen.cantidad_pedidos} válidos
            </p>
          </div>

          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5">
            <p className="text-[11px] font-bold uppercase text-stone-500">
              Facturación Productos
            </p>
            <p className="mt-1 font-mono text-xl font-black text-stone-900">
              {formatARS(statsCalculados.facturacionProductos)}
            </p>
            <p className="text-[11px] text-stone-500">
              Bruto total: {formatARS(resumen.total_ventas_brutas)}
            </p>
          </div>

          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3.5">
            <p className="text-[11px] font-bold uppercase text-stone-500">
              Ingresos por Envío
            </p>
            <p className="mt-1 font-mono text-xl font-black text-stone-900">
              {formatARS(statsCalculados.totalEnvios)}
            </p>
            <p className="text-[11px] text-stone-500">Tarifa + recargos zona</p>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
            <p className="text-[11px] font-bold uppercase text-emerald-800">
              Efectivo Esperado
            </p>
            <p className="mt-1 font-mono text-xl font-black text-emerald-800">
              {formatARS(resumen.total_efectivo_esperado)}
            </p>
            <p className="text-[11px] text-emerald-700">A rendir en caja/moto</p>
          </div>

          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5">
            <p className="text-[11px] font-bold uppercase text-sky-900">
              Transf. Verificadas
            </p>
            <p className="mt-1 font-mono text-xl font-black text-sky-900">
              {formatARS(statsCalculados.transferenciasVerificadasMonto)}
            </p>
            <p className="text-[11px] font-semibold text-sky-700">
              {statsCalculados.transferenciasVerificadasCount} comprobantes OK
            </p>
          </div>

          <div
            className={`rounded-xl border p-3.5 ${
              statsCalculados.transferenciasPendientesCount > 0 ||
              statsCalculados.transferenciasPendientesMonto > 0
                ? "border-red-300 bg-red-50"
                : "border-stone-200 bg-stone-50"
            }`}
          >
            <p className="text-[11px] font-bold uppercase text-red-800">
              Transf. Pendientes
            </p>
            <p className="mt-1 font-mono text-xl font-black text-red-700">
              {formatARS(statsCalculados.transferenciasPendientesMonto)}
            </p>
            <p className="text-[11px] font-semibold text-red-700">
              {statsCalculados.transferenciasPendientesCount} por verificar
            </p>
          </div>
        </div>

        {/* Formulario de cierre de turno */}
        <div className="mt-5 grid grid-cols-1 items-end gap-4 rounded-xl border border-stone-200 bg-stone-50 p-4 md:grid-cols-12">
          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-bold text-stone-700">
              Efectivo Real Contado ($)
            </label>
            <input
              type="number"
              value={efectivoReal}
              onChange={(e) => setEfectivoReal(e.target.value)}
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-mono text-sm font-bold text-stone-900"
            />
          </div>

          <div className="md:col-span-5">
            <label className="mb-1 block text-xs font-bold text-stone-700">
              Observaciones de cierre de turno
            </label>
            <input
              type="text"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder="Rendición moto, diferencias de cambio, comprobantes pendientes..."
              className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
            />
          </div>

          <div className="flex items-center justify-between gap-3 md:col-span-4">
            <div className="text-xs">
              <span className="block text-stone-500">Diferencia caja:</span>
              <strong
                className={`font-mono text-base font-extrabold ${
                  diferenciaEnVivo === 0 ? "text-emerald-700" : "text-red-600"
                }`}
              >
                {formatARS(diferenciaEnVivo)}
              </strong>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={handleCloseCash}
              className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-stone-800 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4 text-amber-400" />
              {saving ? "Cerrando turno..." : "Confirmar Cierre de Turno"}
            </button>
          </div>
        </div>
      </section>

      {/* Listado de Entregados y Control de Transferencias del día */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex rounded-xl bg-stone-100 p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setListaVista("entregados")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition ${
                listaVista === "entregados"
                  ? "bg-stone-900 text-white shadow-xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              <Truck className="h-3.5 w-3.5" />
              Entregados del Día ({entregadosDelDia.length})
            </button>
            <button
              type="button"
              onClick={() => setListaVista("transferencias")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition ${
                listaVista === "transferencias"
                  ? "bg-stone-900 text-white shadow-xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Transferencias del Día ({transferenciasDelDia.length})
            </button>
          </div>

          <span className="text-xs text-stone-500">
            Total digital/MP/débito: <strong className="font-mono">{formatARS(resumen.total_digital)}</strong>
          </span>
        </div>

        <div className="overflow-x-auto rounded-xl border border-stone-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-stone-100 text-[11px] uppercase text-stone-600">
              <tr>
                <th className="px-3.5 py-2.5"># Pedido</th>
                <th className="px-3.5 py-2.5">Cliente / Dirección</th>
                <th className="px-3.5 py-2.5">Unidades</th>
                <th className="px-3.5 py-2.5">Estado</th>
                <th className="px-3.5 py-2.5 text-right">Productos</th>
                <th className="px-3.5 py-2.5 text-right">Envío</th>
                <th className="px-3.5 py-2.5 text-right">Total</th>
                <th className="px-3.5 py-2.5">Medio / Comprobante</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200">
              {(listaVista === "entregados"
                ? entregadosDelDia
                : transferenciasDelDia
              ).length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-stone-500">
                    {listaVista === "entregados"
                      ? `No hay pedidos marcados como entregados para ${fechaOperativa}.`
                      : `No hay pedidos por transferencia para ${fechaOperativa}.`}
                  </td>
                </tr>
              ) : (
                (listaVista === "entregados"
                  ? entregadosDelDia
                  : transferenciasDelDia
                ).map((p) => {
                  const estadoMeta =
                    ESTADO_PEDIDO_META[p.estado] || ESTADO_PEDIDO_META.pendiente;
                  const unitNames = groupItemsByBusinessUnit(p.items).map(
                    (g) => g.unidad.nombre
                  );
                  const isTransf = p.metodo_pago === "transferencia";
                  const verificado = Boolean(p.comprobante_verificado);

                  return (
                    <tr key={p.id} className="hover:bg-stone-50">
                      <td className="px-3.5 py-2.5 font-mono font-extrabold text-stone-900">
                        #{p.numero_pedido}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <p className="font-bold text-stone-900">{p.cliente_nombre}</p>
                        <p className="text-[11px] text-stone-500">
                          {p.direccion_entrega}
                        </p>
                      </td>
                      <td className="px-3.5 py-2.5 text-[11px] font-semibold text-stone-700">
                        {unitNames.join(" + ")}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span
                          className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold ${estadoMeta.pillClass}`}
                        >
                          {estadoMeta.label}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-stone-800">
                        {formatARS(p.subtotal)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono text-stone-600">
                        {formatARS(p.costo_envio)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-extrabold text-stone-900">
                        {formatARS(p.total)}
                      </td>
                      <td className="px-3.5 py-2.5">
                        {isTransf ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyOrderId === p.id}
                              onClick={() => handleToggleTransferencia(p)}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                                verificado
                                  ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                                  : "border-red-300 bg-red-50 text-red-800 hover:bg-red-100"
                              }`}
                            >
                              {verificado ? (
                                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <ShieldAlert className="h-3.5 w-3.5 text-red-600" />
                              )}
                              {verificado ? "Verificado" : "Pendiente"}
                            </button>
                            {p.comprobante_nota && (
                              <span className="max-w-36 truncate text-[10px] text-stone-500">
                                {p.comprobante_nota}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="rounded bg-stone-100 px-2 py-0.5 font-bold uppercase text-stone-700">
                            {p.metodo_pago}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
