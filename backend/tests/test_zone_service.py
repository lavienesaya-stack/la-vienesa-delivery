from unittest.mock import MagicMock, patch

import pytest

from app.core.config import settings
from app.services.zone_service import (
    SALADILLO_PERIMETER_POLYGON,
    evaluate_delivery_zone,
    get_saladillo_perimeter_latlng,
)


def test_inside_saladillo_perimeter():
    # Centro de Saladillo (Av. San Martín y Rivadavia aprox.)
    res = evaluate_delivery_zone(lat=-35.6375, lng=-59.7788)
    assert res.es_dentro_perimetro is True
    assert res.zona_codigo == "PERIMETRO_SALADILLO"
    assert res.costo_envio == 1500.0
    assert res.tarifa_estandar == 1500.0
    assert res.recargo_fuera_perimetro == 0.0
    assert res.fuente_geocodificacion == "coordenadas_manuales"
    assert res.perimetro_poligono == get_saladillo_perimeter_latlng()
    assert len(res.perimetro_poligono) == len(SALADILLO_PERIMETER_POLYGON)


@pytest.mark.parametrize(
    "label,lat,lng",
    [
        ("Centro Plaza 25 de Mayo", -35.6376, -59.7786),
        ("Restobar Moreno y Mitre", -35.6378, -59.7785),
        ("Panaderia Av. Moreno 3100", -35.6392, -59.7811),
        ("Shop Shell Ruta 205 y Pereyra", -35.6475, -59.7910),
        ("Sector Norte interno (cerca de Dellatorre y Lissalde)", -35.6220, -59.7700),
        ("Sector Este interno (cerca de Ledesma y Lissalde)", -35.6320, -59.7600),
    ],
)
def test_real_points_inside_saladillo_polygon(label: str, lat: float, lng: float):
    res = evaluate_delivery_zone(lat=lat, lng=lng)
    assert res.es_dentro_perimetro is True, f"Se esperaba DENTRO para {label}"
    assert res.zona_codigo == "PERIMETRO_SALADILLO"


@pytest.mark.parametrize(
    "borde,lat,lng",
    [
        ("Afuera borde Noroeste (más allá de Av. Juan Carlos Dellatorre)", -35.6200, -59.7950),
        ("Afuera borde Noreste (más allá de Tomás Lissalde)", -35.6120, -59.7500),
        ("Afuera borde Sureste (más allá de Av. Máximo Ledesma)", -35.6500, -59.7600),
        ("Afuera borde Suroeste (más allá de Carlos Arrospide)", -35.6600, -59.8050),
    ],
)
def test_outside_each_of_four_saladillo_borders(borde: str, lat: float, lng: float):
    res = evaluate_delivery_zone(lat=lat, lng=lng)
    assert res.es_dentro_perimetro is False, f"Se esperaba FUERA para {borde}"
    assert res.zona_codigo == "FUERA_PERIMETRO"
    assert res.recargo_fuera_perimetro == 1000.0
    assert res.costo_envio == 2500.0


def test_explicit_pin_coords_not_overwritten_by_text_address():
    """
    Si el cliente escribe una calle céntrica pero arrastra el pin afuera de Arrospide,
    Ray-Casting debe evaluar las coordenadas exactas del pin sin pisarlas con geocodificación.
    """
    res = evaluate_delivery_zone(
        lat=-35.6620,
        lng=-59.8020,
        direccion="Av. Rivadavia 2850, Saladillo",
        forzar_geocodificacion=False,
    )
    assert res.fuente_geocodificacion == "coordenadas_manuales"
    assert res.lat == -35.6620
    assert res.lng == -59.8020
    assert res.es_dentro_perimetro is False
    assert res.costo_envio == 2500.0


def test_outside_saladillo_perimeter():
    # Zona quintas / fuera del cuadrante Dellatorre - Arrospide - M. Ledesma - Tomás Lissalde
    res = evaluate_delivery_zone(lat=-35.6600, lng=-59.8100)
    assert res.es_dentro_perimetro is False
    assert res.zona_codigo == "FUERA_PERIMETRO"
    assert res.costo_envio == 2500.0
    assert res.recargo_fuera_perimetro == 1000.0


def test_geocode_saladillo_dictionary_inside_and_outside():
    res_in = evaluate_delivery_zone(direccion="Av. Moreno 3100, Saladillo", use_nominatim=False)
    assert res_in.es_dentro_perimetro is True
    assert res_in.costo_envio == 1500.0
    assert res_in.fuente_geocodificacion == "diccionario_saladillo"

    res_shell = evaluate_delivery_zone(direccion="Ruta 205 y Av. Pereyra", use_nominatim=False)
    assert res_shell.es_dentro_perimetro is True
    assert res_shell.fuente_geocodificacion == "diccionario_saladillo"

    res_out = evaluate_delivery_zone(direccion="Barrio La Loma, Saladillo", use_nominatim=False)
    assert res_out.es_dentro_perimetro is False
    assert res_out.costo_envio == 2500.0
    assert res_out.fuente_geocodificacion == "diccionario_saladillo"

    res_altura_out = evaluate_delivery_zone(direccion="Av. Moreno 4800", use_nominatim=False)
    assert res_altura_out.es_dentro_perimetro is False
    assert res_altura_out.costo_envio == 2500.0


def test_delivery_surcharge_outside_is_configurable(monkeypatch):
    monkeypatch.setattr(settings, "DEFAULT_DELIVERY_FEE_INSIDE", 1800.0)
    monkeypatch.setattr(settings, "DELIVERY_SURCHARGE_OUTSIDE", 1200.0)
    res = evaluate_delivery_zone(lat=-35.6600, lng=-59.8100)
    assert res.es_dentro_perimetro is False
    assert res.recargo_fuera_perimetro == 1200.0
    assert res.costo_envio == 3000.0


def test_nominatim_geocoding_and_safe_fallback():
    mock_resp = MagicMock()
    mock_resp.json.return_value = [
        {"lat": "-35.6610", "lon": "-59.8090", "display_name": "Calle X, Saladillo"}
    ]
    mock_resp.raise_for_status.return_value = None

    mock_client = MagicMock()
    mock_client.__enter__.return_value.get.return_value = mock_resp

    with patch("app.services.zone_service.httpx.Client", return_value=mock_client):
        res = evaluate_delivery_zone(direccion="Calle Inexistente 123")
        assert res.fuente_geocodificacion == "nominatim"
        assert res.es_dentro_perimetro is False

    # Fallback seguro cuando Nominatim falla por red/timeout
    with patch("app.services.zone_service.httpx.Client", side_effect=RuntimeError("timeout")):
        res_fb = evaluate_delivery_zone(direccion="Calle Inexistente 123")
        assert res_fb.fuente_geocodificacion == "fallback_saladillo"
        assert res_fb.es_dentro_perimetro is True
        assert res_fb.costo_envio == settings.DEFAULT_DELIVERY_FEE_INSIDE
