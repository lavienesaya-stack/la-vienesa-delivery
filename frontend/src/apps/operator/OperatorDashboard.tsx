import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  BellRing,
  Bike,
  Calculator,
  CheckCircle2,
  ClipboardList,
  Loader2,
  LogOut,
  Monitor,
  PackageCheck,
  Radio,
  Settings,
  ShieldAlert,
  UserCheck,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
} from "lucide-react";
import {
  AUTH_ERROR_EVENT,
  api,
  formatARS,
  isAuthError,
} from "../../lib/api";
import { supabase } from "../../lib/supabaseClient";
import type { EstadoPedido, Local, Pedido } from "../../types/domain";
import {
  useOrdersRealtime,
  type RealtimeConnectionStatus,
} from "./useOrdersRealtime";
import { ChunkErrorBoundary } from "../../components/ChunkErrorBoundary";

const OrdersBoard = lazy(() =>
  import("./OrdersBoard").then((m) => ({ default: m.OrdersBoard }))
);

const MotoDispatchPanel = lazy(() =>
  import("./MotoDispatchPanel").then((m) => ({ default: m.MotoDispatchPanel }))
);

const DailyCashClosePanel = lazy(() =>
  import("./DailyCashClosePanel").then((m) => ({
    default: m.DailyCashClosePanel,
  }))
);

const AdminConfigCatalogPanel = lazy(() =>
  import("./AdminConfigCatalogPanel").then((m) => ({
    default: m.AdminConfigCatalogPanel,
  }))
);

const OperatorsAdminPanel = lazy(() =>
  import("./OperatorsAdminPanel").then((m) => ({
    default: m.OperatorsAdminPanel,
  }))
);

function OperatorModuleFallback() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-stone-200 bg-white px-6 py-14 shadow-sm">
      <Loader2 className="h-6 w-6 animate-spin text-amber-500" />
      <p className="text-xs font-bold uppercase tracking-wider text-stone-500">
        Cargando módulo operativo...
      </p>
    </div>
  );
}

type Tab = "pedidos" | "moto" | "caja" | "config" | "operadores";

const DEFAULT_ORIGIN_LOCAL_ID = "11111111-1111-1111-1111-111111111111";
const LIVE_SAFETY_POLL_MS = 45_000;
const FALLBACK_POLL_MS = 10_000;
const CONFIRMED_CASH_STATES = new Set<EstadoPedido>([
  "confirmado",
  "en_preparacion",
  "en_ruta",
  "entregado",
]);

const REALTIME_STATUS_META: Record<
  RealtimeConnectionStatus,
  { label: string; title: string; badgeClass: string; dotClass: string }
> = {
  live: {
    label: "En vivo",
    title: "Conectado a Supabase Realtime (respaldo automático cada 45s)",
    badgeClass: "border-emerald-500/40 bg-emerald-950/50 text-emerald-300",
    dotClass: "bg-emerald-400 animate-pulse",
  },
  connecting: {
    label: "Conectando...",
    title: "Estableciendo conexión Realtime con Supabase (polling activo cada 10s)",
    badgeClass: "border-stone-700 bg-stone-900 text-stone-300",
    dotClass: "bg-amber-400 animate-pulse",
  },
  fallback: {
    label: "Respaldo (10s)",
    title: "Realtime no disponible; actualizando automáticamente cada 10s",
    badgeClass: "border-amber-500/40 bg-amber-950/40 text-amber-300",
    dotClass: "bg-amber-400",
  },
  paused: {
    label: "Pausado",
    title: "Actualización automática pausada (usá el botón Actualizar para refrescar)",
    badgeClass: "border-stone-800 bg-stone-900 text-stone-500",
    dotClass: "bg-stone-600",
  },
};

function playNewOrderChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, start: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.22, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration);
    };

    playTone(880, now, 0.18);
    playTone(1174.66, now + 0.19, 0.28);

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 700);
  } catch {
    // El navegador puede bloquear audio hasta la primera interacción del usuario
  }
}

interface OperatorDashboardProps {
  userEmail?: string | null;
  onSignOut?: () => Promise<void> | void;
  onAuthError?: (status: number, message: string) => void;
}

export function OperatorDashboard({
  userEmail,
  onSignOut,
  onAuthError,
}: OperatorDashboardProps) {
  const [locales, setLocales] = useState<Local[]>([]);
  const [selectedLocalId, setSelectedLocalId] = useState<string>("ALL");
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [loadingPedidos, setLoadingPedidos] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [newOrderAlert, setNewOrderAlert] = useState<{
    count: number;
    numbers: number[];
  } | null>(null);
  const knownOrderIdsRef = useRef<Set<string> | null>(null);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const inFlightRef = useRef<boolean>(false);
  const pendingRefreshRef = useRef<boolean>(false);
  const requestSeqRef = useRef<number>(0);
  const [tab, setTab] = useState<Tab>("pedidos");
  const [signingOut, setSigningOut] = useState(false);
  const [authAlert, setAuthAlert] = useState<{
    status: number;
    message: string;
  } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const operatorIdentity = userEmail || "operador_pc";

  const handleSignOut = useCallback(async () => {
    setSigningOut(true);
    try {
      if (onSignOut) {
        await onSignOut();
      } else if (supabase) {
        await supabase.auth.signOut();
      }
    } finally {
      setSigningOut(false);
    }
  }, [onSignOut]);

  useEffect(() => {
    const handler = (event: Event) => {
      const custom = event as CustomEvent<{ status: number; message: string }>;
      if (!custom.detail) return;
      const { status, message } = custom.detail;
      setAuthAlert({ status, message });
      if (status === 401 && onAuthError) {
        onAuthError(status, message);
      }
    };
    window.addEventListener(AUTH_ERROR_EVENT, handler);
    return () => window.removeEventListener(AUTH_ERROR_EVENT, handler);
  }, [onAuthError]);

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

  const fetchPedidos = useCallback(
    async (options?: { force?: boolean }) => {
      if (inFlightRef.current && !options?.force) {
        pendingRefreshRef.current = true;
        return;
      }

      const currentSeq = ++requestSeqRef.current;
      inFlightRef.current = true;
      setLoadingPedidos(true);
      setLoadError(null);
      try {
        const data = await api.listarPedidos(selectedLocalId);
        // Descartar respuesta obsoleta si cambió el filtro local o hubo una consulta más nueva
        if (currentSeq !== requestSeqRef.current) return;

        setPedidos(data);
        setAuthAlert(null);

        const incomingIds = new Set(data.map((p) => p.id));
        if (knownOrderIdsRef.current === null) {
          knownOrderIdsRef.current = incomingIds;
        } else {
          const previousIds = knownOrderIdsRef.current;
          const newlyArrived = data.filter(
            (p) =>
              !previousIds.has(p.id) &&
              p.estado !== "entregado" &&
              p.estado !== "cancelado"
          );
          knownOrderIdsRef.current = incomingIds;
          if (newlyArrived.length > 0) {
            setNewOrderAlert((prev) => ({
              count: (prev?.count || 0) + newlyArrived.length,
              numbers: [
                ...newlyArrived.map((p) => p.numero_pedido),
                ...(prev?.numbers || []),
              ].slice(0, 5),
            }));
            if (soundEnabledRef.current) {
              playNewOrderChime();
            }
          }
        }
      } catch (err) {
        if (currentSeq !== requestSeqRef.current) return;
        if (isAuthError(err)) {
          setAuthAlert({ status: err.status, message: err.message });
        } else {
          setLoadError(
            err instanceof Error
              ? err.message
              : "No se pudieron cargar los pedidos del turno"
          );
        }
      } finally {
        if (currentSeq === requestSeqRef.current) {
          inFlightRef.current = false;
          setLoadingPedidos(false);
          if (pendingRefreshRef.current) {
            pendingRefreshRef.current = false;
            void fetchPedidos();
          }
        }
      }
    },
    [selectedLocalId]
  );

  const handleRealtimeOrdersEvent = useCallback(() => {
    void fetchPedidos();
  }, [fetchPedidos]);

  const realtimeStatus = useOrdersRealtime({
    enabled: autoRefresh && !signingOut,
    onOrdersEvent: handleRealtimeOrdersEvent,
  });

  useEffect(() => {
    knownOrderIdsRef.current = null;
    pendingRefreshRef.current = false;
    setNewOrderAlert(null);
    void fetchPedidos({ force: true });
  }, [selectedLocalId, fetchPedidos]);

  // Polling inteligente: 45s de respaldo silencioso cuando Realtime está 'En vivo';
  // 10s automáticos si Realtime cae a 'fallback' o está conectando.
  useEffect(() => {
    if (!autoRefresh || signingOut) return;
    const pollIntervalMs =
      realtimeStatus === "live" ? LIVE_SAFETY_POLL_MS : FALLBACK_POLL_MS;
    const intervalId = window.setInterval(() => {
      void fetchPedidos();
    }, pollIntervalMs);
    return () => window.clearInterval(intervalId);
  }, [autoRefresh, signingOut, realtimeStatus, fetchPedidos]);

  // Atajos de teclado Alt+1 / Alt+2 / Alt+3 / Alt+4 / Alt+5 para cambiar rápido entre módulos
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
      } else if (e.key === "5") {
        e.preventDefault();
        setTab("operadores");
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
    const facturacionConfirmada = pedidos
      .filter((p) => CONFIRMED_CASH_STATES.has(p.estado))
      .reduce((acc, p) => acc + p.total, 0);
    const montoSinConfirmar = pedidos
      .filter((p) => p.estado === "pendiente" || p.estado === "ajuste_stock")
      .reduce((acc, p) => acc + p.total, 0);

    return {
      activos: activos.length,
      pendientesComprobante: pendientesComprobante.length,
      entregadosHoy: entregadosHoy.length,
      facturacionConfirmada,
      montoSinConfirmar,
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
    const updated = await api.ajustarPedidoStock(
      pedidoId,
      operatorIdentity,
      ajustes
    );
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
      operador: operatorIdentity,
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
      operador: operatorIdentity,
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
                Saladillo • Coordinación Shop Shell, Panadería y Restobar • Atajos Alt+1 / Alt+2 / Alt+3 / Alt+4 / Alt+5
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span
              title={REALTIME_STATUS_META[realtimeStatus].title}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-bold transition ${REALTIME_STATUS_META[realtimeStatus].badgeClass}`}
            >
              {realtimeStatus === "live" ? (
                <Radio className="h-3.5 w-3.5 shrink-0" />
              ) : realtimeStatus === "fallback" ? (
                <WifiOff className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <span
                  className={`h-2 w-2 rounded-full ${REALTIME_STATUS_META[realtimeStatus].dotClass}`}
                />
              )}
              <span>{REALTIME_STATUS_META[realtimeStatus].label}</span>
            </span>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-stone-800 bg-stone-900 px-3 py-2 text-xs font-semibold text-stone-300">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="accent-amber-500"
              />
              Auto-actualizar
            </label>

            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                if (next) playNewOrderChime();
              }}
              title={
                soundEnabled
                  ? "Sonido activado para nuevos pedidos (clic para silenciar)"
                  : "Sonido silenciado (clic para activar y probar)"
              }
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                soundEnabled
                  ? "border-amber-500/40 bg-stone-900 text-amber-300 hover:bg-stone-800"
                  : "border-stone-800 bg-stone-900 text-stone-500 hover:text-stone-300"
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              {soundEnabled ? "Sonido ON" : "Sonido OFF"}
            </button>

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

            <div className="flex items-center gap-2 rounded-xl border border-stone-800 bg-stone-900 px-3 py-1.5">
              <UserCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span
                title={userEmail || "Operador autenticado"}
                className="max-w-[200px] truncate text-xs font-semibold text-stone-200"
              >
                {userEmail || "Operador"}
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="ml-1 inline-flex items-center gap-1 rounded-lg bg-stone-800 px-2.5 py-1 text-[11px] font-bold text-stone-200 transition hover:bg-red-600 hover:text-white disabled:opacity-50"
              >
                <LogOut className="h-3 w-3" />
                {signingOut ? "Saliendo..." : "Cerrar sesión"}
              </button>
            </div>
          </div>
        </div>

        {/* Métricas rápidas del turno + Navegación de 4 módulos */}
        <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:col-span-5">
            <button
              type="button"
              onClick={() => {
                setTab("pedidos");
                setNewOrderAlert(null);
              }}
              className={`rounded-xl border px-3.5 py-2.5 text-left transition ${
                newOrderAlert
                  ? "animate-pulse border-amber-400 bg-amber-500/20 ring-2 ring-amber-400/70"
                  : "border-stone-800 bg-stone-900/90 hover:border-stone-700"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-stone-300">
                  Pedidos activos
                </span>
                {newOrderAlert ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-black uppercase text-stone-950">
                    <BellRing className="h-2.5 w-2.5" />
                    +{newOrderAlert.count} NUEVO
                  </span>
                ) : (
                  <ClipboardList className="h-3.5 w-3.5 text-amber-400" />
                )}
              </div>
              <p className="mt-1 font-mono text-2xl font-black text-white">
                {metricasTurno.activos}
              </p>
              {newOrderAlert && (
                <p className="mt-0.5 truncate text-[10px] font-bold text-amber-300">
                  Pedido #{newOrderAlert.numbers.join(", #")} • Clic para ver
                </p>
              )}
            </button>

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

            <div
              title="Suma solo pedidos confirmados, en preparación, en ruta y entregados (mismo criterio que Control de Caja)"
              className="rounded-xl border border-stone-800 bg-stone-900/90 px-3.5 py-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-stone-400">
                  Facturación confirmada
                </span>
                <CheckCircle2 className="h-3.5 w-3.5 text-sky-400" />
              </div>
              <p className="mt-1 font-mono text-xl font-black text-amber-300">
                {formatARS(metricasTurno.facturacionConfirmada)}
              </p>
              {metricasTurno.montoSinConfirmar > 0 && (
                <p className="mt-0.5 truncate text-[10px] font-semibold text-stone-400">
                  +{formatARS(metricasTurno.montoSinConfirmar)} sin confirmar
                </p>
              )}
            </div>
          </div>

          <nav className="grid grid-cols-2 gap-2 rounded-xl bg-stone-900 p-1.5 sm:grid-cols-5 lg:col-span-7">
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

            <button
              type="button"
              onClick={() => setTab("operadores")}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-extrabold transition ${
                tab === "operadores"
                  ? "bg-amber-500 text-stone-950 shadow"
                  : "text-stone-300 hover:bg-stone-800 hover:text-white"
              }`}
            >
              <Users className="h-4 w-4 shrink-0" />
              <span>Operadores</span>
            </button>
          </nav>
        </div>
      </header>

      {authAlert && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900 shadow-sm print:hidden"
        >
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="h-4 w-4 shrink-0 text-red-600" />
            <span>
              <strong>Error de autorización ({authAlert.status}):</strong>{" "}
              {authAlert.message}
            </span>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-700 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-red-800 disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Re-autenticar
          </button>
        </div>
      )}

      {loadError && !authAlert && (
        <div className="flex items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-950 print:hidden">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Módulos operativos (carga diferida por pestaña con ErrorBoundary) */}
      <ChunkErrorBoundary
        contextLabel="el módulo operativo"
        resetKey={tab}
        compact
      >
        <Suspense fallback={<OperatorModuleFallback />}>
          {tab === "pedidos" && (
            <OrdersBoard
              pedidos={pedidos}
              loading={loadingPedidos}
              onRefresh={() => {
                void fetchPedidos({ force: true });
              }}
              onAdjustStock={handleAdjustStock}
              onUpdateStatus={handleUpdateStatus}
              onUpdateComprobante={handleUpdateComprobante}
            />
          )}

          {tab === "moto" && (
            <MotoDispatchPanel
              localId={effectiveLocalId}
              pedidos={pedidos}
              onRouteCreated={() => {
                void fetchPedidos({ force: true });
              }}
            />
          )}

          {tab === "caja" && (
            <DailyCashClosePanel
              localId={selectedLocalId}
              pedidos={pedidos}
              operatorEmail={userEmail}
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

          {tab === "operadores" && (
            <OperatorsAdminPanel currentUserEmail={userEmail} />
          )}
        </Suspense>
      </ChunkErrorBoundary>
    </div>
  );
}
