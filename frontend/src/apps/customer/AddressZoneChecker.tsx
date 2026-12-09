import { Suspense, lazy, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation,
  Search,
} from "lucide-react";
import type { GeoCheckResponse } from "../../types/domain";
import { formatARS } from "../../lib/api";
import { ChunkErrorBoundary } from "../../components/ChunkErrorBoundary";

const SaladilloMapPicker = lazy(() =>
  import("./SaladilloMapPicker").then((m) => ({ default: m.SaladilloMapPicker }))
);

interface Props {
  direccion: string;
  referencias: string;
  lat: number;
  lng: number;
  geoResult: GeoCheckResponse | null;
  loading: boolean;
  onDireccionChange: (val: string) => void;
  onReferenciasChange: (val: string) => void;
  onQuoteByAddress: () => void;
  onSelectCoords: (lat: number, lng: number, sourceLabel?: string) => void;
  onSelectQuickPerimeter: (mode: "dentro" | "fuera") => void;
}

const TARIFA_ESTANDAR_FALLBACK = 1500;

export function AddressZoneChecker({
  direccion,
  referencias,
  lat,
  lng,
  geoResult,
  loading,
  onDireccionChange,
  onReferenciasChange,
  onQuoteByAddress,
  onSelectCoords,
  onSelectQuickPerimeter,
}: Props) {
  const [showMap, setShowMap] = useState(true);
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const tarifaEstandar = geoResult?.tarifa_estandar ?? TARIFA_ESTANDAR_FALLBACK;
  const tarifaFuera =
    geoResult && !geoResult.es_dentro_perimetro
      ? geoResult.costo_envio
      : tarifaEstandar + (geoResult?.recargo_fuera_perimetro ?? 1000);
  const recargo = Math.max(0, tarifaFuera - tarifaEstandar);

  const handleUseMyLocation = () => {
    setGpsError(null);
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setGpsError("Tu navegador no soporta geolocalización. Mové el pin en el mapa.");
      return;
    }

    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocatingGps(false);
        const gpsLat = Number(position.coords.latitude.toFixed(6));
        const gpsLng = Number(position.coords.longitude.toFixed(6));
        setShowMap(true);
        onSelectCoords(gpsLat, gpsLng, "Ubicación GPS del dispositivo");
      },
      (err) => {
        setLocatingGps(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError("Permiso de ubicación denegado. Podés arrastrar el pin en el mapa.");
        } else if (err.code === err.TIMEOUT) {
          setGpsError("Tiempo agotado al obtener GPS. Intentá de nuevo o mové el pin.");
        } else {
          setGpsError("No pudimos obtener tu ubicación actual. Ajustá el pin en el mapa.");
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 9000,
        maximumAge: 30_000,
      }
    );
  };

  return (
    <section className="rounded-3xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
            <MapPin className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-stone-900">
              Dirección y Envío en Saladillo
            </h2>
            <p className="text-[11px] text-stone-500">
              Perímetro base: Dellatorre · Lissalde · M. Ledesma · Arrospide
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div>
          <label className="mb-1 block text-xs font-semibold text-stone-700">
            Calle y altura en Saladillo
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={direccion}
              onChange={(e) => onDireccionChange(e.target.value)}
              placeholder="Ej: Av. Rivadavia 2850, Saladillo"
              className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-stone-50/50 px-3 py-2.5 text-sm focus:border-amber-600 focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              onClick={onQuoteByAddress}
              disabled={loading || direccion.trim().length < 3}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-stone-900 px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-stone-800 active:scale-[0.98] disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" />
              {loading ? "Cotizando..." : "Cotizar"}
            </button>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-stone-700">
            Referencias para la moto (opcional)
          </label>
          <input
            type="text"
            value={referencias}
            onChange={(e) => onReferenciasChange(e.target.value)}
            placeholder="Ej: Portón negro, casa esquina, timbre 2"
            className="w-full rounded-xl border border-stone-300 bg-stone-50/50 px-3 py-2 text-sm focus:border-amber-600 focus:bg-white focus:outline-none"
          />
        </div>

        {/* Mapa interactivo Leaflet (carga diferida) + GPS */}
        <div className="rounded-2xl border border-stone-200 bg-stone-50/80 p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowMap((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-stone-800 hover:text-amber-700"
            >
              <MapIcon className="h-3.5 w-3.5 text-amber-700" />
              {showMap ? "Ocultar mapa interactivo" : "Abrir mapa y ajustar pin"}
            </button>

            <button
              type="button"
              onClick={handleUseMyLocation}
              disabled={locatingGps || loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-stone-800 shadow-sm transition hover:border-amber-500 hover:bg-amber-50 active:scale-[0.98] disabled:opacity-50"
            >
              {locatingGps ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-600" />
              ) : (
                <Crosshair className="h-3.5 w-3.5 text-amber-700" />
              )}
              {locatingGps ? "Ubicando..." : "Usar mi ubicación actual"}
            </button>
          </div>

          {gpsError && (
            <p className="mb-2 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-900">
              {gpsError}
            </p>
          )}

          {showMap && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                <span className="text-stone-600">
                  Tocá el mapa o arrastrá el pin hasta tu puerta:
                </span>
                {geoResult && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                      geoResult.es_dentro_perimetro
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-900"
                    }`}
                  >
                    {geoResult.es_dentro_perimetro
                      ? "Dentro del perímetro base"
                      : "Fuera de perímetro · con recargo"}
                  </span>
                )}
              </div>

              <ChunkErrorBoundary contextLabel="el mapa de Saladillo" compact>
                <Suspense
                  fallback={
                    <div className="flex h-60 w-full flex-col items-center justify-center gap-2 rounded-2xl border border-stone-200 bg-white text-xs font-semibold text-stone-500">
                      <Loader2 className="h-5 w-5 animate-spin text-amber-500" />
                      Cargando mapa de Saladillo...
                    </div>
                  }
                >
                  <SaladilloMapPicker
                    lat={lat}
                    lng={lng}
                    isInsidePerimeter={
                      geoResult ? geoResult.es_dentro_perimetro : null
                    }
                    polygon={geoResult?.perimetro_poligono}
                    onSelectCoords={(nextLat, nextLng) =>
                      onSelectCoords(nextLat, nextLng, "Pin ajustado en mapa")
                    }
                  />
                </Suspense>
              </ChunkErrorBoundary>

              <div className="flex items-center justify-between text-[10px] text-stone-500">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm border border-emerald-600 bg-emerald-500/20" />
                  Zona punteada verde: tarifa base ({formatARS(tarifaEstandar)})
                </span>
                <span className="font-mono text-stone-400">
                  {lat.toFixed(5)}, {lng.toFixed(5)}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Selector rápido de respaldo dentro / fuera de perímetro */}
        <div className="rounded-2xl border border-stone-200 bg-stone-50 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-stone-600">
              <Navigation className="h-3.5 w-3.5 text-amber-700" />
              Selector rápido de respaldo (Saladillo)
            </span>
            <span className="font-mono text-[10px] text-stone-400">
              {lat.toFixed(4)}, {lng.toFixed(4)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => onSelectQuickPerimeter("dentro")}
              className={`rounded-xl border p-2.5 text-left transition active:scale-[0.98] ${
                geoResult?.es_dentro_perimetro === true
                  ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600"
                  : "border-stone-200 bg-white hover:border-emerald-400"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-stone-900">Dentro perímetro</span>
                <span className="font-mono text-xs font-bold text-emerald-700">
                  {formatARS(tarifaEstandar)}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-stone-500">Tarifa estándar urbana</p>
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => onSelectQuickPerimeter("fuera")}
              className={`rounded-xl border p-2.5 text-left transition active:scale-[0.98] ${
                geoResult?.es_dentro_perimetro === false
                  ? "border-amber-600 bg-amber-50 ring-1 ring-amber-600"
                  : "border-stone-200 bg-white hover:border-amber-400"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-stone-900">Fuera perímetro</span>
                <span className="font-mono text-xs font-bold text-amber-800">
                  {formatARS(tarifaFuera)}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-stone-500">
                +{formatARS(recargo)} recargo zona
              </p>
            </button>
          </div>
        </div>

        {/* Resultado de cotización */}
        {geoResult && (
          <div
            className={`rounded-2xl border p-3.5 text-sm ${
              geoResult.es_dentro_perimetro
                ? "border-emerald-200 bg-emerald-50/90 text-emerald-950"
                : "border-amber-300 bg-amber-50/90 text-amber-950"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                {geoResult.es_dentro_perimetro ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                )}
                <div>
                  <p className="text-xs font-extrabold uppercase tracking-wide">
                    {geoResult.es_dentro_perimetro
                      ? "Tarifa estándar • Dentro del perímetro"
                      : "Recargo fuera de perímetro aplicado"}
                  </p>
                  <p className="mt-0.5 text-xs font-medium opacity-90">
                    {geoResult.zona_nombre}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <span className="font-mono text-base font-extrabold">
                  {formatARS(geoResult.costo_envio)}
                </span>
                <p className="text-[10px] font-semibold opacity-75">
                  ~{geoResult.tiempo_estimado_min} min
                </p>
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-black/10 pt-2 text-[11px]">
              <div className="flex justify-between rounded-lg bg-white/70 px-2 py-1">
                <span>Tarifa estándar:</span>
                <strong className="font-mono">{formatARS(tarifaEstandar)}</strong>
              </div>
              <div className="flex justify-between rounded-lg bg-white/70 px-2 py-1">
                <span>Recargo fuera perím.:</span>
                <strong className="font-mono">
                  {geoResult.es_dentro_perimetro ? "$0" : `+${formatARS(recargo)}`}
                </strong>
              </div>
            </div>

            <p className="mt-2 text-[11px] opacity-80">
              {geoResult.detalle_perimetro}
              {geoResult.fuente_geocodificacion
                ? ` • Ubicación: ${geoResult.fuente_geocodificacion}`
                : ""}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
