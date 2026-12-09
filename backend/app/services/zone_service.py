import re
import unicodedata
from typing import Optional, Sequence

import httpx

from app.core.config import settings
from app.schemas.geo import GeoCheckResponse
from app.services.admin_service import get_system_config

_INITIAL_FEE_INSIDE = settings.DEFAULT_DELIVERY_FEE_INSIDE
_INITIAL_SURCHARGE_OUTSIDE = settings.DELIVERY_SURCHARGE_OUTSIDE

# Polígono urbano real de Saladillo (Buenos Aires) georreferenciado en OpenStreetMap,
# delimitado por las 4 arterias oficiales del trazado damero (~45°):
#   - Av. Juan Carlos Dellatorre (borde Noroeste)
#   - Tomás Lissalde (borde Noreste)
#   - Av. Máximo Ledesma / Camino 093-01 (borde Sureste)
#   - Carlos Arrospide (borde Suroeste)
# Formato de vértices para Ray-Casting: (lng, lat) en sentido horario cerrado.
SALADILLO_PERIMETER_POLYGON: list[tuple[float, float]] = [
    (-59.7688469, -35.6113860),  # Vértice Norte: Av. Juan Carlos Dellatorre x Tomás Lissalde
    (-59.7479673, -35.6268066),  # Vértice Este:  Tomás Lissalde x Av. Máximo Ledesma (Camino 093-01)
    (-59.7856663, -35.6609094),  # Vértice Sur:   Av. Máximo Ledesma x Carlos Arrospide
    (-59.8066137, -35.6455226),  # Vértice Oeste: Carlos Arrospide x Av. Juan Carlos Dellatorre
]


def get_saladillo_perimeter_latlng() -> list[list[float]]:
    """Retorna los vértices del perímetro en formato [lat, lng] para renderizar en Leaflet."""
    return [[lat, lng] for lng, lat in SALADILLO_PERIMETER_POLYGON]


SALADILLO_CENTER = (-35.6375, -59.7788)

# Diccionario local de calles, intersecciones y referencias de Saladillo, Buenos Aires.
# Formato: clave normalizada -> (lat, lng, etiqueta_normalizada, permite_altura_fuera)
SALADILLO_ADDRESS_DICTIONARY: dict[str, tuple[float, float, str, bool]] = {
    # --- Puntos clave y locales ---
    "moreno y mitre": (-35.6378, -59.7785, "Moreno y Mitre, Saladillo", False),
    "mitre y moreno": (-35.6378, -59.7785, "Moreno y Mitre, Saladillo", False),
    "ruta 205 y av pereyra": (-35.6475, -59.7910, "Ruta 205 y Av. Pereyra, Saladillo", False),
    "ruta 205 y pereyra": (-35.6475, -59.7910, "Ruta 205 y Av. Pereyra, Saladillo", False),
    "av pereyra y ruta 205": (-35.6475, -59.7910, "Ruta 205 y Av. Pereyra, Saladillo", False),
    "pereyra y ruta 205": (-35.6475, -59.7910, "Ruta 205 y Av. Pereyra, Saladillo", False),
    "shop shell": (-35.6475, -59.7910, "Shop Shell - Ruta 205 y Av. Pereyra, Saladillo", False),
    "san martin y rivadavia": (-35.6375, -59.7788, "Av. San Martín y Rivadavia, Saladillo", False),
    "plaza 25 de mayo": (-35.6376, -59.7786, "Plaza 25 de Mayo, Saladillo", False),
    "plaza principal": (-35.6376, -59.7786, "Plaza 25 de Mayo, Saladillo", False),
    "municipalidad": (-35.6374, -59.7782, "Municipalidad de Saladillo", False),
    "hospital posadas": (-35.6352, -59.7755, "Hospital Dr. Posadas, Saladillo", False),
    "terminal de omnibus": (-35.6410, -59.7845, "Terminal de Ómnibus, Saladillo", False),
    "terminal": (-35.6410, -59.7845, "Terminal de Ómnibus, Saladillo", False),
    "estacion ferrocarril": (-35.6345, -59.7820, "Estación Ferrocarril, Saladillo", False),
    # --- Zonas y referencias fuera del perímetro ---
    "zona quintas": (-35.6600, -59.8100, "Zona Quintas, Saladillo", False),
    "quintas": (-35.6600, -59.8100, "Zona Quintas, Saladillo", False),
    "barrio la loma": (-35.6560, -59.7980, "Barrio La Loma, Saladillo", False),
    "la loma": (-35.6560, -59.7980, "Barrio La Loma, Saladillo", False),
    "barrio apeadero": (-35.6120, -59.7850, "Barrio Apeadero, Saladillo", False),
    "apeadero": (-35.6120, -59.7850, "Barrio Apeadero, Saladillo", False),
    "parque industrial": (-35.6580, -59.8050, "Parque Industrial, Saladillo", False),
    "sociedad rural": (-35.6540, -59.7970, "Sociedad Rural de Saladillo", False),
    "aeroclub": (-35.6620, -59.8120, "Aeroclub Saladillo", False),
    "cementerio": (-35.6530, -59.7720, "Cementerio Municipal, Saladillo", False),
    "ruta nacional 205": (-35.6550, -59.8020, "Ruta Nacional 205, Saladillo", False),
    "ruta 205": (-35.6550, -59.8020, "Ruta Nacional 205, Saladillo", False),
    "rn 205": (-35.6550, -59.8020, "Ruta Nacional 205, Saladillo", False),
    "ruta 51": (-35.6100, -59.7450, "Ruta Provincial 51, Saladillo", False),
    "cazon": (-35.6650, -59.8150, "Cazón / Zona Rural, Saladillo", False),
    "del carril": (-35.6650, -59.8150, "Del Carril / Zona Rural, Saladillo", False),
    "polvaredas": (-35.6650, -59.8150, "Polvaredas / Zona Rural, Saladillo", False),
    "alvarez de toledo": (-35.6650, -59.8150, "Álvarez de Toledo / Zona Rural, Saladillo", False),
    "fuera del perimetro": (-35.6600, -59.8100, "Fuera del Perímetro Urbano, Saladillo", False),
    # --- Calles límite del perímetro (puntos medios reales sobre la traza OSM) ---
    "juan carlos dellatorre": (-35.6285, -59.7877, "Av. Juan Carlos Dellatorre, Saladillo", True),
    "dellatorre": (-35.6285, -59.7877, "Av. Juan Carlos Dellatorre, Saladillo", True),
    "carlos arrospide": (-35.6532, -59.7961, "Carlos Arrospide, Saladillo", True),
    "arrospide": (-35.6532, -59.7961, "Carlos Arrospide, Saladillo", True),
    "m ledesma": (-35.6439, -59.7668, "Av. Máximo Ledesma, Saladillo", True),
    "ledesma": (-35.6439, -59.7668, "Av. Máximo Ledesma, Saladillo", True),
    "tomas lissalde": (-35.6191, -59.7584, "Tomás Lissalde, Saladillo", True),
    "lissalde": (-35.6191, -59.7584, "Tomás Lissalde, Saladillo", True),
    # --- Calles urbanas principales ---
    "san martin": (-35.6375, -59.7788, "Av. San Martín, Saladillo", True),
    "rivadavia": (-35.6379, -59.7789, "Av. Rivadavia, Saladillo", True),
    "moreno": (-35.6392, -59.7811, "Av. Moreno, Saladillo", True),
    "belgrano": (-35.6382, -59.7795, "Belgrano, Saladillo", True),
    "mitre": (-35.6376, -59.7782, "Mitre, Saladillo", True),
    "sarmiento": (-35.6368, -59.7798, "Sarmiento, Saladillo", True),
    "sojo": (-35.6362, -59.7775, "Sojo, Saladillo", True),
    "alem": (-35.6395, -59.7770, "Alem, Saladillo", True),
    "almafuerte": (-35.6402, -59.7805, "Almafuerte, Saladillo", True),
    "25 de mayo": (-35.6369, -59.7786, "25 de Mayo, Saladillo", True),
    "9 de julio": (-35.6385, -59.7778, "9 de Julio, Saladillo", True),
    "roca": (-35.6398, -59.7792, "Roca, Saladillo", True),
    "hipolito yrigoyen": (-35.6360, -59.7790, "Hipólito Yrigoyen, Saladillo", True),
    "yrigoyen": (-35.6360, -59.7790, "Hipólito Yrigoyen, Saladillo", True),
    "taborda": (-35.6412, -59.7818, "Taborda, Saladillo", True),
    "emparanza": (-35.6408, -59.7772, "Emparanza, Saladillo", True),
    "bozan": (-35.6422, -59.7830, "Av. Bozán, Saladillo", True),
    "estrada": (-35.6350, -59.7770, "Estrada, Saladillo", True),
    "gallardo": (-35.6415, -59.7765, "Gallardo, Saladillo", True),
    "ibanez frocham": (-35.6335, -59.7795, "Av. Ibáñez Frocham, Saladillo", True),
    "frocham": (-35.6335, -59.7795, "Av. Ibáñez Frocham, Saladillo", True),
    "pereyra": (-35.6455, -59.7885, "Av. Pereyra, Saladillo", True),
    "alberdi": (-35.6388, -59.7825, "Alberdi, Saladillo", True),
    "cabral": (-35.6404, -59.7835, "Cabral, Saladillo", True),
    "rodriguez": (-35.6358, -59.7810, "Rodríguez, Saladillo", True),
}

_SORTED_DICTIONARY_KEYS = sorted(SALADILLO_ADDRESS_DICTIONARY.keys(), key=len, reverse=True)


def _normalize_text(value: str) -> str:
    """Normaliza tildes, abreviaturas comunes y espacios para comparar direcciones."""
    nfkd = unicodedata.normalize("NFKD", value)
    without_accents = "".join(ch for ch in nfkd if not unicodedata.combining(ch))
    cleaned = re.sub(r"[,.;:]+", " ", without_accents.lower())
    cleaned = re.sub(r"\b(avda|av)\b", "av", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def _extract_street_number(normalized_address: str) -> Optional[int]:
    """Extrae una posible altura numérica (excluyendo rutas 205/51 y fechas comunes)."""
    matches = re.findall(r"\b(\d{3,5})\b", normalized_address)
    for num_str in matches:
        num = int(num_str)
        if num not in (205, 51):
            return num
    return None


def geocode_with_nominatim(direccion: str) -> Optional[tuple[float, float, str]]:
    """
    Consulta opcional a Nominatim (OpenStreetMap) acotada a Saladillo, Buenos Aires.
    Retorna None ante cualquier error de red, timeout o resultado fuera de región.
    """
    query = f"{direccion.strip()}, Saladillo, Buenos Aires, Argentina"
    try:
        with httpx.Client(
            timeout=2.5,
            headers={"User-Agent": "LaVienesaYaDelivery/1.0"},
        ) as client:
            resp = client.get(
                "https://nominatim.openstreetmap.org/search",
                params={"q": query, "format": "json", "limit": 1},
            )
            resp.raise_for_status()
            data = resp.json()
            if not data:
                return None
            lat = float(data[0]["lat"])
            lng = float(data[0]["lon"])
            # Validar que esté dentro de la región aproximada de Saladillo
            if -35.9 <= lat <= -35.3 and -60.1 <= lng <= -59.4:
                display_name = str(data[0].get("display_name") or direccion.strip())
                return lat, lng, display_name
    except Exception:
        return None
    return None


def geocode_saladillo_address(
    direccion: str,
    use_nominatim: bool = True,
) -> tuple[float, float, str, str]:
    """
    Resuelve una dirección de Saladillo a (lat, lng, direccion_resuelta, fuente).
    Orden:
      1. Diccionario local de calles y referencias de Saladillo.
      2. Nominatim opcional (si está habilitado).
      3. Fallback seguro al centro urbano de Saladillo.
    """
    cleaned = direccion.strip()
    if not cleaned:
        raise ValueError("Debe ingresar una dirección o coordenadas válidas.")

    norm = _normalize_text(cleaned)
    altura = _extract_street_number(norm)

    for key in _SORTED_DICTIONARY_KEYS:
        if re.search(rf"\b{re.escape(key)}\b", norm):
            lat, lng, label, supports_outer_altura = SALADILLO_ADDRESS_DICTIONARY[key]
            # Si la altura supera la traza urbana estándar (>= 4500), se ubica fuera del perímetro
            if supports_outer_altura and altura is not None and altura >= 4500:
                return -35.6540, -59.7980, f"{label} (altura {altura})", "diccionario_saladillo"
            return lat, lng, f"{label}", "diccionario_saladillo"

    if use_nominatim and settings.NOMINATIM_ENABLED:
        nominatim_res = geocode_with_nominatim(cleaned)
        if nominatim_res is not None:
            lat, lng, label = nominatim_res
            return lat, lng, label, "nominatim"

    return (
        SALADILLO_CENTER[0],
        SALADILLO_CENTER[1],
        f"{cleaned} (Saladillo)",
        "fallback_saladillo",
    )


def point_in_polygon(
    lat: float,
    lng: float,
    polygon: Sequence[tuple[float, float]] = SALADILLO_PERIMETER_POLYGON,
) -> bool:
    """
    Algoritmo Ray-Casting para determinar si (lat, lng) cae dentro o en el borde del polígono.
    polygon usa pares (lng, lat).
    """
    n = len(polygon)
    if n < 3:
        return False

    inside = False
    p1x, p1y = polygon[0]
    for i in range(1, n + 1):
        p2x, p2y = polygon[i % n]
        # Chequeo inclusivo de borde horizontal/vertical
        if min(p1y, p2y) <= lat <= max(p1y, p2y):
            if lng <= max(p1x, p2x):
                if p1y != p2y:
                    xinters = (lat - p1y) * (p2x - p1x) / (p2y - p1y) + p1x
                else:
                    xinters = p1x
                if p1x == p2x or lng <= xinters:
                    inside = not inside
        p1x, p1y = p2x, p2y
    return inside


def evaluate_delivery_zone(
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    direccion: str = "",
    forzar_geocodificacion: bool = False,
    use_nominatim: bool = True,
) -> GeoCheckResponse:
    """
    Calcula automáticamente si la ubicación está dentro del perímetro de Saladillo
    y su tarifa de envío (aplicando DELIVERY_SURCHARGE_OUTSIDE fuera del perímetro).
    """
    if lat is not None and lng is not None and not forzar_geocodificacion:
        resolved_lat = lat
        resolved_lng = lng
        resolved_addr = direccion.strip() or f"{lat:.4f}, {lng:.4f}"
        fuente = "coordenadas_manuales"
    else:
        resolved_lat, resolved_lng, resolved_addr, fuente = geocode_saladillo_address(
            direccion=direccion,
            use_nominatim=use_nominatim,
        )

    if (
        settings.DEFAULT_DELIVERY_FEE_INSIDE != _INITIAL_FEE_INSIDE
        or settings.DELIVERY_SURCHARGE_OUTSIDE != _INITIAL_SURCHARGE_OUTSIDE
    ):
        fee_inside = round(settings.DEFAULT_DELIVERY_FEE_INSIDE, 2)
        surcharge_outside = round(settings.DELIVERY_SURCHARGE_OUTSIDE, 2)
        fee_outside = round(fee_inside + surcharge_outside, 2)
    else:
        sys_cfg = get_system_config()
        fee_inside = round(sys_cfg.tarifa_envio_dentro, 2)
        fee_outside = round(sys_cfg.tarifa_envio_fuera, 2)
        surcharge_outside = round(max(0.0, fee_outside - fee_inside), 2)

    inside = point_in_polygon(lat=resolved_lat, lng=resolved_lng)
    perimeter_latlng = get_saladillo_perimeter_latlng()
    if inside:
        return GeoCheckResponse(
            es_dentro_perimetro=True,
            zona_codigo="PERIMETRO_SALADILLO",
            zona_nombre="Dentro del Perímetro Urbano (Saladillo)",
            costo_envio=fee_inside,
            tarifa_estandar=fee_inside,
            recargo_fuera_perimetro=0.0,
            tiempo_estimado_min=30,
            detalle_perimetro=(
                "Perímetro: Juan Carlos Dellatorre, Carlos Arrospide, M. Ledesma y Tomás Lissalde."
            ),
            lat=resolved_lat,
            lng=resolved_lng,
            direccion_resuelta=resolved_addr,
            fuente_geocodificacion=fuente,
            perimetro_poligono=perimeter_latlng,
        )

    return GeoCheckResponse(
        es_dentro_perimetro=False,
        zona_codigo="FUERA_PERIMETRO",
        zona_nombre="Fuera del Perímetro Urbano (Saladillo)",
        costo_envio=fee_outside,
        tarifa_estandar=fee_inside,
        recargo_fuera_perimetro=surcharge_outside,
        tiempo_estimado_min=45,
        detalle_perimetro=(
            "Dirección fuera del cuadrante Dellatorre - Arrospide - M. Ledesma - Tomás Lissalde."
        ),
        lat=resolved_lat,
        lng=resolved_lng,
        direccion_resuelta=resolved_addr,
        fuente_geocodificacion=fuente,
        perimetro_poligono=perimeter_latlng,
    )
