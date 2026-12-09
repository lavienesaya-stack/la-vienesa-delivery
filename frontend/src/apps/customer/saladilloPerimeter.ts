/**
 * Polígono urbano real de Saladillo (Buenos Aires) georreferenciado en OpenStreetMap,
 * sincronizado con backend/app/services/zone_service.py (SALADILLO_PERIMETER_POLYGON).
 * Formato [lat, lng] en sentido horario para Leaflet.
 *
 * Vértices:
 *   1. Norte: Av. Juan Carlos Dellatorre × Tomás Lissalde
 *   2. Este:  Tomás Lissalde × Av. Máximo Ledesma (Camino 093-01)
 *   3. Sur:   Av. Máximo Ledesma × Carlos Arrospide
 *   4. Oeste: Carlos Arrospide × Av. Juan Carlos Dellatorre
 */
export const SALADILLO_PERIMETER_LATLNG: Array<[number, number]> = [
  [-35.611386, -59.7688469],
  [-35.6268066, -59.7479673],
  [-35.6609094, -59.7856663],
  [-35.6455226, -59.8066137],
];

export const SALADILLO_CENTER_LATLNG: [number, number] = [-35.6375, -59.7788];

/**
 * Ray-Casting local (usado únicamente como fallback offline si no responde la API).
 * polygon usa pares [lat, lng].
 */
export function pointInSaladilloPerimeter(
  lat: number,
  lng: number,
  polygon: Array<[number, number]> = SALADILLO_PERIMETER_LATLNG
): boolean {
  const n = polygon.length;
  if (n < 3) return false;

  let inside = false;
  let [p1y, p1x] = polygon[0];
  for (let i = 1; i <= n; i += 1) {
    const [p2y, p2x] = polygon[i % n];
    if (Math.min(p1y, p2y) <= lat && lat <= Math.max(p1y, p2y)) {
      if (lng <= Math.max(p1x, p2x)) {
        const xinters =
          p1y !== p2y ? ((lat - p1y) * (p2x - p1x)) / (p2y - p1y) + p1x : p1x;
        if (p1x === p2x || lng <= xinters) {
          inside = !inside;
        }
      }
    }
    p1y = p2y;
    p1x = p2x;
  }
  return inside;
}
