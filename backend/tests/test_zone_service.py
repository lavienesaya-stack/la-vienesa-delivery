from unittest.mock import MagicMock, patch

from app.core.config import settings
from app.services.zone_service import evaluate_delivery_zone


def test_inside_saladillo_perimeter():
    # Centro de Saladillo (Av. San Martín y Rivadavia aprox.)
    res = evaluate_delivery_zone(lat=-35.6375, lng=-59.7788)
    assert res.es_dentro_perimetro is True
    assert res.zona_codigo == "PERIMETRO_SALADILLO"
    assert res.costo_envio == 1500.0
    assert res.recargo_fuera_perimetro == 0.0
    assert res.fuente_geocodificacion == "coordenadas_manuales"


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
