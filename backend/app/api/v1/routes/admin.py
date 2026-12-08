from typing import Optional
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile

from app.core.security import (
    OperatorPrincipal,
    require_admin_operator,
    require_operator,
)

from app.schemas.admin import (
    CategoriaOut,
    ConfiguracionSistemaSchema,
    HorarioUnidadAdminOut,
    HorarioUnidadAdminUpdate,
    OperadorAutorizadoCreate,
    OperadorAutorizadoOut,
    OperadorAutorizadoUpdate,
    ProductoAdminCreate,
    ProductoAdminUpdate,
)
from app.schemas.catalogo import ProductoSchema
from app.services.admin_service import (
    DuplicateOperatorError,
    create_operator_admin,
    create_product_admin,
    delete_operator_admin,
    delete_product_admin,
    get_system_config,
    list_categories,
    list_operators_admin,
    list_products_admin,
    list_unit_schedules,
    update_operator_admin,
    update_product_admin,
    update_system_config,
    update_unit_schedule,
    upload_product_image,
)

router = APIRouter(
    prefix="/admin",
    tags=["Administración y Configuración"],
    dependencies=[Depends(require_operator)],
)


@router.get("/configuracion", response_model=ConfiguracionSistemaSchema)
def obtener_configuracion_sistema():
    return get_system_config()


@router.put("/configuracion", response_model=ConfiguracionSistemaSchema)
def actualizar_configuracion_sistema(payload: ConfiguracionSistemaSchema):
    return update_system_config(payload)


@router.get("/horarios", response_model=list[HorarioUnidadAdminOut])
def listar_horarios_unidades():
    return list_unit_schedules()


@router.put("/horarios/{local_id}", response_model=HorarioUnidadAdminOut)
def actualizar_horario_unidad(local_id: str, payload: HorarioUnidadAdminUpdate):
    try:
        return update_unit_schedule(local_id, payload)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/categorias", response_model=list[CategoriaOut])
def listar_categorias_admin():
    return list_categories()


@router.get("/productos", response_model=list[ProductoSchema])
def listar_productos_admin(local_id: Optional[str] = Query(default=None)):
    return list_products_admin(local_id=local_id)


@router.post("/productos/upload-imagen")
async def subir_imagen_producto(file: UploadFile = File(...)):
    content = await file.read()
    try:
        url = upload_product_image(
            filename=file.filename or "producto.jpg",
            content=content,
            content_type=file.content_type or "",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"imagen_url": url}


@router.post("/productos", response_model=ProductoSchema, status_code=201)
def crear_producto_admin(payload: ProductoAdminCreate):
    try:
        return create_product_admin(payload)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.put("/productos/{producto_id}", response_model=ProductoSchema)
@router.patch("/productos/{producto_id}", response_model=ProductoSchema)
def actualizar_producto_admin(producto_id: str, payload: ProductoAdminUpdate):
    try:
        updated = update_product_admin(producto_id, payload)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if updated is None:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    return updated


@router.delete("/productos/{producto_id}")
def eliminar_producto_admin(producto_id: str):
    deleted = delete_product_admin(producto_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    return {"deleted": True, "id": producto_id}


# --- Identidad y Gestión de Operadores Autorizados (solo rol 'admin') ---


@router.get("/me", response_model=OperatorPrincipal)
def obtener_operador_actual(
    principal: OperatorPrincipal = Depends(require_operator),
):
    return principal


@router.get("/operadores", response_model=list[OperadorAutorizadoOut])
def listar_operadores_admin(
    activo: Optional[bool] = Query(default=None),
    search: Optional[str] = Query(default=None),
    _admin: OperatorPrincipal = Depends(require_admin_operator),
):
    return list_operators_admin(activo=activo, search=search)


@router.post("/operadores", response_model=OperadorAutorizadoOut, status_code=201)
def crear_operador_admin(
    payload: OperadorAutorizadoCreate,
    _admin: OperatorPrincipal = Depends(require_admin_operator),
):
    try:
        return create_operator_admin(payload)
    except DuplicateOperatorError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.put("/operadores/{operator_id}", response_model=OperadorAutorizadoOut)
@router.patch("/operadores/{operator_id}", response_model=OperadorAutorizadoOut)
def actualizar_operador_admin(
    operator_id: str,
    payload: OperadorAutorizadoUpdate,
    admin_principal: OperatorPrincipal = Depends(require_admin_operator),
):
    try:
        updated = update_operator_admin(
            operator_id, payload, actor=admin_principal
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    if updated is None:
        raise HTTPException(status_code=404, detail="Operador no encontrado")
    return updated


@router.delete("/operadores/{operator_id}")
def eliminar_operador_admin(
    operator_id: str,
    admin_principal: OperatorPrincipal = Depends(require_admin_operator),
):
    try:
        deleted = delete_operator_admin(operator_id, actor=admin_principal)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    if not deleted:
        raise HTTPException(status_code=404, detail="Operador no encontrado")
    return {"deleted": True, "id": operator_id}
