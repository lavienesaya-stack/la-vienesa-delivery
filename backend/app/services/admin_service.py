import base64
import logging
import re
from datetime import datetime, time
from pathlib import Path
from typing import Any, Optional
from uuid import uuid4
from zoneinfo import ZoneInfo

from app.core.config import settings
from app.core.supabase_client import get_supabase_client
from app.schemas.admin import (
    CategoriaOut,
    ConfiguracionSistemaSchema,
    HorarioUnidadAdminOut,
    HorarioUnidadAdminUpdate,
    ProductoAdminCreate,
    ProductoAdminUpdate,
)
from app.schemas.catalogo import LocalSchema, ProductoSchema
from app.services.catalog_service import (
    DEFAULT_CATEGORIES,
    DEFAULT_PRODUCTOS,
    get_default_locales,
)
from app.services.schedule_service import _default_schedule_for_unit

logger = logging.getLogger(__name__)
ARG_TZ = ZoneInfo(settings.TIMEZONE)
_UNSET: Any = object()

# Respaldo seguro en memoria para modo offline o fallback si Supabase no está disponible
_MEMORY_SYSTEM_CONFIG: Optional[ConfiguracionSistemaSchema] = None
_MEMORY_SCHEDULES: dict[str, HorarioUnidadAdminOut] = {}
_MEMORY_PRODUCTS: dict[str, ProductoSchema] = {}
_MEMORY_PRODUCTS_INITIALIZED: bool = False


def _resolve_client(supabase_client: Any = _UNSET) -> Any:
    return get_supabase_client() if supabase_client is _UNSET else supabase_client


def _ensure_memory_products() -> None:
    global _MEMORY_PRODUCTS_INITIALIZED
    if not _MEMORY_PRODUCTS_INITIALIZED:
        for prod in DEFAULT_PRODUCTOS:
            _MEMORY_PRODUCTS[prod.id] = prod.model_copy()
        _MEMORY_PRODUCTS_INITIALIZED = True


def reset_admin_memory_state() -> None:
    """Reinicia el estado en memoria de administración (útil para tests)."""
    global _MEMORY_SYSTEM_CONFIG, _MEMORY_PRODUCTS_INITIALIZED
    _MEMORY_SYSTEM_CONFIG = None
    _MEMORY_SCHEDULES.clear()
    _MEMORY_PRODUCTS.clear()
    _MEMORY_PRODUCTS_INITIALIZED = False


def _default_system_config() -> ConfiguracionSistemaSchema:
    return ConfiguracionSistemaSchema(
        bank_alias=settings.BANK_ALIAS,
        bank_cbu=settings.BANK_CBU,
        bank_titular=settings.BANK_TITULAR,
        whatsapp_operaciones=settings.WHATSAPP_OPERACIONES,
        tarifa_envio_dentro=round(settings.DEFAULT_DELIVERY_FEE_INSIDE, 2),
        tarifa_envio_fuera=round(settings.DEFAULT_DELIVERY_FEE_OUTSIDE, 2),
        updated_by="sistema",
    )


def _format_hhmm(value: Any) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, time):
        return value.strftime("%H:%M")
    text = str(value).strip()
    if not text:
        return None
    if len(text) >= 5 and text[2] == ":":
        return text[:5]
    return text


def get_system_config(supabase_client: Any = _UNSET) -> ConfiguracionSistemaSchema:
    """Obtiene la configuración operativa (Alias/CBU, WhatsApp, tarifas) desde Supabase o memoria."""
    client = _resolve_client(supabase_client)
    if client:
        try:
            res = (
                client.table("configuracion_sistema")
                .select("*")
                .eq("codigo", "DEFAULT")
                .limit(1)
                .execute()
            )
            if getattr(res, "data", None):
                row = res.data[0]
                return ConfiguracionSistemaSchema(
                    bank_alias=str(row.get("bank_alias") or settings.BANK_ALIAS),
                    bank_cbu=str(row.get("bank_cbu") or settings.BANK_CBU),
                    bank_titular=str(row.get("bank_titular") or settings.BANK_TITULAR),
                    whatsapp_operaciones=str(
                        row.get("whatsapp_operaciones") or settings.WHATSAPP_OPERACIONES
                    ),
                    tarifa_envio_dentro=float(
                        row.get("tarifa_envio_dentro")
                        if row.get("tarifa_envio_dentro") is not None
                        else settings.DEFAULT_DELIVERY_FEE_INSIDE
                    ),
                    tarifa_envio_fuera=float(
                        row.get("tarifa_envio_fuera")
                        if row.get("tarifa_envio_fuera") is not None
                        else settings.DEFAULT_DELIVERY_FEE_OUTSIDE
                    ),
                    updated_by=str(row.get("updated_by") or "operador"),
                )
        except Exception as exc:
            logger.warning("No se pudo leer configuracion_sistema en Supabase, usando memoria: %s", exc)

    if _MEMORY_SYSTEM_CONFIG is not None:
        return _MEMORY_SYSTEM_CONFIG.model_copy()
    return _default_system_config()


def update_system_config(
    payload: ConfiguracionSistemaSchema,
    supabase_client: Any = _UNSET,
) -> ConfiguracionSistemaSchema:
    """Actualiza alias/CBU, WhatsApp de operaciones y tarifas en memoria y Supabase."""
    global _MEMORY_SYSTEM_CONFIG
    normalized = payload.model_copy(
        update={
            "tarifa_envio_dentro": round(float(payload.tarifa_envio_dentro), 2),
            "tarifa_envio_fuera": round(float(payload.tarifa_envio_fuera), 2),
        }
    )
    _MEMORY_SYSTEM_CONFIG = normalized

    client = _resolve_client(supabase_client)
    if client:
        try:
            row = {
                "codigo": "DEFAULT",
                "bank_alias": normalized.bank_alias,
                "bank_cbu": normalized.bank_cbu,
                "bank_titular": normalized.bank_titular,
                "whatsapp_operaciones": normalized.whatsapp_operaciones,
                "tarifa_envio_dentro": normalized.tarifa_envio_dentro,
                "tarifa_envio_fuera": normalized.tarifa_envio_fuera,
                "updated_by": normalized.updated_by,
            }
            client.table("configuracion_sistema").upsert(row, on_conflict="codigo").execute()
        except Exception as exc:
            logger.warning("No se pudo persistir configuracion_sistema en Supabase: %s", exc)

    return normalized.model_copy()


def get_business_units(supabase_client: Any = _UNSET) -> list[LocalSchema]:
    """Retorna las 3 unidades de negocio desde Supabase o el catálogo por defecto."""
    client = _resolve_client(supabase_client)
    if client:
        try:
            res = client.table("locales").select("*").execute()
            if getattr(res, "data", None):
                official_codes = {"SHOP_SHELL", "PANADERIA_PASTELERIA", "RESTOBAR"}
                rows = [
                    r for r in res.data if str(r.get("codigo", "")).upper() in official_codes
                ]
                if len(rows) >= 3:
                    return [LocalSchema(**row) for row in rows]
        except Exception as exc:
            logger.warning("No se pudieron leer locales desde Supabase, usando defaults: %s", exc)
    return get_default_locales()


def _find_unit(local_id_or_code: str, unidades: list[LocalSchema]) -> Optional[LocalSchema]:
    target = local_id_or_code.strip()
    target_upper = target.upper()
    for loc in unidades:
        if loc.id == target or loc.codigo.upper() == target_upper:
            return loc
    return None


def _default_schedule_out(loc: LocalSchema) -> HorarioUnidadAdminOut:
    apertura_t, cierre_t, corte_t = _default_schedule_for_unit(loc.tipo, loc.codigo)
    return HorarioUnidadAdminOut(
        local_id=loc.id,
        local_codigo=loc.codigo,
        local_nombre=loc.nombre,
        local_tipo=loc.tipo,
        hora_apertura=loc.horario_apertura or apertura_t.strftime("%H:%M"),
        hora_cierre=loc.horario_cierre or cierre_t.strftime("%H:%M"),
        hora_corte_cocina=(
            loc.hora_corte_cocina
            if loc.hora_corte_cocina is not None
            else (corte_t.strftime("%H:%M") if corte_t else None)
        ),
        activo=loc.activo,
    )


def list_unit_schedules(supabase_client: Any = _UNSET) -> list[HorarioUnidadAdminOut]:
    """Lista los horarios vigentes de las 3 unidades de negocio."""
    client = _resolve_client(supabase_client)
    unidades = get_business_units(supabase_client=client)
    today_weekday = datetime.now(ARG_TZ).weekday()

    supa_by_local: dict[str, dict[str, Any]] = {}
    if client:
        try:
            res = client.table("horarios_local").select("*").execute()
            if getattr(res, "data", None):
                for row in res.data:
                    lid = str(row.get("local_id") or "")
                    if not lid:
                        continue
                    existing = supa_by_local.get(lid)
                    if existing is None or int(row.get("dia_semana", -1)) == today_weekday:
                        supa_by_local[lid] = row
        except Exception as exc:
            logger.warning("No se pudieron leer horarios_local en Supabase, usando memoria: %s", exc)

    schedules: list[HorarioUnidadAdminOut] = []
    for loc in unidades:
        if loc.id in supa_by_local:
            row = supa_by_local[loc.id]
            schedules.append(
                HorarioUnidadAdminOut(
                    local_id=loc.id,
                    local_codigo=loc.codigo,
                    local_nombre=loc.nombre,
                    local_tipo=loc.tipo,
                    hora_apertura=_format_hhmm(row.get("hora_apertura")) or loc.horario_apertura,
                    hora_cierre=_format_hhmm(row.get("hora_cierre")) or loc.horario_cierre,
                    hora_corte_cocina=_format_hhmm(row.get("hora_corte_cocina")),
                    activo=bool(row.get("activo", True)),
                )
            )
        elif loc.id in _MEMORY_SCHEDULES:
            schedules.append(_MEMORY_SCHEDULES[loc.id].model_copy())
        else:
            schedules.append(_default_schedule_out(loc))
    return schedules


def update_unit_schedule(
    local_id: str,
    payload: HorarioUnidadAdminUpdate,
    supabase_client: Any = _UNSET,
) -> HorarioUnidadAdminOut:
    """Actualiza los 7 días de la semana para la unidad indicada en horarios_local y en memoria."""
    client = _resolve_client(supabase_client)
    unidades = get_business_units(supabase_client=client)
    loc = _find_unit(local_id, unidades)
    if loc is None:
        raise LookupError(f"Unidad de negocio no encontrada: {local_id}")

    updated = HorarioUnidadAdminOut(
        local_id=loc.id,
        local_codigo=loc.codigo,
        local_nombre=loc.nombre,
        local_tipo=loc.tipo,
        hora_apertura=payload.hora_apertura,
        hora_cierre=payload.hora_cierre,
        hora_corte_cocina=payload.hora_corte_cocina,
        activo=payload.activo,
    )
    _MEMORY_SCHEDULES[loc.id] = updated

    if client:
        try:
            rows = [
                {
                    "local_id": loc.id,
                    "dia_semana": dia,
                    "hora_apertura": f"{payload.hora_apertura}:00",
                    "hora_cierre": f"{payload.hora_cierre}:00",
                    "hora_corte_cocina": (
                        f"{payload.hora_corte_cocina}:00" if payload.hora_corte_cocina else None
                    ),
                    "solo_delivery": False,
                    "activo": payload.activo,
                }
                for dia in range(7)
            ]
            client.table("horarios_local").upsert(
                rows, on_conflict="local_id,dia_semana"
            ).execute()
        except Exception as exc:
            logger.warning("No se pudo actualizar horarios_local en Supabase para %s: %s", loc.id, exc)

    return updated.model_copy()


def list_categories(supabase_client: Any = _UNSET) -> list[CategoriaOut]:
    """Lista las categorías activas desde Supabase o el catálogo por defecto."""
    client = _resolve_client(supabase_client)
    if client:
        try:
            res = client.table("categorias").select("*").eq("activo", True).order("orden").execute()
            if getattr(res, "data", None):
                return [
                    CategoriaOut(
                        id=str(row["id"]),
                        nombre=str(row.get("nombre", "")),
                        orden=int(row.get("orden", 0)),
                        requiere_cocina=bool(row.get("requiere_cocina", False)),
                        activo=bool(row.get("activo", True)),
                    )
                    for row in res.data
                ]
        except Exception as exc:
            logger.warning("No se pudieron leer categorias en Supabase, usando defaults: %s", exc)
    return [cat.model_copy() for cat in DEFAULT_CATEGORIES]


def _row_to_producto_schema(
    row: dict[str, Any],
    cats_by_id: dict[str, CategoriaOut],
    locs_by_id: dict[str, LocalSchema],
) -> ProductoSchema:
    cat_id = str(row.get("categoria_id") or "")
    loc_id = str(row.get("local_id") or "")
    cat = cats_by_id.get(cat_id)
    loc = locs_by_id.get(loc_id)
    return ProductoSchema(
        id=str(row["id"]),
        sku=str(row.get("sku", "")),
        nombre=str(row.get("nombre", "")),
        descripcion=str(row.get("descripcion") or ""),
        categoria_id=cat_id,
        categoria_nombre=cat.nombre if cat else str(row.get("categoria_nombre") or ""),
        local_id=loc_id,
        local_codigo=loc.codigo if loc else str(row.get("local_codigo") or ""),
        local_nombre=loc.nombre if loc else str(row.get("local_nombre") or ""),
        precio_base=float(row.get("precio_base", 0.0)),
        requiere_cocina=bool(row.get("requiere_cocina", False)),
        activo=bool(row.get("activo", True)),
        disponible_ahora=True,
        imagen_url=str(row.get("imagen_url") or ""),
    )


def _matches_local_filter(prod: ProductoSchema, local_id: Optional[str]) -> bool:
    if not local_id:
        return True
    target = local_id.strip()
    if target.upper() in ("ALL", "TODOS"):
        return True
    return prod.local_id == target or prod.local_codigo.upper() == target.upper()


def list_products_admin(
    local_id: Optional[str] = None,
    supabase_client: Any = _UNSET,
) -> list[ProductoSchema]:
    """Lista todos los productos (activos e inactivos) para administración, con filtro opcional por local."""
    _ensure_memory_products()
    client = _resolve_client(supabase_client)
    if client:
        try:
            res = client.table("productos").select("*").order("nombre").execute()
            if getattr(res, "data", None) is not None:
                cats_by_id = {c.id: c for c in list_categories(supabase_client=client)}
                locs_by_id = {l.id: l for l in get_business_units(supabase_client=client)}
                products = [
                    _row_to_producto_schema(row, cats_by_id, locs_by_id) for row in res.data
                ]
                return [p for p in products if _matches_local_filter(p, local_id)]
        except Exception as exc:
            logger.warning("No se pudieron leer productos en Supabase, usando memoria: %s", exc)

    return [
        prod.model_copy()
        for prod in _MEMORY_PRODUCTS.values()
        if _matches_local_filter(prod, local_id)
    ]


def create_product_admin(
    payload: ProductoAdminCreate,
    supabase_client: Any = _UNSET,
) -> ProductoSchema:
    """Crea un producto asignado a una unidad de negocio en Supabase y memoria."""
    _ensure_memory_products()
    client = _resolve_client(supabase_client)
    unidades = get_business_units(supabase_client=client)
    local = _find_unit(payload.local_id, unidades)
    if local is None:
        raise LookupError(f"Unidad de negocio no encontrada: {payload.local_id}")

    sku_clean = payload.sku.strip()
    if any(p.sku.lower() == sku_clean.lower() for p in _MEMORY_PRODUCTS.values()):
        raise ValueError(f"Ya existe un producto con SKU '{sku_clean}'")

    cats_by_id = {c.id: c for c in list_categories(supabase_client=client)}
    cat = cats_by_id.get(payload.categoria_id)

    prod = ProductoSchema(
        id=str(uuid4()),
        sku=sku_clean,
        nombre=payload.nombre.strip(),
        descripcion=payload.descripcion.strip(),
        categoria_id=payload.categoria_id,
        categoria_nombre=cat.nombre if cat else "",
        local_id=local.id,
        local_codigo=local.codigo,
        local_nombre=local.nombre,
        precio_base=round(float(payload.precio_base), 2),
        requiere_cocina=payload.requiere_cocina,
        activo=payload.activo,
        disponible_ahora=True,
        imagen_url=(payload.imagen_url or "").strip(),
    )

    if client:
        try:
            row = {
                "id": prod.id,
                "sku": prod.sku,
                "nombre": prod.nombre,
                "descripcion": prod.descripcion,
                "categoria_id": prod.categoria_id,
                "local_id": prod.local_id,
                "precio_base": prod.precio_base,
                "requiere_cocina": prod.requiere_cocina,
                "activo": prod.activo,
                "imagen_url": prod.imagen_url,
            }
            res = client.table("productos").insert(row).execute()
            if getattr(res, "data", None):
                inserted = res.data[0]
                if isinstance(inserted, dict) and inserted.get("id"):
                    prod.id = str(inserted["id"])
        except Exception as exc:
            logger.warning("No se pudo insertar producto %s en Supabase: %s", prod.sku, exc)

    _MEMORY_PRODUCTS[prod.id] = prod
    return prod.model_copy()


def update_product_admin(
    producto_id: str,
    payload: ProductoAdminUpdate,
    supabase_client: Any = _UNSET,
) -> Optional[ProductoSchema]:
    """Actualiza campos de un producto existente (precio, nombre, estado, local, etc.)."""
    _ensure_memory_products()
    client = _resolve_client(supabase_client)
    existing: Optional[ProductoSchema] = _MEMORY_PRODUCTS.get(producto_id)

    if existing is None and client:
        try:
            res = client.table("productos").select("*").eq("id", producto_id).limit(1).execute()
            if getattr(res, "data", None):
                cats_by_id = {c.id: c for c in list_categories(supabase_client=client)}
                locs_by_id = {l.id: l for l in get_business_units(supabase_client=client)}
                existing = _row_to_producto_schema(res.data[0], cats_by_id, locs_by_id)
        except Exception as exc:
            logger.warning("No se pudo buscar producto %s en Supabase: %s", producto_id, exc)

    if existing is None:
        return None

    updates = payload.model_dump(exclude_unset=True)
    updated = existing.model_copy()

    if "sku" in updates and updates["sku"] is not None:
        sku_clean = updates["sku"].strip()
        if any(
            p.id != producto_id and p.sku.lower() == sku_clean.lower()
            for p in _MEMORY_PRODUCTS.values()
        ):
            raise ValueError(f"Ya existe otro producto con SKU '{sku_clean}'")
        updated.sku = sku_clean

    if "nombre" in updates and updates["nombre"] is not None:
        updated.nombre = updates["nombre"].strip()
    if "descripcion" in updates and updates["descripcion"] is not None:
        updated.descripcion = updates["descripcion"].strip()
    if "precio_base" in updates and updates["precio_base"] is not None:
        updated.precio_base = round(float(updates["precio_base"]), 2)
    if "requiere_cocina" in updates and updates["requiere_cocina"] is not None:
        updated.requiere_cocina = bool(updates["requiere_cocina"])
    if "activo" in updates and updates["activo"] is not None:
        updated.activo = bool(updates["activo"])
    if "imagen_url" in updates and updates["imagen_url"] is not None:
        updated.imagen_url = str(updates["imagen_url"]).strip()

    if "local_id" in updates and updates["local_id"] is not None:
        unidades = get_business_units(supabase_client=client)
        local = _find_unit(updates["local_id"], unidades)
        if local is None:
            raise LookupError(f"Unidad de negocio no encontrada: {updates['local_id']}")
        updated.local_id = local.id
        updated.local_codigo = local.codigo
        updated.local_nombre = local.nombre

    if "categoria_id" in updates and updates["categoria_id"] is not None:
        updated.categoria_id = updates["categoria_id"]
        cats_by_id = {c.id: c for c in list_categories(supabase_client=client)}
        cat = cats_by_id.get(updated.categoria_id)
        if cat:
            updated.categoria_nombre = cat.nombre

    if client:
        try:
            row = {
                "sku": updated.sku,
                "nombre": updated.nombre,
                "descripcion": updated.descripcion,
                "categoria_id": updated.categoria_id,
                "local_id": updated.local_id,
                "precio_base": updated.precio_base,
                "requiere_cocina": updated.requiere_cocina,
                "activo": updated.activo,
                "imagen_url": updated.imagen_url,
            }
            client.table("productos").update(row).eq("id", producto_id).execute()
        except Exception as exc:
            logger.warning("No se pudo actualizar producto %s en Supabase: %s", producto_id, exc)

    _MEMORY_PRODUCTS[updated.id] = updated
    return updated.model_copy()


def delete_product_admin(
    producto_id: str,
    supabase_client: Any = _UNSET,
) -> bool:
    """Elimina un producto (o lo desactiva si tiene pedidos históricos asociados en Supabase)."""
    _ensure_memory_products()
    client = _resolve_client(supabase_client)

    exists_in_memory = producto_id in _MEMORY_PRODUCTS
    exists_in_supa = False
    if not exists_in_memory and client:
        try:
            res = client.table("productos").select("id").eq("id", producto_id).limit(1).execute()
            exists_in_supa = bool(getattr(res, "data", None))
        except Exception:
            exists_in_supa = False

    if not exists_in_memory and not exists_in_supa:
        return False

    soft_deleted = False
    if client:
        try:
            client.table("productos").delete().eq("id", producto_id).execute()
        except Exception as exc:
            logger.warning(
                "No se pudo eliminar físicamente producto %s en Supabase (%s); intentando desactivar",
                producto_id,
                exc,
            )
            try:
                client.table("productos").update({"activo": False}).eq("id", producto_id).execute()
                soft_deleted = True
            except Exception as exc2:
                logger.warning("No se pudo desactivar producto %s en Supabase: %s", producto_id, exc2)

    if soft_deleted and producto_id in _MEMORY_PRODUCTS:
        _MEMORY_PRODUCTS[producto_id].activo = False
    else:
        _MEMORY_PRODUCTS.pop(producto_id, None)

    return True


_ALLOWED_IMAGE_MIME_TYPES: dict[str, str] = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
_MAX_IMAGE_BYTES = int(3.5 * 1024 * 1024)
_OFFLINE_MAX_IMAGE_BYTES = 512 * 1024
_STORAGE_BUCKET_PRODUCTOS = "productos-fotos"


def _extract_public_url(public_url_res: Any) -> str:
    if isinstance(public_url_res, str):
        return public_url_res
    if isinstance(public_url_res, dict):
        for key in ("publicUrl", "public_url"):
            if public_url_res.get(key):
                return str(public_url_res[key])
        nested = public_url_res.get("data")
        if isinstance(nested, dict):
            for key in ("publicUrl", "public_url"):
                if nested.get(key):
                    return str(nested[key])
    return ""


def upload_product_image(
    filename: str,
    content: bytes,
    content_type: str,
    supabase_client: Any = _UNSET,
) -> str:
    """
    Valida y sube una imagen de producto a Supabase Storage (bucket 'productos-fotos').
    En modo offline sin Supabase (<= 512 KB), retorna un Data URL base64.
    """
    normalized_type = (content_type or "").split(";")[0].strip().lower()
    if normalized_type not in _ALLOWED_IMAGE_MIME_TYPES:
        raise ValueError(
            "Tipo de archivo no permitido. Usá JPG, PNG, WebP o GIF."
        )

    if not content:
        raise ValueError("El archivo de imagen está vacío.")

    if len(content) > _MAX_IMAGE_BYTES:
        raise ValueError("La imagen supera el tamaño máximo permitido de 3.5 MB.")

    client = _resolve_client(supabase_client)
    if client:
        raw_stem = Path(filename or "producto").stem
        safe_stem = re.sub(r"[^a-zA-Z0-9_-]+", "-", raw_stem).strip("-") or "producto"
        ext = _ALLOWED_IMAGE_MIME_TYPES[normalized_type]
        storage_path = f"productos/{uuid4().hex}_{safe_stem[:40]}{ext}"
        try:
            bucket = client.storage.from_(_STORAGE_BUCKET_PRODUCTOS)
            bucket.upload(
                storage_path,
                content,
                {"content-type": normalized_type, "upsert": "true"},
            )
            public_url = _extract_public_url(bucket.get_public_url(storage_path))
            if not public_url:
                raise RuntimeError("Supabase Storage no devolvió una URL pública válida.")
            return public_url
        except RuntimeError:
            raise
        except Exception as exc:
            logger.warning("Error subiendo imagen de producto a Supabase Storage: %s", exc)
            raise RuntimeError(f"Error al subir imagen a Supabase Storage: {exc}") from exc

    if len(content) > _OFFLINE_MAX_IMAGE_BYTES:
        raise ValueError(
            "En modo offline sin Supabase Storage, la imagen no puede superar 512 KB."
        )

    encoded = base64.b64encode(content).decode("ascii")
    return f"data:{normalized_type};base64,{encoded}"
