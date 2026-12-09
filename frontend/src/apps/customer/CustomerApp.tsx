import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Croissant,
  Flame,
  Fuel,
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
    pillActive: string;
    accentBadge: string;
    cardHighlight: string;
  }
> = {
  SHOP_SHELL: {
    headerBg: "bg-gradient-to-r from-amber-50 to-red-50/70 border-amber-200",
    pillActive: "bg-red-700 text-white border-red-700",
    accentBadge: "bg-amber-200/80 text-red-900",
    cardHighlight: "border-amber-500 ring-1 ring-amber-400/50",
  },
  PANADERIA_PASTELERIA: {
    headerBg: "bg-gradient-to-r from-orange-50 to-amber-50/70 border-orange-200",
    pillActive: "bg-amber-700 text-white border-amber-700",
    accentBadge: "bg-orange-200/70 text-orange-950",
    cardHighlight: "border-orange-500 ring-1 ring-orange-400/50",
  },
  RESTOBAR: {
    headerBg: "bg-gradient-to-r from-stone-900 to-stone-800 border-stone-800 text-white",
    pillActive: "bg-stone-900 text-amber-300 border-stone-900",
    accentBadge: "bg-amber-400/20 text-amber-300",
    cardHighlight: "border-stone-900 ring-1 ring-stone-800/30",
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

  // Carga inicial de locales, horarios, catálogo, config de pago y cotización base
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
      // Respaldo operativo inmediato si no hubiera conexión a la API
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
      // Si hay productos con cocina del Restobar, priorizamos esa unidad como origen principal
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
    <div className="mx-auto min-h-screen max-w-md px-3 pb-28 pt-3">
      {/* Cabecera Hero Mobile-First */}
      <header className="rounded-3xl bg-stone-950 p-4 text-white shadow-lg">
        <div className="w-full">
          <img
            src="/logo-lavienesa.png"
            alt="La Vienesa YA!"
            className="h-auto w-full object-contain"
          />
        </div>

        {/* Estado en vivo compacto de las 3 unidades */}
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {units.map((u) => {
            const abierto = u.estadoHorario.local_abierto;
            const cocinaOff =
              abierto && u.corteCocinaHHMM && !u.estadoHorario.cocina_habilitada;

            return (
              <button
                key={u.codigo}
                type="button"
                onClick={() => {
                  setView("catalog");
                  setUnitFilter(u.codigo);
                }}
                className="rounded-2xl border border-stone-800 bg-stone-900/90 px-2 py-2 text-left transition hover:border-amber-500/60"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[11px] font-bold text-white">
                    {u.codigo === "PANADERIA_PASTELERIA"
                      ? "Panadería"
                      : u.nombre}
                  </span>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      !abierto
                        ? "bg-red-500"
                        : cocinaOff
                          ? "bg-amber-400"
                          : "bg-emerald-400"
                    }`}
                  />
                </div>
                <p className="mt-0.5 truncate text-[10px] text-stone-400">
                  {!abierto
                    ? "Cerrado"
                    : cocinaOff
                      ? "Sin cocina (>23h)"
                      : u.horarioTexto}
                </p>
              </button>
            );
          })}
        </div>

        {/* Navegador Catálogo vs Mi Pedido Unificado */}
        <div className="mt-3 grid grid-cols-2 gap-2 rounded-2xl bg-stone-900 p-1">
          <button
            type="button"
            onClick={() => setView("catalog")}
            className={`rounded-xl py-2 text-xs font-bold transition ${
              view === "catalog"
                ? "bg-amber-500 text-stone-950 shadow"
                : "text-stone-300 hover:text-white"
            }`}
          >
            Catálogo (3 unidades)
          </button>
          <button
            type="button"
            onClick={() => setView("checkout")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
              view === "checkout"
                ? "bg-amber-500 text-stone-950 shadow"
                : "text-stone-300 hover:text-white"
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            Mi Pedido ({totalItemsCount})
          </button>
        </div>
      </header>

      {errorMsg && (
        <div className="mt-3 flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {view === "catalog" ? (
        <div className="mt-4 space-y-5">
          {/* Filtro horizontal de unidades */}
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            {units.map((u) => (
              <button
                key={u.codigo}
                type="button"
                onClick={() =>
                  setUnitFilter((prev) => (prev === u.codigo ? "ALL" : u.codigo))
                }
                className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
                  unitFilter === u.codigo
                    ? UNIT_THEME[u.codigo].pillActive
                    : "border-stone-300 bg-white text-stone-700"
                }`}
              >
                {u.nombre}
              </button>
            ))}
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
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl ${
                          isDarkHeader
                            ? "bg-amber-500 text-stone-950"
                            : "bg-white text-stone-900 shadow-sm"
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <div>
                        <h2
                          className={`font-display text-lg font-bold leading-tight ${
                            isDarkHeader ? "text-white" : "text-stone-900"
                          }`}
                        >
                          {unidad.nombre}
                        </h2>
                        <p
                          className={`mt-0.5 flex items-center gap-1 text-xs ${
                            isDarkHeader ? "text-stone-300" : "text-stone-600"
                          }`}
                        >
                          <MapPin className="h-3 w-3 shrink-0" />
                          {unidad.ubicacion}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 font-mono text-[10px] font-bold ${theme.accentBadge}`}
                    >
                      {unidad.horarioTexto}
                    </span>
                  </div>

                  {/* Badge en vivo de horario / corte cocina 23:00 */}
                  <div
                    className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2 text-xs font-semibold ${
                      !local_abierto
                        ? "bg-red-100 text-red-900"
                        : !cocina_habilitada
                          ? "bg-amber-100 text-amber-950"
                          : "bg-emerald-100 text-emerald-950"
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          !local_abierto
                            ? "bg-red-600"
                            : !cocina_habilitada
                              ? "bg-amber-600"
                              : "bg-emerald-600"
                        }`}
                      />
                      {mensaje}
                    </span>
                    {unidad.corteCocinaTexto && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-stone-800">
                        <Flame className="h-3 w-3 text-orange-600" />
                        {unidad.corteCocinaTexto}
                      </span>
                    )}
                  </div>
                </div>

                {/* Productos de la unidad */}
                <div className="space-y-2">
                  {unidad.productos.map((prod) => {
                    const key = makeCartKey(unidad.codigo, prod.id);
                    const qty = cart[key]?.cantidad || 0;
                    const available = prod.disponible_ahora;

                    return (
                      <article
                        key={key}
                        className={`flex items-center justify-between gap-3 rounded-2xl border bg-white p-3.5 shadow-sm transition ${
                          !available
                            ? "border-stone-200 bg-stone-100/80 opacity-65"
                            : qty > 0
                              ? theme.cardHighlight
                              : "border-stone-200"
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
                              className="h-20 w-20 shrink-0 rounded-2xl border border-stone-100 object-cover"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="text-sm font-bold text-stone-900">
                                {prod.nombre}
                              </h3>
                              {prod.requiere_cocina && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800">
                                  <Flame className="h-2.5 w-2.5" />
                                  Cocina 23h
                                </span>
                              )}
                            </div>

                            <p className="mt-0.5 text-xs leading-snug text-stone-500">
                              {prod.descripcion}
                            </p>

                            <div className="mt-2 flex items-center gap-2">
                              <span className="font-mono text-sm font-extrabold text-stone-900">
                                {formatARS(prod.precio_base)}
                              </span>
                              {!available && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                  <Lock className="h-2.5 w-2.5" />
                                  {!local_abierto
                                    ? "Unidad cerrada"
                                    : "Cocina cerrada (>23:00)"}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Controles táctiles de cantidad */}
                        {available ? (
                          <div className="flex shrink-0 items-center gap-1.5">
                            {qty > 0 && (
                              <>
                                <button
                                  type="button"
                                  aria-label={`Quitar uno de ${prod.nombre}`}
                                  onClick={() => updateCartItem(prod, unidad, -1)}
                                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-stone-300 bg-stone-50 text-stone-800 active:scale-95"
                                >
                                  <Minus className="h-4 w-4" />
                                </button>
                                <span className="w-5 text-center font-mono text-sm font-extrabold text-stone-900">
                                  {qty}
                                </span>
                              </>
                            )}
                            <button
                              type="button"
                              aria-label={`Agregar ${prod.nombre}`}
                              onClick={() => updateCartItem(prod, unidad, 1)}
                              className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-stone-950 shadow-sm transition hover:bg-amber-400 active:scale-95"
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex h-9 shrink-0 items-center gap-1 rounded-xl border border-stone-300 bg-stone-200/80 px-2.5 text-[11px] font-bold text-stone-500">
                            <Lock className="h-3.5 w-3.5" />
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
        <div className="mt-4 space-y-4">
          <button
            type="button"
            onClick={() => setView("catalog")}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-stone-700 hover:text-stone-950"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Seguir sumando productos de las 3 unidades
          </button>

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

      {/* Footer discreto de la tienda móvil (2 líneas, altura fija) */}
      <footer className="mt-8 flex h-16 flex-col items-center justify-center gap-1 border-t border-stone-200 text-center">
        <div className="flex items-center justify-center gap-2 text-[11px] text-stone-400">
          <span>La Vienesa YA! • Saladillo, Buenos Aires</span>
          <span>•</span>
          <Link
            to="/operaciones"
            className="font-medium text-stone-400 underline-offset-2 transition hover:text-stone-600 hover:underline"
          >
            Acceso Operadores
          </Link>
        </div>
        <p className="text-[11px] font-medium text-stone-400">
          Matias Vidal - Desarrollo de Software
        </p>
      </footer>

      {/* Barra flotante móvil del Carrito Unificado */}
      {totalItemsCount > 0 && view === "catalog" && (
        <div className="fixed bottom-3 left-0 right-0 z-40 px-3">
          <div className="mx-auto max-w-md">
            <button
              type="button"
              onClick={() => {
                setView("checkout");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="animate-slide-up flex w-full items-center justify-between rounded-2xl bg-stone-950 px-4 py-3.5 text-white shadow-2xl ring-1 ring-amber-400/40 transition hover:bg-stone-900 active:scale-[0.99]"
            >
              <div className="flex items-center gap-3 text-left">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 font-mono text-sm font-extrabold text-stone-950">
                  {totalItemsCount}
                </span>
                <div>
                  <p className="text-xs font-extrabold text-white">
                    Ver carrito unificado
                  </p>
                  <p className="text-[11px] text-stone-300">
                    {combinedUnitsCount}{" "}
                    {combinedUnitsCount === 1 ? "unidad" : "unidades"} • Envío{" "}
                    {formatARS(costoEnvio)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-right">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-amber-300">
                    Total est.
                  </p>
                  <p className="font-mono text-base font-extrabold text-white">
                    {formatARS(totalEstimado)}
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 text-amber-400" />
              </div>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
