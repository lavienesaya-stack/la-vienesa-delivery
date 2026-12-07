from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from app.core.security import require_operator
from app.schemas.operaciones import ComandaRutaCreateRequest, ComandaRutaOut
from app.services.operations_service import create_moto_route, list_moto_routes

router = APIRouter(
    prefix="/rutas",
    tags=["Comandas de Ruta Moto"],
    dependencies=[Depends(require_operator)],
)


@router.get("", response_model=list[ComandaRutaOut])
def listar_comandas_moto(local_id: Optional[str] = Query(default=None)):
    return list_moto_routes(local_id=local_id)


@router.post("", response_model=ComandaRutaOut, status_code=201)
def crear_comanda_moto(payload: ComandaRutaCreateRequest):
    try:
        return create_moto_route(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
