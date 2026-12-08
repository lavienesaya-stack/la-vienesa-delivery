from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

import jwt
import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.security import OperatorPrincipal, require_operator
from app.main import app
from app.services import admin_service

client = TestClient(app)

TEST_JWT_SECRET = "test-lavienesa-operators-admin-secret-32chars"


def _make_jwt(
    *,
    sub: str,
    email: str,
    role_meta: str | None = None,
) -> str:
    now = datetime.now(timezone.utc)
    payload: dict = {
        "sub": sub,
        "email": email,
        "aud": "authenticated",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=1)).timestamp()),
    }
    if role_meta is not None:
        payload["app_metadata"] = {"role": role_meta}
    return jwt.encode(payload, TEST_JWT_SECRET, algorithm="HS256")


@pytest.fixture(autouse=True)
def _clean_state_and_overrides():
    admin_service.reset_admin_memory_state()
    prev_overrides = dict(app.dependency_overrides)
    app.dependency_overrides.clear()
    yield
    app.dependency_overrides.clear()
    app.dependency_overrides.update(prev_overrides)
    admin_service.reset_admin_memory_state()


def test_operadores_endpoints_exigen_bearer_token_401():
    assert client.get("/api/v1/admin/me").status_code == 401
    assert client.get("/api/v1/admin/operadores").status_code == 401
    assert (
        client.post(
            "/api/v1/admin/operadores",
            json={"email": "nuevo@lavienesaya.com.ar", "rol": "operador"},
        ).status_code
        == 401
    )
    assert (
        client.patch(
            "/api/v1/admin/operadores/op-1",
            json={"activo": False},
        ).status_code
        == 401
    )
    assert client.delete("/api/v1/admin/operadores/op-1").status_code == 401


@pytest.mark.parametrize("non_admin_role", ["operador", "supervisor"])
def test_operadores_endpoints_rechazan_no_admin_con_403(non_admin_role: str):
    token = _make_jwt(
        sub="uid-op-1",
        email="caja@lavienesaya.com.ar",
        role_meta=non_admin_role,
    )
    headers = {"Authorization": f"Bearer {token}"}

    with (
        patch.object(settings, "SUPABASE_JWT_SECRET", TEST_JWT_SECRET),
        patch("app.core.security.get_supabase_client", return_value=None),
        patch("app.services.admin_service.get_supabase_client", return_value=None),
    ):
        # /admin/me sí responde 200 con su identidad y rol real
        me_resp = client.get("/api/v1/admin/me", headers=headers)
        assert me_resp.status_code == 200
        assert me_resp.json()["role"] == non_admin_role

        # Todas las operaciones de gestión de operadores devuelven 403 Forbidden
        assert client.get("/api/v1/admin/operadores", headers=headers).status_code == 403
        assert (
            client.post(
                "/api/v1/admin/operadores",
                headers=headers,
                json={"email": "otro@lavienesaya.com.ar", "rol": "operador"},
            ).status_code
            == 403
        )
        assert (
            client.patch(
                "/api/v1/admin/operadores/op-1",
                headers=headers,
                json={"rol": "admin"},
            ).status_code
            == 403
        )
        assert (
            client.delete("/api/v1/admin/operadores/op-1", headers=headers).status_code
            == 403
        )


def test_allowed_email_conserva_rol_admin_desde_tabla_supabase():
    """Si un usuario figura en OPERATOR_ALLOWED_EMAILS y es 'admin' en DB, debe resolver rol='admin'."""
    token = _make_jwt(
        sub="85185c5d-a917-4859-bc52-4f4ddb595af3",
        email="lavienesaya@gmail.com",
        role_meta=None,
    )
    mock_sb = MagicMock()
    mock_sb.table.return_value.select.return_value.eq.return_value.eq.return_value.limit.return_value.execute.return_value = MagicMock(
        data=[
            {
                "id": "op-admin-row",
                "user_id": "85185c5d-a917-4859-bc52-4f4ddb595af3",
                "email": "lavienesaya@gmail.com",
                "rol": "admin",
                "activo": True,
            }
        ]
    )

    with (
        patch.object(settings, "SUPABASE_JWT_SECRET", TEST_JWT_SECRET),
        patch.object(settings, "OPERATOR_ALLOWED_EMAILS", "lavienesaya@gmail.com"),
        patch("app.core.security.get_supabase_client", return_value=mock_sb),
    ):
        me_resp = client.get(
            "/api/v1/admin/me",
            headers={"Authorization": f"Bearer {token}"},
        )
    assert me_resp.status_code == 200
    assert me_resp.json()["role"] == "admin"


def test_crud_operadores_y_prevencion_auto_bloqueo():
    admin_principal = OperatorPrincipal(
        user_id="11111111-1111-1111-1111-111111111111",
        email="admin@lavienesaya.com.ar",
        role="admin",
    )
    app.dependency_overrides[require_operator] = lambda: admin_principal

    with patch("app.services.admin_service.get_supabase_client", return_value=None):
        # 1. Crear el propio admin en la tabla + un operador + un supervisor
        resp_self = client.post(
            "/api/v1/admin/operadores",
            json={
                "email": "ADMIN@LAVIEnesaya.com.ar",
                "nombre": "Admin Principal",
                "rol": "admin",
                "activo": True,
                "user_id": "11111111-1111-1111-1111-111111111111",
            },
        )
        assert resp_self.status_code == 201
        self_op = resp_self.json()
        assert self_op["email"] == "admin@lavienesaya.com.ar"

        # Duplicado de email -> 409 Conflict
        resp_dup = client.post(
            "/api/v1/admin/operadores",
            json={"email": "admin@lavienesaya.com.ar", "rol": "operador"},
        )
        assert resp_dup.status_code == 409

        # Email inválido o user_id inválido -> 422
        assert (
            client.post(
                "/api/v1/admin/operadores",
                json={"email": "no-es-email", "rol": "operador"},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/v1/admin/operadores",
                json={
                    "email": "valido@lavienesaya.com.ar",
                    "rol": "operador",
                    "user_id": "uuid-invalido",
                },
            ).status_code
            == 422
        )

        # Crear operador común y segundo admin
        resp_op = client.post(
            "/api/v1/admin/operadores",
            json={
                "email": "turno.noche@lavienesaya.com.ar",
                "nombre": "Caja Noche",
                "rol": "operador",
                "activo": True,
            },
        )
        assert resp_op.status_code == 201
        op_row = resp_op.json()

        resp_admin2 = client.post(
            "/api/v1/admin/operadores",
            json={
                "email": "socio@lavienesaya.com.ar",
                "nombre": "Socio Admin",
                "rol": "admin",
                "activo": True,
            },
        )
        assert resp_admin2.status_code == 201
        admin2_row = resp_admin2.json()

        # 2. Prevención de auto-bloqueo del admin actual
        resp_self_disable = client.patch(
            f"/api/v1/admin/operadores/{self_op['id']}",
            json={"activo": False},
        )
        assert resp_self_disable.status_code == 400
        assert "desactivar tu propia cuenta" in resp_self_disable.json()["detail"].lower()

        resp_self_demote = client.patch(
            f"/api/v1/admin/operadores/{self_op['id']}",
            json={"rol": "operador"},
        )
        assert resp_self_demote.status_code == 400
        assert "rol de administrador" in resp_self_demote.json()["detail"].lower()

        resp_self_delete = client.delete(f"/api/v1/admin/operadores/{self_op['id']}")
        assert resp_self_delete.status_code == 400
        assert "eliminar tu propia cuenta" in resp_self_delete.json()["detail"].lower()

        # 3. Editar rol y estado del operador común y del segundo admin
        resp_promote = client.patch(
            f"/api/v1/admin/operadores/{op_row['id']}",
            json={"rol": "supervisor", "nombre": "Supervisor Noche"},
        )
        assert resp_promote.status_code == 200
        assert resp_promote.json()["rol"] == "supervisor"
        assert resp_promote.json()["nombre"] == "Supervisor Noche"

        resp_disable_op = client.patch(
            f"/api/v1/admin/operadores/{op_row['id']}",
            json={"activo": False},
        )
        assert resp_disable_op.status_code == 200
        assert resp_disable_op.json()["activo"] is False

        # Filtros GET /operadores?activo=false y ?search=socio
        resp_inactive = client.get("/api/v1/admin/operadores?activo=false")
        assert resp_inactive.status_code == 200
        assert [o["email"] for o in resp_inactive.json()] == [
            "turno.noche@lavienesaya.com.ar"
        ]

        resp_search = client.get("/api/v1/admin/operadores?search=socio")
        assert resp_search.status_code == 200
        assert [o["email"] for o in resp_search.json()] == ["socio@lavienesaya.com.ar"]

        # 4. Eliminar segundo admin y operador común (sigue quedando self_op como admin activo)
        assert (
            client.delete(f"/api/v1/admin/operadores/{admin2_row['id']}").status_code
            == 200
        )
        assert (
            client.delete(f"/api/v1/admin/operadores/{op_row['id']}").status_code == 200
        )
        assert client.delete("/api/v1/admin/operadores/no-existe").status_code == 404

        # 5. Otro actor (sin coincidir con self_op) tampoco puede desactivar/eliminar al último admin activo
        other_admin = OperatorPrincipal(
            user_id="99999999-9999-9999-9999-999999999999",
            email="bootstrap@lavienesaya.com.ar",
            role="admin",
        )
        app.dependency_overrides[require_operator] = lambda: other_admin

        resp_last_disable = client.patch(
            f"/api/v1/admin/operadores/{self_op['id']}",
            json={"activo": False},
        )
        assert resp_last_disable.status_code == 400
        assert "al menos un administrador activo" in resp_last_disable.json()["detail"].lower()

        resp_last_delete = client.delete(f"/api/v1/admin/operadores/{self_op['id']}")
        assert resp_last_delete.status_code == 400
        assert "último administrador activo" in resp_last_delete.json()["detail"].lower()


def test_create_operator_supabase_fk_error_devuelve_400_claro():
    admin_principal = OperatorPrincipal(
        user_id="11111111-1111-1111-1111-111111111111",
        email="admin@lavienesaya.com.ar",
        role="admin",
    )
    app.dependency_overrides[require_operator] = lambda: admin_principal

    mock_sb = MagicMock()
    mock_table = MagicMock()
    mock_sb.table.return_value = mock_table
    mock_table.select.return_value.order.return_value.execute.return_value = MagicMock(
        data=[]
    )
    mock_table.insert.return_value.execute.side_effect = RuntimeError(
        'insert or update on table "operadores_autorizados" violates foreign key constraint "operadores_autorizados_user_id_fkey" (23503)'
    )

    with patch("app.services.admin_service.get_supabase_client", return_value=mock_sb):
        resp = client.post(
            "/api/v1/admin/operadores",
            json={
                "email": "nuevo@lavienesaya.com.ar",
                "rol": "operador",
                "user_id": "22222222-2222-2222-2222-222222222222",
            },
        )
    assert resp.status_code == 400
    assert "auth.users" in resp.json()["detail"]
