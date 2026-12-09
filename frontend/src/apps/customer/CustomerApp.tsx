import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Clock,
  Croissant,
  Flame,
  Fuel,
  LayoutGrid,
  Lock,
  MapPin,
  Minus,
  Plus,
  ShoppingBag,
  UtensilsCrossed,
} from "lucide-react";
import { api, DEFAULT_CONFIG_PAGO, formatARS } from "../../lib/api";
import type {
  CartItem,
  ConfigPago,
  EstadoHorario,
  GeoCheckResponse,
  Local,
  MetodoPago,
  Pedido,
  Producto,
  UnidadNegocioCatalogo,
  UnidadNegocioCodigo,
} from "../../types/domain";
import { AddressZoneChecker } from "./AddressZoneChecker";
import {
  pointInSaladilloPerimeter,
  SALADILLO_PERIMETER_LATLNG,
} from "./saladilloPerimeter";
import {
  buildUnifiedCatalogUnits,
  getArgentinaTimeHHMM,
} from "./businessUnits";
import { UnifiedCartSection } from "./UnifiedCartSection";
import { WhatsAppCheckout } from "./WhatsAppCheckout";

type CustomerView = "catalog" | "checkout";
type UnitFilter = "ALL" | UnidadNegocioCodigo;

const UNIT_ICONS: Record<UnidadNegocioCodigo, typeof Fuel> = {
  SHOP_SHELL: Fuel,
  PANADERIA_PASTELERIA: Croissant,
  RESTOBAR: UtensilsCrossed,
};

const UNIT_THEME: Record<
  UnidadNegocioCodigo,
  {
    headerBg: string;
    iconWrap: string;
    pillActive: string;
    accentBadge: string;
    cardHighlight: string;
    qtyBadge: string;
    headerCardActive: string;
  }
> = {
  SHOP_SHELL: {
    headerBg: "bg-gradient-to-br from-red-50 via-amber-50/70 to-white border-red-200/80",
    iconWrap: "bg-red-700 text-white shadow-sm",
    pillActive: "bg-red-700 text-white border-red-700 shadow-sm",
    accentBadge: "bg-red-100 text-red-900 border border-red-200/80",
    cardHighlight: "border-red-500/80 ring-1 ring-red-400/40 bg-red-50/20",
    qtyBadge: "bg-red-700 text-white",
    headerCardActive: "border-red-400/80 bg-red-950/60 ring-1 ring-red-400/50",
  },
  PANADERIA_PASTELERIA: {
    headerBg: "bg-gradient-to-br from-amber-50 via-orange-50/60 to-white border-amber-200/90",
    iconWrap: "bg-amber-700 text-white shadow-sm",
    pillActive: "bg-amber-800 text-white border-amber-800 shadow-sm",
    accentBadge: "bg-amber-100 text-amber-950 border border-amber-200/90",
    cardHighlight: "border-amber-600/80 ring-1 ring-amber-400/40 bg-amber-50/25",
    qtyBadge: "bg-amber-800 text-white",
    headerCardActive: "border-amber-400/80 bg-amber-950/50 ring-1 ring-amber-400/50",
  },
  RESTOBAR: {
    headerBg: "bg-gradient-to-br from-[#1B1815] via-stone-900 to-stone-800 border-stone-700 text-white",
    iconWrap: "bg-amber-400 text-stone-950 shadow-sm",
    pillActive: "bg-stone-900 text-amber-300 border-stone-900 shadow-sm",
    accentBadge: "bg-amber-400/15 text-amber-200 border border-amber-400/30",
    cardHighlight: "border-stone-900 ring-1 ring-stone-800/35 bg-stone-50/50",
    qtyBadge: "bg-stone-900 text-amber-300",
    headerCardActive: "border-amber-300/80 bg-stone-800 ring-1 ring-amber-300/50",
  },
};

function makeCartKey(unidadCodigo: UnidadNegocioCodigo, productoId: string): string {
  return `${unidadCodigo}::${productoId}`;
}

export function CustomerApp() {
  const [locales, setLocales] = useState<Local[]>([]);
  const [apiHorariosByLocal, setApiHorariosByLocal] = useState<
    Record<string, EstadoHorario>
  >({});
  const [apiProductsByLocal, setApiProductsByLocal] = useState<
    Record<string, Producto[]>
  >({});
  const [nowHHMM, setNowHHMM] = useState<string>(() => getArgentinaTimeHHMM());
  const [configPago, setConfigPago] = useState<ConfigPago>(DEFAULT_CONFIG_PAGO);

  const [view, setView] = useState<CustomerView>("catalog");
  const [unitFilter, setUnitFilter] = useState<UnitFilter>("ALL");
  const [cart, setCart] = useState<Record<string, CartItem>>({});

  // Dirección y geozona Saladillo
  const [direccion, setDireccion] = useState("Av. Rivadavia 2850, Saladillo");
  const [referencias, setReferencias] = useState("");
  const [lat, setLat] = useState(-35.6375);
  const [lng, setLng] = useState(-59.7788);
  const [geoResult, setGeoResult] = useState<GeoCheckResponse | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);

  // Checkout
  const [clienteNombre, setClienteNombre] = useState("");
  const [clienteWhatsapp, setClienteWhatsapp] = useState("");
  const [metodoPago, setMetodoPago] = useState<MetodoPago>("transferencia");
  const [pagaCon, setPagaCon] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [pedidoConfirmado, setPedidoConfirmado] = useState<Pedido | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Actualización en vivo de la hora Argentina (cada 30s)
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNowHHMM(getArgentinaTimeHHMM());
    }, 30_000);
    return () => window.clearInterval(intervalId);
  }, []);

  // Carga inicial de locales, horarios, catálogo y config de pago
  useEffect(() => {
    let active = true;

    async function bootstrap() {
      try {
        const [localesData, pagoData] = await Promise.all([
          api.listarLocales().catch(() => [] as Local[]),
          api.obtenerConfigPago(),
        ]);

        if (!active) return;
        setLocales(localesData);
        setConfigPago(pagoData);

        if (localesData.length > 0) {
          const scheduleEntries = await Promise.all(
            localesData.map(async (loc) => {
              const [horario, productos] = await Promise.all([
                api.estadoHorarioLocal(loc.id).catch(() => null),
                api.listarProductos(loc.id).catch(() => [] as Producto[]),
              ]);
              return { locId: loc.id, horario, productos };
            })
          );

          if (!active) return;
          const nextHorarios: Record<string, EstadoHorario> = {};
          const nextProducts: Record<string, Producto[]> = {};
          for (const entry of scheduleEntries) {
            if (entry.horario) nextHorarios[entry.locId] = entry.horario;
            nextProducts[entry.locId] = entry.productos;
          }
          setApiHorariosByLocal(nextHorarios);
          setApiProductsByLocal(nextProducts);
        }
      } catch (err) {
        if (active) {
          setErrorMsg(
            err instanceof Error ? err.message : "No se pudo cargar el catálogo"
          );
        }
      }
    }

    bootstrap();
    return () => {
      active = false;
    };
  }, []);

  const units: UnidadNegocioCatalogo[] = useMemo(
    () =>
      buildUnifiedCatalogUnits(
        locales,
        apiProductsByLocal,
        apiHorariosByLocal,
        nowHHMM
      ),
    [locales, apiProductsByLocal, apiHorariosByLocal, nowHHMM]
  );

  const visibleUnits = useMemo(
    () =>
      unitFilter === "ALL"
        ? units
        : units.filter((u) => u.codigo === unitFilter),
    [units, unitFilter]
  );

  const cartItems = useMemo(() => Object.values(cart), [cart]);

  const totalItemsCount = useMemo(
    () => cartItems.reduce((acc, it) => acc + it.cantidad, 0),
    [cartItems]
  );

  const combinedUnitsCount = useMemo(
    () => new Set(cartItems.map((it) => it.unidadCodigo)).size,
    [cartItems]
  );

  const subtotal = useMemo(
    () =>
      cartItems.reduce(
        (acc, it) => acc + it.producto.precio_base * it.cantidad,
        0
      ),
    [cartItems]
  );

  const openUnitsCount = useMemo(
    () => units.filter((u) => u.estadoHorario.local_abierto).length,
    [units]
  );

  const costoEnvio = geoResult ? geoResult.costo_envio : 1500;
  const totalEstimado = subtotal + (totalItemsCount > 0 ? costoEnvio : 0);

  const updateCartItem = (
    producto: Producto,
    unidad: UnidadNegocioCatalogo,
    delta: number
  ) => {
    if (delta > 0 && !producto.disponible_ahora) return;

    const key = makeCartKey(unidad.codigo, producto.id);
    setCart((prev) => {
      const current = prev[key];
      const nextQty = Math.max(0, (current?.cantidad || 0) + delta);
      if (nextQty === 0) {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return {
        ...prev,
        [key]: {
          producto,
          unidadCodigo: unidad.codigo,
          unidadNombre: unidad.nombre,
          localId: unidad.local_id,
          cantidad: nextQty,
        },
      };
    });
  };

  const updateCartQtyByKey = (
    productoId: string,
    unidadCodigo: UnidadNegocioCodigo,
    delta: number
  ) => {
    const key = makeCartKey(unidadCodigo, productoId);
    setCart((prev) => {
      const current = prev[key];
      if (!current) return prev;
      if (delta > 0 && !current.producto.disponible_ahora) return prev;

      const nextQty = Math.max(0, current.cantidad + delta);
      if (nextQty === 0) {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return {
        ...prev,
        [key]: { ...current, cantidad: nextQty },
      };
    });
  };

  const removeCartItem = (productoId: string, unidadCodigo: UnidadNegocioCodigo) => {
    const key = makeCartKey(unidadCodigo, productoId);
    setCart((prev) => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const handleQuoteByAddress = async () => {
    setGeoLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.cotizarEnvio({ direccion });
      setGeoResult(res);
      if (typeof res.lat === "number" && typeof res.lng === "number") {
        setLat(res.lat);
        setLng(res.lng);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Error al geocodificar y cotizar envío"
      );
    } finally {
      setGeoLoading(false);
    }
  };

  const handleSelectMapCoords = async (
    nextLat: number,
    nextLng: number,
    sourceLabel?: string
  ) => {
    setLat(nextLat);
    setLng(nextLng);
    setGeoLoading(true);
    setErrorMsg(null);
    try {
      const res = await api.cotizarEnvio({
        lat: nextLat,
        lng: nextLng,
        direccion,
      });
      setGeoResult({
        ...res,
        fuente_geocodificacion: sourceLabel || res.fuente_geocodificacion,
      });
    } catch {
      const inside = pointInSaladilloPerimeter(nextLat, nextLng);
      const baseFee = geoResult?.tarifa_estandar ?? 1500;
      const surcharge = geoResult?.recargo_fuera_perimetro ?? 1000;
      setGeoResult({
        es_dentro_perimetro: inside,
        zona_codigo: inside ? "PERIMETRO_SALADILLO" : "FUERA_PERIMETRO",
        zona_nombre: inside
          ? "Dentro del Perímetro Urbano (Saladillo)"
          : "Fuera del Perímetro Urbano (Saladillo)",
        costo_envio: inside ? baseFee : baseFee + surcharge,
        tiempo_estimado_min: inside ? 30 : 45,
        detalle_perimetro:
          "Perímetro: Juan Carlos Dellatorre, Carlos Arrospide, M. Ledesma y Tomás Lissalde.",
        lat: nextLat,
        lng: nextLng,
        tarifa_estandar: baseFee,
        recargo_fuera_perimetro: inside ? 0 : surcharge,
        fuente_geocodificacion: sourceLabel || "Pin ajustado en mapa (respaldo offline)",
        perimetro_poligono: SALADILLO_PERIMETER_LATLNG,
      });
    } finally {
      setGeoLoading(false);
    }
  };

  const handleSelectQuickPerimeter = async (mode: "dentro" | "fuera") => {
    const coords =
      mode === "dentro"
        ? { lat: -35.6375, lng: -59.7788 }
        : { lat: -35.66, lng: -59.81 };
    setLat(coords.lat);
    setLng(coords.lng);
    setGeoLoading(true);
    setErrorMsg(null);

    try {
      const res = await api.cotizarEnvio({
        lat: coords.lat,
        lng: coords.lng,
        direccion,
      });
      setGeoResult(res);
    } catch {
      setGeoResult({
        es_dentro_perimetro: mode === "dentro",
        zona_codigo: mode === "dentro" ? "PERIMETRO_SALADILLO" : "FUERA_PERIMETRO",
        zona_nombre:
          mode === "dentro"
            ? "Dentro del Perímetro Urbano (Saladillo)"
            : "Fuera del Perímetro Urbano (Saladillo)",
        costo_envio: mode === "dentro" ? 1500 : 2500,
        tiempo_estimado_min: mode === "dentro" ? 30 : 45,
        detalle_perimetro:
          "Perímetro: Dellatorre, Arrospide, M. Ledesma y Tomás Lissalde.",
        tarifa_estandar: 1500,
        recargo_fuera_perimetro: 1000,
        fuente_geocodificacion: "Selector rápido de respaldo",
      });
    } finally {
      setGeoLoading(false);
    }
  };

  const handleConfirmOrder = async () => {
    if (cartItems.length === 0) return;

    // Verificación en vivo antes de enviar que ningún ítem haya quedado fuera de horario
    const unavailableItems = cartItems.filter((it) => {
      const unit = units.find((u) => u.codigo === it.unidadCodigo);
      const liveProd = unit?.productos.find((p) => p.id === it.producto.id);
      return liveProd ? !liveProd.disponible_ahora : !it.producto.disponible_ahora;
    });

    if (unavailableItems.length > 0) {
      setErrorMsg(
        `Algunos productos ya cerraron su horario/cocina (${unavailableItems
          .map((i) => i.producto.nombre)
          .join(", ")}). Quitalos para continuar.`
      );
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      const kitchenRestobarItem = cartItems.find(
        (it) => it.unidadCodigo === "RESTOBAR" && it.producto.requiere_cocina
      );
      const primaryItem = kitchenRestobarItem || cartItems[0];

      const pedido = await api.crearPedido({
        local_id: primaryItem.localId,
        local_codigo: primaryItem.unidadCodigo,
        cliente_nombre: clienteNombre.trim() || "Cliente Saladillo",
        cliente_whatsapp: clienteWhatsapp.trim() || "5492344000000",
        direccion_entrega: direccion.trim() || "Saladillo Centro",
        referencias: referencias.trim(),
        lat,
        lng,
        metodo_pago: metodoPago,
        paga_con: metodoPago === "efectivo" && pagaCon ? Number(pagaCon) : null,
        observaciones: observaciones.trim(),
        items: cartItems.map((it) => ({
          producto_id: it.producto.id,
          nombre_snapshot: `[${it.unidadNombre}] ${it.producto.nombre}`,
          cantidad_pedida: it.cantidad,
          precio_unitario: it.producto.precio_base,
          requiere_cocina: it.producto.requiere_cocina,
          local_id: it.localId,
          unidad_negocio_codigo: it.unidadCodigo,
        })),
      });

      setPedidoConfirmado(pedido);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "No se pudo registrar el pedido"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto min-h-screen w-full max-w-lg px-3 pb-28 pt-3 sm:px-4">
      {/* Cabecera Hero Mobile-First */}
      <header className="lv-dark-surface relative overflow-hidden rounded-3xl border border-stone-800/90 bg-[#171412] p-4 text-white shadow-xl">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-amber-500/10 blur-2xl"
        />

        {/* Franja superior: localidad + hora Argentina en vivo */}
        <div className="relative mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-stone-300">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
            Saladillo, Buenos Aires
          </span>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-stone-700/80 bg-stone-900/90 px-2.5 py-0.5 font-mono text-[11px] font-bold text-amber-300 tabular-nums">
              <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
              {nowHHMM} hs
            </span>
            <span className="hidden items-center gap-1 whitespace-nowrap rounded-full border border-emerald-500/30 bg-emerald-950/70 px-2 py-0.5 text-[10px] font-bold text-emerald-300 sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              {openUnitsCount}/3 abiertas
            </span>
          </div>
        </div>

        {/* Logotipo oficial La Vienesa YA! */}
        <div className="relative flex justify-center py-1">
          <img
            src="/logo-lavienesa.png"
            alt="La Vienesa YA!"
            className="max-h-20 w-auto max-w-full object-contain sm:max-h-24"
          />
        </div>

        {/* Estado en vivo interactivo de las 3 unidades */}
        <div className="relative mt-3 grid grid-cols-3 gap-1.5">
          {units.map((u) => {
            const abierto = u.estadoHorario.local_abierto;
            const cocinaOff =
              abierto && u.corteCocinaHHMM && !u.estadoHorario.cocina_habilitada;
            const isSelected = view === "catalog" && unitFilter === u.codigo;

            return (
              <button
                key={u.codigo}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setView("catalog");
                  setUnitFilter((prev) => (prev === u.codigo ? "ALL" : u.codigo));
                }}
                className={`cursor-pointer rounded-2xl border px-2.5 py-2 text-left transition-colors ${
                  isSelected
                    ? UNIT_THEME[u.codigo].headerCardActive
                    : "border-stone-800 bg-stone-900/90 hover:border-amber-400/60"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[11px] font-extrabold text-white">
                    {u.codigo === "PANADERIA_PASTELERIA"
                      ? "Panadería"
                      : u.nombre}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      !abierto
                        ? "bg-red-400"
                        : cocinaOff
                          ? "bg-amber-400"
                          : "bg-emerald-400"
                    }`}
                  />
                </div>
                <p
                  className={`mt-0.5 truncate text-[10px] font-medium ${
                    !abierto
                      ? "text-red-300"
                      : cocinaOff
                        ? "text-amber-300"
                        : "text-stone-300"
                  }`}
                >
                  {!abierto
                    ? "Cerrado"
                    : cocinaOff
                      ? "Sin cocina >23h"
                      : u.horarioTexto}
                </p>
              </button>
            );
          })}
        </div>

        {/* Navegador segmentado: Catálogo vs Mi Pedido Unificado */}
        <div
          role="tablist"
          aria-label="Secciones de la tienda"
          className="relative mt-3 grid grid-cols-2 gap-1.5 rounded-2xl border border-stone-800 bg-stone-900/95 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === "catalog"}
            onClick={() => setView("catalog")}
            className={`cursor-pointer rounded-xl py-2.5 text-xs font-extrabold transition-colors ${
              view === "catalog"
                ? "bg-amber-400 text-stone-950 shadow-sm"
                : "text-stone-300 hover:bg-stone-800 hover:text-white"
            }`}
          >
            Catálogo (3 unidades)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "checkout"}
            onClick={() => setView("checkout")}
            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-extrabold transition-colors ${
              view === "checkout"
                ? "bg-amber-400 text-stone-950 shadow-sm"
                : "text-stone-300 hover:bg-stone-800 hover:text-white"
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Mi Pedido</span>
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-black leading-none tabular-nums ${
                view === "checkout"
                  ? "bg-stone-950 text-amber-300"
                  : totalItemsCount > 0
                    ? "bg-amber-400 text-stone-950"
                    : "bg-stone-800 text-stone-300"
              }`}
            >
              {totalItemsCount}
            </span>
          </button>
        </div>
      </header>

      {/* Región accesible para anunciar cambios de carrito */}
      <span className="sr-only" role="status" aria-atomic="true">
        {totalItemsCount > 0
          ? `${totalItemsCount} productos en el carrito unificado, total estimado ${formatARS(totalEstimado)}`
          : "Carrito vacío"}
      </span>

      {errorMsg && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2.5 rounded-2xl border border-red-300 bg-red-50 p-3.5 text-xs font-semibold text-red-900 shadow-sm"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      <main className="mt-4">
        {view === "catalog" ? (
          <div className="space-y-5">
            {/* Filtro horizontal de unidades con "Todos" explícito */}
            <div
              role="group"
              aria-label="Filtrar catálogo por unidad de negocio"
              className="no-scrollbar -mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1"
            >
              <button
                type="button"
                aria-pressed={unitFilter === "ALL"}
                onClick={() => setUnitFilter("ALL")}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2 text-xs font-bold transition-colors ${
                  unitFilter === "ALL"
                    ? "border-stone-900 bg-stone-900 text-white shadow-sm"
                    : "border-stone-300 bg-white text-stone-700 hover:border-stone-400 hover:bg-stone-50"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Todas (3)</span>
              </button>

              {units.map((u) => {
                const Icon = UNIT_ICONS[u.codigo];
                const active = unitFilter === u.codigo;
                const availCount = u.productos.filter((p) => p.disponible_ahora).length;

                return (
                  <button
                    key={u.codigo}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setUnitFilter((prev) => (prev === u.codigo ? "ALL" : u.codigo))
                    }
                    className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2 text-xs font-bold transition-colors ${
                      active
                        ? UNIT_THEME[u.codigo].pillActive
                        : "border-stone-300 bg-white text-stone-800 hover:border-stone-400 hover:bg-stone-50"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {u.codigo === "PANADERIA_PASTELERIA"
                        ? "Panadería y Pastelería"
                        : u.nombre}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                        active
                          ? "bg-white/20 text-current"
                          : "bg-stone-100 text-stone-700"
                      }`}
                    >
                      {availCount}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Catálogo organizado por las 3 unidades de negocio */}
            {visibleUnits.map((unidad) => {
              const Icon = UNIT_ICONS[unidad.codigo];
              const theme = UNIT_THEME[unidad.codigo];
              const isDarkHeader = unidad.codigo === "RESTOBAR";
              const { local_abierto, cocina_habilitada, mensaje } = unidad.estadoHorario;

              return (
                <section key={unidad.codigo} className="space-y-2.5">
                  {/* Tarjeta de cabecera por Unidad de Negocio */}
                  <div
                    className={`rounded-3xl border p-4 shadow-sm ${theme.headerBg}`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${theme.iconWrap}`}
                        >
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <h2
                            className={`font-display text-lg font-bold leading-tight ${
                              isDarkHeader ? "text-white" : "text-stone-900"
                            }`}
                          >
                            {unidad.nombre}
                          </h2>
                          <p
                            className={`mt-0.5 flex items-center gap-1 text-xs font-medium ${
                              isDarkHeader ? "text-stone-300" : "text-stone-600"
                            }`}
                          >
                            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{unidad.ubicacion}</span>
                          </p>
                        </div>
                      </div>

                      <span
                        className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 font-mono text-[11px] font-bold tabular-nums ${theme.accentBadge}`}
                      >
                        {unidad.horarioTexto}
                      </span>
                    </div>

                    {/* Badge en vivo de horario / corte cocina 23:00 */}
                    <div
                      className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2 text-xs font-semibold ${
                        !local_abierto
                          ? "bg-red-100 text-red-950"
                          : !cocina_habilitada
                            ? "bg-amber-100 text-amber-950"
                            : "bg-emerald-100 text-emerald-950"
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            !local_abierto
                              ? "bg-red-700"
                              : !cocina_habilitada
                                ? "bg-amber-700"
                                : "bg-emerald-700"
                          }`}
                        />
                        {mensaje}
                      </span>
                      {unidad.corteCocinaTexto && (
                        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-stone-900">
                          <Flame className="h-3 w-3 text-orange-700" aria-hidden="true" />
                          {unidad.corteCocinaTexto}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Productos de la unidad */}
                  <div className="space-y-2.5">
                    {unidad.productos.map((prod) => {
                      const key = makeCartKey(unidad.codigo, prod.id);
                      const qty = cart[key]?.cantidad || 0;
                      const available = prod.disponible_ahora;

                      return (
                        <article
                          key={key}
                          className={`flex items-center justify-between gap-3 rounded-2xl border bg-white p-3.5 shadow-sm transition-colors ${
                            !available
                              ? "border-stone-200 bg-stone-100/85 opacity-75"
                              : qty > 0
                                ? theme.cardHighlight
                                : "border-stone-200/90 hover:border-stone-300"
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            {prod.imagen_url?.trim() && (
                              <img
                                src={prod.imagen_url.trim()}
                                alt={prod.nombre}
                                loading="lazy"
                                onError={(e) => {
                                  e.currentTarget.style.display = "none";
                                }}
                                className="h-20 w-20 shrink-0 rounded-2xl border border-stone-200/80 bg-stone-100 object-cover"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <h3 className="text-sm font-bold leading-snug text-stone-900">
                                  {prod.nombre}
                                </h3>
                                {prod.requiere_cocina && (
                                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-orange-200 bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-900">
                                    <Flame className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                    Cocina 23h
                                  </span>
                                )}
                              </div>

                              {prod.descripcion && (
                                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-stone-600">
                                  {prod.descripcion}
                                </p>
                              )}

                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <span className="font-mono text-sm font-extrabold text-stone-950 tabular-nums">
                                  {formatARS(prod.precio_base)}
                                </span>
                                {qty > 0 && available && (
                                  <span
                                    className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums ${theme.qtyBadge}`}
                                  >
                                    {qty} en pedido · {formatARS(prod.precio_base * qty)}
                                  </span>
                                )}
                                {!available && (
                                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-900">
                                    <Lock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                    {!local_abierto
                                      ? "Unidad cerrada"
                                      : "Cocina cerrada (>23:00)"}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Controles táctiles de cantidad (mín. 40x40px para dedo cómodo) */}
                          {available ? (
                            <div className="flex shrink-0 items-center gap-1.5">
                              {qty > 0 && (
                                <>
                                  <button
                                    type="button"
                                    aria-label={`Quitar uno de ${prod.nombre}`}
                                    onClick={() => updateCartItem(prod, unidad, -1)}
                                    className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-stone-300 bg-stone-50 text-stone-900 transition-colors hover:bg-stone-200 active:scale-95"
                                  >
                                    <Minus className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                  <span className="w-6 text-center font-mono text-sm font-extrabold text-stone-950 tabular-nums">
                                    {qty}
                                  </span>
                                </>
                              )}
                              <button
                                type="button"
                                aria-label={`Agregar ${prod.nombre}`}
                                onClick={() => updateCartItem(prod, unidad, 1)}
                                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl bg-amber-400 text-stone-950 shadow-sm transition-colors hover:bg-amber-300 active:scale-95"
                              >
                                <Plus className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-stone-300 bg-stone-200/80 px-2.5 text-[11px] font-bold text-stone-700">
                              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              Bloqueado
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Retorno rápido + indicador de flujo 3 pasos */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setView("catalog")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-bold text-stone-800 shadow-sm transition-colors hover:border-stone-400 hover:bg-stone-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Seguir sumando productos
              </button>

              <ol
                aria-label="Pasos del pedido"
                className="flex items-center gap-1.5 text-[11px] font-bold text-stone-600"
              >
                <li className="rounded-full bg-stone-900 px-2 py-0.5 text-amber-300">
                  1. Pedido
                </li>
                <li aria-hidden="true">·</li>
                <li className="rounded-full bg-stone-200 px-2 py-0.5 text-stone-800">
                  2. Envío
                </li>
                <li aria-hidden="true">·</li>
                <li className="rounded-full bg-stone-200 px-2 py-0.5 text-stone-800">
                  3. Pago
                </li>
              </ol>
            </div>

            <UnifiedCartSection
              items={cartItems}
              onUpdateQty={updateCartQtyByKey}
              onRemoveItem={removeCartItem}
              onClearCart={() => setCart({})}
            />

            <AddressZoneChecker
              direccion={direccion}
              referencias={referencias}
              lat={lat}
              lng={lng}
              geoResult={geoResult}
              loading={geoLoading}
              onDireccionChange={setDireccion}
              onReferenciasChange={setReferencias}
              onQuoteByAddress={handleQuoteByAddress}
              onSelectCoords={handleSelectMapCoords}
              onSelectQuickPerimeter={handleSelectQuickPerimeter}
            />

            <WhatsAppCheckout
              clienteNombre={clienteNombre}
              clienteWhatsapp={clienteWhatsapp}
              direccion={direccion}
              referencias={referencias}
              metodoPago={metodoPago}
              pagaCon={pagaCon}
              observaciones={observaciones}
              cartItems={cartItems}
              subtotal={subtotal}
              costoEnvio={costoEnvio}
              geoResult={geoResult}
              configPago={configPago}
              pedidoConfirmado={pedidoConfirmado}
              submitting={submitting}
              onClienteNombreChange={setClienteNombre}
              onClienteWhatsappChange={setClienteWhatsapp}
              onMetodoPagoChange={setMetodoPago}
              onPagaConChange={setPagaCon}
              onObservacionesChange={setObservaciones}
              onConfirmOrder={handleConfirmOrder}
            />
          </div>
        )}
      </main>

      {/* Footer discreto de la tienda móvil (2 líneas, contraste AA >= 4.5:1) */}
      <footer className="mt-8 flex min-h-16 flex-col items-center justify-center gap-1 border-t border-stone-200/90 py-3 text-center">
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-xs text-stone-600">
          <span>La Vienesa YA! · Saladillo, Buenos Aires</span>
          <span aria-hidden="true">·</span>
          <Link
            to="/operaciones"
            className="font-semibold text-stone-600 underline-offset-2 transition-colors hover:text-stone-950 hover:underline"
          >
            Acceso Operadores
          </Link>
        </div>
        <p className="text-[11px] font-medium text-stone-600">
          Matias Vidal - Desarrollo de Software
        </p>
      </footer>

      {/* Barra flotante móvil del Carrito Unificado */}
      {totalItemsCount > 0 && view === "catalog" && (
        <div className="lv-dark-surface fixed bottom-3 left-0 right-0 z-40 px-3 pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto max-w-lg">
            <button
              type="button"
              onClick={() => {
                setView("checkout");
                window.scrollTo({
                  top: 0,
                  behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                    ? "auto"
                    : "smooth",
                });
              }}
              className="animate-slide-up flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-amber-400/40 bg-[#171412] px-4 py-3.5 text-white shadow-2xl transition-colors hover:bg-stone-900 active:scale-[0.99]"
            >
              <div className="flex min-w-0 items-center gap-3 text-left">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400 font-mono text-sm font-black text-stone-950 tabular-nums">
                  {totalItemsCount}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-extrabold text-white sm:text-sm">
                    Ver carrito unificado
                  </p>
                  <p className="truncate text-[11px] text-stone-300">
                    {combinedUnitsCount}{" "}
                    {combinedUnitsCount === 1 ? "unidad" : "unidades"} · Envío{" "}
                    <span className="font-mono tabular-nums">{formatARS(costoEnvio)}</span>
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2 text-right">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                    Total est.
                  </p>
                  <p className="font-mono text-base font-extrabold text-white tabular-nums">
                    {formatARS(totalEstimado)}
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              </div>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
