import logging
from typing import Any, Optional

import httpx
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel

from app.core.config import settings
from app.core.supabase_client import get_supabase_client

logger = logging.getLogger(__name__)

_bearer_scheme = HTTPBearer(auto_error=False)


class OperatorPrincipal(BaseModel):
    """Identidad autenticada y autorizada de un operador del Centro de Operaciones."""

    user_id: str
    email: str = ""
    role: str = "operador"


def _unauthorized(detail: str = "No autenticado") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def _forbidden(detail: str = "Usuario no autorizado para operar el Centro de Operaciones") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=detail,
    )


def _is_configured_value(value: str) -> bool:
    clean = (value or "").strip()
    return bool(clean) and not clean.startswith("REEMPLAZAR")


def _user_object_to_claims(user_obj: Any) -> dict[str, Any]:
    if isinstance(user_obj, dict):
        user_id = str(user_obj.get("id") or user_obj.get("sub") or "").strip()
        email = str(user_obj.get("email") or "").strip()
        app_metadata = user_obj.get("app_metadata") or {}
        user_metadata = user_obj.get("user_metadata") or {}
        role = str(user_obj.get("role") or "").strip()
    else:
        user_id = str(getattr(user_obj, "id", "") or getattr(user_obj, "sub", "") or "").strip()
        email = str(getattr(user_obj, "email", "") or "").strip()
        app_metadata = getattr(user_obj, "app_metadata", None) or {}
        user_metadata = getattr(user_obj, "user_metadata", None) or {}
        role = str(getattr(user_obj, "role", "") or "").strip()

    if not user_id:
        raise _unauthorized("Token sin identificador de usuario")

    return {
        "sub": user_id,
        "id": user_id,
        "email": email,
        "app_metadata": app_metadata if isinstance(app_metadata, dict) else {},
        "user_metadata": user_metadata if isinstance(user_metadata, dict) else {},
        "role": role,
    }


def _verify_token_via_supabase_api(token: str) -> dict[str, Any]:
    supabase_url = (settings.SUPABASE_URL or "").strip().rstrip("/")
    api_key = (settings.SUPABASE_ANON_KEY or settings.SUPABASE_SERVICE_ROLE_KEY or "").strip()
    if not _is_configured_value(supabase_url) or not _is_configured_value(api_key):
        raise _unauthorized("No se pudo validar el token de Supabase Auth")

    try:
        resp = httpx.get(
            f"{supabase_url}/auth/v1/user",
            headers={
                "Authorization": f"Bearer {token}",
                "apikey": api_key,
            },
            timeout=5.0,
        )
    except httpx.HTTPError as exc:
        logger.warning("Error consultando Supabase Auth API /auth/v1/user: %s", exc)
        raise _unauthorized("Error validando sesión contra Supabase Auth") from exc

    if resp.status_code != 200:
        raise _unauthorized("Token inválido o expirado")

    try:
        payload = resp.json()
    except ValueError as exc:
        raise _unauthorized("Respuesta inválida de Supabase Auth") from exc

    return _user_object_to_claims(payload)


def verify_supabase_token(token: str) -> dict[str, Any]:
    """Valida un JWT de Supabase Auth localmente (HS256) o remotamente vía Supabase Auth."""
    clean_token = (token or "").strip()
    if not clean_token:
        raise _unauthorized("Falta token de autenticación Bearer")

    jwt_secret = (settings.SUPABASE_JWT_SECRET or "").strip()
    if _is_configured_value(jwt_secret):
        try:
            header = jwt.get_unverified_header(clean_token)
            token_alg = str(header.get("alg") or "").upper()
        except jwt.InvalidTokenError as exc:
            raise _unauthorized("Token Bearer inválido") from exc

        if token_alg == "HS256":
            try:
                claims = jwt.decode(
                    clean_token,
                    jwt_secret,
                    algorithms=["HS256"],
                    options={"verify_aud": False},
                )
            except jwt.ExpiredSignatureError as exc:
                raise _unauthorized("El token de sesión ha expirado") from exc
            except jwt.InvalidTokenError as exc:
                raise _unauthorized("Token Bearer inválido") from exc

            if not isinstance(claims, dict):
                raise _unauthorized("Token Bearer inválido")

            aud = claims.get("aud")
            if aud is not None:
                valid_aud = (
                    "authenticated" in aud
                    if isinstance(aud, (list, tuple, set))
                    else aud == "authenticated"
                )
                if not valid_aud:
                    raise _unauthorized("Audience del token inválida")

            if not (claims.get("sub") or claims.get("id")):
                raise _unauthorized("Token sin identificador de usuario")

            return claims

    sb_client = get_supabase_client()
    if sb_client is not None:
        try:
            auth_resp = sb_client.auth.get_user(clean_token)
            user_obj = getattr(auth_resp, "user", None)
            if user_obj is None and isinstance(auth_resp, dict):
                user_obj = auth_resp.get("user") or (auth_resp if auth_resp.get("id") else None)
            if user_obj is not None:
                return _user_object_to_claims(user_obj)
        except Exception as exc:
            logger.warning("Fallo validación con supabase_client.auth.get_user, probando Auth API: %s", exc)

    return _verify_token_via_supabase_api(clean_token)


def _extract_metadata_role(user_claims: dict[str, Any], allowed_roles: set[str]) -> Optional[str]:
    app_meta = user_claims.get("app_metadata")
    user_meta = user_claims.get("user_metadata")

    candidates: list[Any] = []
    if isinstance(app_meta, dict):
        candidates.append(app_meta.get("role"))
        if isinstance(app_meta.get("roles"), (list, tuple, set)):
            candidates.extend(app_meta["roles"])
    if isinstance(user_meta, dict):
        candidates.append(user_meta.get("role"))
        if isinstance(user_meta.get("roles"), (list, tuple, set)):
            candidates.extend(user_meta["roles"])

    for candidate in candidates:
        if isinstance(candidate, str):
            role = candidate.strip().lower()
            if role and role in allowed_roles:
                return role
    return None


def _lookup_operator_in_supabase(user_id: str, email: str) -> Optional[str]:
    sb_client = get_supabase_client()
    if sb_client is None:
        return None

    try:
        if user_id:
            resp = (
                sb_client.table("operadores_autorizados")
                .select("id, user_id, email, rol, activo")
                .eq("activo", True)
                .eq("user_id", user_id)
                .limit(1)
                .execute()
            )
            rows = resp.data or []
            if rows:
                row = rows[0]
                if row.get("activo", True) is True:
                    return str(row.get("rol") or "operador").strip().lower()

        if email:
            resp = (
                sb_client.table("operadores_autorizados")
                .select("id, user_id, email, rol, activo")
                .eq("activo", True)
                .ilike("email", email)
                .limit(1)
                .execute()
            )
            rows = resp.data or []
            if rows:
                row = rows[0]
                if row.get("activo", True) is True:
                    return str(row.get("rol") or "operador").strip().lower()
    except Exception as exc:
        logger.warning("Error consultando public.operadores_autorizados: %s", exc)
    return None


def is_authorized_operator(user_claims: dict[str, Any]) -> tuple[bool, str]:
    """Verifica si los claims corresponden a un operador autorizado."""
    user_id = str(user_claims.get("sub") or user_claims.get("id") or "").strip()
    email = str(user_claims.get("email") or "").strip().lower()
    allowed_roles = settings.operator_allowed_roles_set
    allowed_emails = settings.operator_allowed_emails_set

    meta_role = _extract_metadata_role(user_claims, allowed_roles)
    db_role = _lookup_operator_in_supabase(user_id=user_id, email=email)

    # Si figura como admin en tabla de operadores o metadata, prevalece admin
    if meta_role == "admin" or db_role == "admin":
        return True, "admin"

    if email and email in allowed_emails:
        return True, (meta_role or db_role or "operador")

    if meta_role:
        return True, meta_role

    if db_role:
        return True, db_role

    raise _forbidden()


def require_operator(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer_scheme),
) -> OperatorPrincipal:
    """Dependencia FastAPI que exige un Bearer JWT válido y autorización de operador."""
    if (
        credentials is None
        or credentials.scheme.lower() != "bearer"
        or not (credentials.credentials or "").strip()
    ):
        raise _unauthorized("Falta token de autenticación Bearer")

    claims = verify_supabase_token(credentials.credentials)
    authorized, role = is_authorized_operator(claims)
    if not authorized:
        raise _forbidden()

    return OperatorPrincipal(
        user_id=str(claims.get("sub") or claims.get("id") or "").strip(),
        email=str(claims.get("email") or "").strip(),
        role=role,
    )


def require_admin_operator(
    principal: OperatorPrincipal = Depends(require_operator),
) -> OperatorPrincipal:
    """Dependencia FastAPI que exige operador autenticado con rol 'admin'."""
    if (principal.role or "").strip().lower() != "admin":
        raise _forbidden(
            "Solo los administradores pueden gestionar operadores autorizados."
        )
    return principal
