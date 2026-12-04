from fastapi import APIRouter, HTTPException
from app.schemas.operaciones import ComandaRutaCreateRequest, ComandaRutaOut
from app.services.operations_service import create_moto_route

router = APIRouter(prefix="/rutas", tags=["Comandas de Ruta Moto"])


@router.post("", response_model=ComandaRutaOut, status_code=201)
def crear_comanda_moto(payload: ComandaRutaCreateRequest):
    try:
        return create_moto_route(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
