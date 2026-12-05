import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bike,
  Calculator,
  CheckCircle2,
  ClipboardList,
  Monitor,
  PackageCheck,
  Settings,
  ShieldAlert,
} from "lucide-react";
import { api, formatARS } from "../../lib/api";
import type { EstadoPedido, Local, Pedido } from "../../types/domain";
import { OrdersBoard } from "./OrdersBoard";
import { MotoDispatchPanel } from "./MotoDispatchPanel";
import { DailyCashClosePanel } from "./DailyCashClosePanel";
import { AdminConfigCatalogPanel } from "./AdminConfigCatalogPanel";

type Tab = "pedidos" | "moto" | "caja" | "config";

const DEFAULT_ORIGIN_LOCAL_ID = "11111111-1111-1111-1111-111111111111";

export function OperatorDashboard() {
  const [locales, setLocales] = useState<Local[]>([]);
  const [selectedLocalId, setSelectedLocalId] = useState<string>("ALL");
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [loadingPedidos, setLoadingPedidos] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [tab, setTab] = useState<Tab>("pedidos");

  useEffect(() => {
    api
      .listarLocales()
      .then((data) => {
        setLocales(data);
      })
      .catch(() => {
        setLocales([]);
      });
  }, []);

  const fetchPedidos = useCallback(async () => {
    setLoadingPedidos(true);
    try {
      const data = await api.listarPedidos(selectedLocalId);
      setPedidos(data);
    } finally {
      setLoadingPedidos(false);
    }
  }, [selectedLocalId]);

  useEffect(() => {
    fetchPedidos();
  }, [fetchPedidos]);

  // Polling ágil para Centro de Operaciones en PC Windows
  useEffect(() => {
    if (!autoRefresh) return;
    const intervalId = window.setInterval(() => {
      fetchPedidos();
    }, 20_000);
    return () => window.clearInterval(intervalId);
  }, [autoRefresh, fetchPedidos]);

  // Atajos de teclado Alt+1 / Alt+2 / Alt+3 / Alt+4 para cambiar rápido entre módulos
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      if (e.key === "1") {
        e.preventDefault();
        setTab("pedidos");
      } else if (e.key === "2") {
        e.preventDefault();
        setTab("moto");
      } else if (e.key === "3") {
        e.preventDefault();
        setTab("caja");
      } else if (e.key === "4") {
        e.preventDefault();
        setTab("config");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const metricasTurno = useMemo(() => {
    const activos = pedidos.filter(
      (p) => p.estado !== "entregado" && p.estado !== "cancelado"
    );
    const pendientesComprobante = pedidos.filter(
      (p) =>
        p.estado !== "cancelado" &&
        p.metodo_pago === "transferencia" &&
        !p.comprobante_verificado
    );
    const entregadosHoy = pedidos.filter((p) => p.estado === "entregado");
    const facturacionValida = pedidos
      .filter((p) => p.estado !== "cancelado")
      .reduce((acc, p) => acc + p.total, 0);

    return {
      activos: activos.length,
      pendientesComprobante: pendientesComprobante.length,
      entregadosHoy: entregadosHoy.length,
      facturacionValida,
    };
  }, [pedidos]);

  const effectiveLocalId =
    selectedLocalId !== "ALL"
      ? selectedLocalId
      : locales.find((l) => l.codigo === "RESTOBAR")?.id ||
        locales[0]?.id ||
        DEFAULT_ORIGIN_LOCAL_ID;

  const handleAdjustStock = async (
    pedidoId: string,
    ajustes: Array<{ item_id: string; cantidad_final: number; motivo_ajuste: string }>
  ): Promise<Pedido> => {
    const updated = await api.ajustarPedidoStock(pedidoId, "operador_pc", ajustes);
    setPedidos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    return updated;
  };

  const handleUpdateStatus = async (
    pedidoId: string,
    estado: EstadoPedido,
    demoraEstimadaMin?: number
  ): Promise<void> => {
    const updated = await api.actualizarEstadoPedido(pedidoId, {
      estado,
      demora_estimada_min: demoraEstimadaMin,
      operador: "operador_pc",
    });
    setPedidos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  const handleUpdateComprobante = async (
    pedidoId: string,
    comprobanteVerificado: boolean,
    comprobanteNota?: string
  ): Promise<void> => {
    const updated = await api.actualizarComprobante(pedidoId, {
      comprobante_verificado: comprobanteVerificado,
      comprobante_nota: comprobanteNota,
      operador: "operador_pc",
    });
    setPedidos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-5 px-5 py-5 print:max-w-none print:p-0">
      {/* Cabecera Operativa PC Windows (oculta al imprimir) */}
      <header className="rounded-2xl bg-stone-950 p-5 text-white shadow-lg print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/logo-lavienesa.png"
              alt="La Vienesa YA!"
              className="h-10 w-auto object-contain"
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight">
                  Centro de Operaciones
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-stone-800 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  <Monitor className="h-3 w-3" />
                  PC Windows
                </span>
              </div>
              <p className="text-xs text-stone-400">
                Saladillo • Coordinación Shop Shell, Panadería y Restobar • Atajos Alt+1 / Alt+2 / Alt+3 / Alt+4
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-stone-800 bg-stone-900 px-3 py-2 text-xs font-semibold text-stone-300">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="accent-amber-500"
              />
              Auto-actualizar (20s)
            </label>

            <select
              value={selectedLocalId}
              onChange={(e) => setSelectedLocalId(e.target.value)}
              aria-label="Filtrar por unidad de negocio"
              className="rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 text-xs font-bold text-white focus:border-amber-500 focus:outline-none"
            >
              <option value="ALL">Todos los locales (Centro de Operaciones)</option>
              {locales.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Métricas rápidas del turno + Navegación de 4 módulos */}
        <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:col-span-5">
            <div className="rounded-xl border border-stone-800 bg-stone-900/90 px-3.5 py-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-stone-400">
                  Pedidos activos
                </span>
                <ClipboardList className="h-3.5 w-3.5 text-amber-400" />
              </div>
              <p className="mt-1 font-mono text-2xl font-black text-white">
                {metricasTurno.activos}
              </p>
            </div>

            <div
              className={`rounded-xl border px-3.5 py-2.5 ${
                metricasTurno.pendientesComprobante > 0
                  ? "border-red-500/60 bg-red-950/40"
                  : "border-stone-800 bg-stone-900/90"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-stone-300">
                  Pend. comprobante
                </span>
                <ShieldAlert
                  className={`h-3.5 w-3.5 ${
                    metricasTurno.pendientesComprobante > 0
                      ? "text-red-400"
                      : "text-stone-500"
                  }`}
                />
              </div>
              <p
                className={`mt-1 font-mono text-2xl font-black ${
                  metricasTurno.pendientesComprobante > 0
                    ? "text-red-300"
                    : "text-white"
                }`}
              >
                {metricasTurno.pendientesComprobante}
              </p>
            </div>

            <div className="rounded-xl border border-stone-800 bg-stone-900/90 px-3.5 py-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-stone-400">
                  Entregados hoy
                </span>
                <PackageCheck className="h-3.5 w-3.5 text-emerald-400" />
              </div>
              <p className="mt-1 font-mono text-2xl font-black text-emerald-400">
                {metricasTurno.entregadosHoy}
              </p>
            </div>

            <div className="rounded-xl border border-stone-800 bg-stone-900/90 px-3.5 py-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-stone-400">
                  Facturación turno
                </span>
                <CheckCircle2 className="h-3.5 w-3.5 text-sky-400" />
              </div>
              <p className="mt-1 font-mono text-xl font-black text-amber-300">
                {formatARS(metricasTurno.facturacionValida)}
              </p>
            </div>
          </div>

          <nav className="grid grid-cols-2 gap-2 rounded-xl bg-stone-900 p-1.5 sm:grid-cols-4 lg:col-span-7">
            <button
              type="button"
              onClick={() => setTab("pedidos")}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-extrabold transition ${
                tab === "pedidos"
                  ? "bg-amber-500 text-stone-950 shadow"
                  : "text-stone-300 hover:bg-stone-800 hover:text-white"
              }`}
            >
              <ClipboardList className="h-4 w-4 shrink-0" />
              <span>Bandeja de Pedidos</span>
            </button>

            <button
              type="button"
              onClick={() => setTab("moto")}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-extrabold transition ${
                tab === "moto"
                  ? "bg-amber-500 text-stone-950 shadow"
                  : "text-stone-300 hover:bg-stone-800 hover:text-white"
              }`}
            >
              <Bike className="h-4 w-4 shrink-0" />
              <span>Comanda para la Moto</span>
            </button>

            <button
              type="button"
              onClick={() => setTab("caja")}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-extrabold transition ${
                tab === "caja"
                  ? "bg-amber-500 text-stone-950 shadow"
                  : "text-stone-300 hover:bg-stone-800 hover:text-white"
              }`}
            >
              <Calculator className="h-4 w-4 shrink-0" />
              <span>Control de Caja y Entregados</span>
            </button>

            <button
              type="button"
              onClick={() => setTab("config")}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-extrabold transition ${
                tab === "config"
                  ? "bg-amber-500 text-stone-950 shadow"
                  : "text-stone-300 hover:bg-stone-800 hover:text-white"
              }`}
            >
              <Settings className="h-4 w-4 shrink-0" />
              <span>Config. y Catálogo</span>
            </button>
          </nav>
        </div>
      </header>

      {/* Módulos operativos */}
      {tab === "pedidos" && (
        <OrdersBoard
          pedidos={pedidos}
          loading={loadingPedidos}
          onRefresh={fetchPedidos}
          onAdjustStock={handleAdjustStock}
          onUpdateStatus={handleUpdateStatus}
          onUpdateComprobante={handleUpdateComprobante}
        />
      )}

      {tab === "moto" && (
        <MotoDispatchPanel
          localId={effectiveLocalId}
          pedidos={pedidos}
          onRouteCreated={fetchPedidos}
        />
      )}

      {tab === "caja" && (
        <DailyCashClosePanel
          localId={effectiveLocalId}
          pedidos={pedidos}
          onUpdateComprobante={handleUpdateComprobante}
        />
      )}

      {tab === "config" && (
        <AdminConfigCatalogPanel
          locales={locales}
          onCatalogUpdated={() => {
            api
              .listarLocales()
              .then((data) => setLocales(data))
              .catch(() => {});
          }}
        />
      )}
    </div>
  );
}
