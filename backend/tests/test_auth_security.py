from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

import jwt
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.security import require_operator
from app.main import app
from app.services import admin_service, operations_service, order_service
from app.services.catalog_service import SHOP_SHELL_ID

client = TestClient(app)
ARG_TZ = ZoneInfo("America/Argentina/Buenos_Aires")
TEST_JWT_SECRET = "super-secret-jwt-key-lavienesaya-saladillo-2026"


def _make_jwt(
    *,
    sub: str = "11111111-1111-1111-1111-111111111111",
    email: str = "usuario@saladillo.com",
    app_metadata: dict | None = None,
    user_metadata: dict | None = None,
    aud: str | None = "authenticated",
    exp_delta: timedelta = timedelta(hours=1),
    secret: str = TEST_JWT_SECRET,
) -> str:
    now = datetime.now(timezone.utc)
    payload: dict = {
        "sub": sub,
        "email": email,
        "iat": int(now.timestamp()),
        "exp": int((now + exp_delta).timestamp()),
        "app_metadata": app_metadata or {},
        "user_metadata": user_metadata or {},
    }
    if aud is not None:
        payload["aud"] = aud
    return jwt.encode(payload, secret, algorithm="HS256")


@pytest.fixture(autouse=True)
def _clean_auth_test_env(monkeypatch):
    app.dependency_overrides.pop(require_operator, None)
    order_service._MEMORY_ORDERS.clear()
    operations_service._MEMORY_ROUTES.clear()
    operations_service._MEMORY_CASH_CLOSES.clear()
    admin_service.reset_admin_memory_state()

    monkeypatch.setattr(settings, "SUPABASE_JWT_SECRET", TEST_JWT_SECRET)
    monkeypatch.setattr(settings, "OPERATOR_ALLOWED_ROLES", "admin,operador,supervisor")
    monkeypatch.setattr(settings, "OPERATOR_ALLOWED_EMAILS", "")
    yield
    app.dependency_overrides.pop(require_operator, None)
    order_service._MEMORY_ORDERS.clear()
    operations_service._MEMORY_ROUTES.clear()
    operations_service._MEMORY_CASH_CLOSES.clear()
    admin_service.reset_admin_memory_state()


@pytest.mark.parametrize(
    ("method", "path", "json_body"),
    [
        ("GET", "/api/v1/pedidos", None),
        (
            "PATCH",
            "/api/v1/pedidos/ord-inexistente/ajuste-stock",
            {"operador": "op", "ajustes": []},
        ),
        (
            "PATCH",
            "/api/v1/pedidos/ord-inexistente/estado",
            {"estado": "confirmado", "operador": "op"},
        ),
        (
            "PATCH",
            "/api/v1/pedidos/ord-inexistente/comprobante",
            {"comprobante_verificado": True, "operador": "op"},
        ),
        ("GET", "/api/v1/rutas", None),
        (
            "POST",
            "/api/v1/rutas",
            {
                "local_origen_id": SHOP_SHELL_ID,
                "repartidor_nombre": "Moto 1",
                "pedido_ids": ["ord-1"],
            },
        ),
        ("GET", "/api/v1/caja/resumen", None),
        (
            "POST",
            "/api/v1/caja/cerrar",
            {
                "local_id": "ALL",
                "fecha_operativa": "2026-12-03",
                "operador_cierre": "op",
                "total_efectivo_real": 0,
            },
        ),
        ("GET", "/api/v1/caja/exportar-csv", None),
        ("GET", "/api/v1/admin/configuracion", None),
        ("GET", "/api/v1/admin/productos", None),
        ("GET", "/api/v1/admin/horarios", None),
    ],
)
def test_401_when_authorization_header_is_missing(method, path, json_body):
    resp = client.request(method, path, json=json_body)
    assert resp.status_code == 401


@pytest.mark.parametrize(
    "endpoint",
    [
        "/api/v1/pedidos",
        "/api/v1/rutas",
        "/api/v1/caja/resumen",
        "/api/v1/admin/configuracion",
    ],
)
def test_401_when_bearer_token_is_invalid_or_expired(endpoint):
    # Token malformado
    r_bad = client.get(endpoint, headers={"Authorization": "Bearer token-invalido"})
    assert r_bad.status_code == 401

    # Token firmado con otro secreto
    wrong_sig = _make_jwt(secret="otro-secreto-distinto-que-no-coincide-2026")
    r_wrong = client.get(endpoint, headers={"Authorization": f"Bearer {wrong_sig}"})
    assert r_wrong.status_code == 401

    # Token expirado
    expired = _make_jwt(exp_delta=timedelta(minutes=-10))
    r_exp = client.get(endpoint, headers={"Authorization": f"Bearer {expired}"})
    assert r_exp.status_code == 401

    # Audience inválida
    bad_aud = _make_jwt(aud="service_other")
    r_aud = client.get(endpoint, headers={"Authorization": f"Bearer {bad_aud}"})
    assert r_aud.status_code == 401


def test_401_without_jwt_secret_when_supabase_rejects_token(monkeypatch):
    monkeypatch.setattr(settings, "SUPABASE_JWT_SECRET", "")

    mock_sb = MagicMock()
    mock_sb.auth.get_user.side_effect = RuntimeError("Invalid JWT")

    with patch("app.core.security.get_supabase_client", return_value=mock_sb):
        resp = client.get(
            "/api/v1/pedidos",
            headers={"Authorization": "Bearer expired-or-invalid-token"},
        )
    assert resp.status_code == 401

    # Si no hay cliente singleton, fallback a Supabase Auth API /auth/v1/user devuelve 401
    monkeypatch.setattr(settings, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(settings, "SUPABASE_ANON_KEY", "anon-key-test")
    mock_http_resp = MagicMock(status_code=401)
    with (
        patch("app.core.security.get_supabase_client", return_value=None),
        patch("app.core.security.httpx.get", return_value=mock_http_resp),
    ):
        resp_api = client.get(
            "/api/v1/admin/configuracion",
            headers={"Authorization": "Bearer bad-remote-token"},
        )
    assert resp_api.status_code == 401


def test_403_when_authenticated_user_is_not_authorized_operator():
    # Usuario autenticado como cliente común sin rol ni email autorizado ni fila activa en tabla
    token = _make_jwt(
        email="cliente.comun@gmail.com",
        app_metadata={"role": "customer"},
        user_metadata={"role": "viewer"},
    )
    mock_sb = MagicMock()
    tbl = MagicMock()
    tbl.select.return_value = tbl
    tbl.eq.return_value = tbl
    tbl.ilike.return_value = tbl
    tbl.limit.return_value = tbl
    tbl.execute.return_value = MagicMock(data=[])
    mock_sb.table.return_value = tbl

    with patch("app.core.security.get_supabase_client", return_value=mock_sb):
        for endpoint in (
            "/api/v1/pedidos",
            "/api/v1/rutas",
            "/api/v1/caja/resumen",
            "/api/v1/admin/configuracion",
        ):
            resp = client.get(endpoint, headers={"Authorization": f"Bearer {token}"})
            assert resp.status_code == 403


def test_200_when_authorized_by_role_email_or_supabase_table(monkeypatch):
    # 1. Autorizado por app_metadata.role
    token_role = _make_jwt(
        email="caja@lavienesaya.com.ar",
        app_metadata={"role": "operador"},
    )
    with (
        patch("app.core.security.get_supabase_client", return_value=None),
        patch("app.services.order_service.get_supabase_client", return_value=None),
        patch("app.services.operations_service.get_supabase_client", return_value=None),
        patch("app.services.admin_service.get_supabase_client", return_value=None),
    ):
        for endpoint in (
            "/api/v1/pedidos",
            "/api/v1/rutas",
            "/api/v1/caja/resumen",
            "/api/v1/admin/configuracion",
        ):
            resp = client.get(endpoint, headers={"Authorization": f"Bearer {token_role}"})
            assert resp.status_code == 200

    # 2. Autorizado por user_metadata.role
    token_user_meta = _make_jwt(
        email="super@lavienesaya.com.ar",
        user_metadata={"role": "supervisor"},
    )
    with patch("app.services.admin_service.get_supabase_client", return_value=None):
        resp_um = client.get(
            "/api/v1/admin/configuracion",
            headers={"Authorization": f"Bearer {token_user_meta}"},
        )
    assert resp_um.status_code == 200

    # 3. Autorizado por OPERATOR_ALLOWED_EMAILS
    monkeypatch.setattr(settings, "OPERATOR_ALLOWED_EMAILS", "jefe@lavienesaya.com.ar")
    token_email = _make_jwt(email="Jefe@LaVienesaYa.com.ar")
    with patch("app.services.order_service.get_supabase_client", return_value=None):
        resp_email = client.get(
            "/api/v1/pedidos",
            headers={"Authorization": f"Bearer {token_email}"},
        )
    assert resp_email.status_code == 200

    # 4. Autorizado por tabla public.operadores_autorizados (activo=True) vía auth.get_user
    monkeypatch.setattr(settings, "OPERATOR_ALLOWED_EMAILS", "")
    monkeypatch.setattr(settings, "SUPABASE_JWT_SECRET", "")

    mock_sb = MagicMock()
    mock_sb.auth.get_user.return_value = SimpleNamespace(
        user=SimpleNamespace(
            id="22222222-2222-2222-2222-222222222222",
            email="operador.tabla@lavienesaya.com.ar",
            app_metadata={},
            user_metadata={},
            role="authenticated",
        )
    )
    op_table = MagicMock()
    op_table.select.return_value = op_table
    op_table.eq.return_value = op_table
    op_table.ilike.return_value = op_table
    op_table.limit.return_value = op_table
    op_table.execute.return_value = MagicMock(
        data=[
            {
                "id": "op-row-1",
                "user_id": "22222222-2222-2222-2222-222222222222",
                "email": "operador.tabla@lavienesaya.com.ar",
                "rol": "admin",
                "activo": True,
            }
        ]
    )
    mock_sb.table.return_value = op_table

    with (
        patch("app.core.security.get_supabase_client", return_value=mock_sb),
        patch("app.services.operations_service.get_supabase_client", return_value=None),
    ):
        resp_tbl = client.get(
            "/api/v1/rutas",
            headers={"Authorization": "Bearer valid-remote-supabase-token"},
        )
    assert resp_tbl.status_code == 200


def test_public_endpoints_remain_accessible_without_token():
    fixed_now = datetime(2026, 12, 3, 19, 0, tzinfo=ARG_TZ)

    class FixedDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            return fixed_now.astimezone(tz) if tz else fixed_now

    with (
        patch("app.api.v1.routes.health.get_supabase_client", return_value=None),
        patch("app.api.v1.routes.catalogo.get_supabase_client", return_value=None),
        patch("app.services.admin_service.get_supabase_client", return_value=None),
        patch("app.services.order_service.get_supabase_client", return_value=None),
        patch("app.services.schedule_service.datetime", FixedDateTime),
    ):
        assert client.get("/api/v1/health").status_code == 200
        assert client.get("/api/v1/catalogo/locales").status_code == 200
        assert client.get("/api/v1/catalogo/productos").status_code == 200
        assert client.get("/api/v1/pedidos/config-pago").status_code == 200

        resp_quote = client.post(
            "/api/v1/pedidos/cotizar-envio",
            json={"direccion": "Moreno y Mitre, Saladillo"},
        )
        assert resp_quote.status_code == 200

        resp_order = client.post(
            "/api/v1/pedidos",
            json={
                "cliente_nombre": "Cliente Público",
                "cliente_whatsapp": "5492344000999",
                "direccion_entrega": "Moreno y Mitre, Saladillo",
                "metodo_pago": "efectivo",
                "items": [
                    {
                        "producto_id": "bbbb1111-1111-1111-1111-111111111111",
                        "nombre_snapshot": "Combo Café con Leche + 3 Medialunas",
                        "cantidad_pedida": 1,
                        "precio_unitario": 5200.0,
                        "requiere_cocina": False,
                        "local_id": SHOP_SHELL_ID,
                        "local_codigo": "SHOP_SHELL",
                    }
                ],
            },
        )
        assert resp_order.status_code == 201
