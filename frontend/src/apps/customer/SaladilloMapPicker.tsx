import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { SALADILLO_PERIMETER_LATLNG } from "./saladilloPerimeter";

interface SaladilloMapPickerProps {
  lat: number;
  lng: number;
  isInsidePerimeter: boolean | null;
  polygon?: Array<[number, number]>;
  onSelectCoords: (lat: number, lng: number) => void;
}

function createPinIcon(isInside: boolean | null): L.DivIcon {
  const fill =
    isInside === true ? "#047857" : isInside === false ? "#b45309" : "#171412";
  const ring =
    isInside === true ? "#a7f3d0" : isInside === false ? "#fde68a" : "#fbbf24";

  return L.divIcon({
    className: "lavienesa-map-pin",
    html: `
      <div style="position:relative;width:32px;height:40px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.35));">
        <svg viewBox="0 0 32 40" width="32" height="40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <path d="M16 1C7.716 1 1 7.716 1 16c0 10.5 15 23 15 23s15-12.5 15-23C31 7.716 24.284 1 16 1z" fill="${fill}" stroke="#ffffff" stroke-width="2"/>
          <circle cx="16" cy="15.5" r="5.5" fill="${ring}" stroke="#ffffff" stroke-width="1.5"/>
        </svg>
      </div>
    `,
    iconSize: [32, 40],
    iconAnchor: [16, 39],
  });
}

export function SaladilloMapPicker({
  lat,
  lng,
  isInsidePerimeter,
  polygon,
  onSelectCoords,
}: SaladilloMapPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const polygonLayerRef = useRef<L.Polygon | null>(null);

  const onSelectCoordsRef = useRef(onSelectCoords);
  onSelectCoordsRef.current = onSelectCoords;

  const activePolygon =
    polygon && polygon.length >= 3 ? polygon : SALADILLO_PERIMETER_LATLNG;

  // Inicialización del mapa Leaflet (una sola instancia limpia por montaje)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center: [lat, lng],
      zoom: 14,
      zoomControl: true,
      attributionControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 19,
    }).addTo(map);

    const polyLayer = L.polygon(activePolygon, {
      color: "#047857",
      weight: 2.5,
      opacity: 0.9,
      fillColor: "#10b981",
      fillOpacity: 0.14,
      dashArray: "6 4",
    })
      .addTo(map)
      .bindTooltip("Perímetro base (Dellatorre · Lissalde · Ledesma · Arrospide)", {
        sticky: true,
        direction: "top",
      });

    const marker = L.marker([lat, lng], {
      draggable: true,
      icon: createPinIcon(isInsidePerimeter),
    }).addTo(map);

    marker.on("dragend", () => {
      const pos = marker.getLatLng();
      onSelectCoordsRef.current(
        Number(pos.lat.toFixed(6)),
        Number(pos.lng.toFixed(6))
      );
    });

    map.on("click", (e: L.LeafletMouseEvent) => {
      const nextLat = Number(e.latlng.lat.toFixed(6));
      const nextLng = Number(e.latlng.lng.toFixed(6));
      marker.setLatLng([nextLat, nextLng]);
      onSelectCoordsRef.current(nextLat, nextLng);
    });

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 120);

    mapRef.current = map;
    markerRef.current = marker;
    polygonLayerRef.current = polyLayer;

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      polygonLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sincronizar polígono si llega actualizado desde el backend
  useEffect(() => {
    if (polygonLayerRef.current && activePolygon.length >= 3) {
      polygonLayerRef.current.setLatLngs(activePolygon);
    }
  }, [activePolygon]);

  // Sincronizar color del pin según estado dentro/fuera
  useEffect(() => {
    if (markerRef.current) {
      markerRef.current.setIcon(createPinIcon(isInsidePerimeter));
    }
  }, [isInsidePerimeter]);

  // Mover marcador y centrar suavemente respetando prefers-reduced-motion
  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;

    const current = marker.getLatLng();
    const movedSignificantly =
      Math.abs(current.lat - lat) > 0.00001 || Math.abs(current.lng - lng) > 0.00001;

    if (movedSignificantly) {
      marker.setLatLng([lat, lng]);
    }
    const center = map.getCenter();
    const needsPan =
      Math.abs(center.lat - lat) > 0.0002 || Math.abs(center.lng - lng) > 0.0002;
    if (needsPan) {
      const prefersReducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (prefersReducedMotion) {
        map.setView([lat, lng], Math.max(map.getZoom(), 14), { animate: false });
      } else {
        map.flyTo([lat, lng], Math.max(map.getZoom(), 14), { duration: 0.4 });
      }
    }
  }, [lat, lng]);

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Mapa interactivo del perímetro de envío en Saladillo"
      className="h-60 w-full overflow-hidden rounded-2xl border border-stone-300 bg-stone-100"
      style={{ zIndex: 1 }}
    />
  );
}
