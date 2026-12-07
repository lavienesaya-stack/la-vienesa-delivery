from datetime import datetime
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response

from app.core.config import settings
from app.core.security import require_operator
from app.schemas.operaciones import CierreCajaOut, CierreCajaRequest
from app.services.operations_service import (
    calculate_daily_cash_close,
    close_daily_cash,
    export_daily_cash_csv,
)

router = APIRouter(
    prefix="/caja",
    tags=["Cierre de Caja Diario"],
    dependencies=[Depends(require_operator)],
)
ARG_TZ = ZoneInfo(settings.TIMEZONE)


def _today_arg() -> str:
    return datetime.now(ARG_TZ).strftime("%Y-%m-%d")


@router.get("/resumen", response_model=CierreCajaOut)
def resumen_caja_diaria(
    local_id: Optional[str] = Query(default=None),
    fecha_operativa: Optional[str] = Query(default=None),
):
    fecha = fecha_operativa or _today_arg()
    return calculate_daily_cash_close(local_id=local_id, fecha_operativa=fecha)


@router.post("/cerrar", response_model=CierreCajaOut)
def cerrar_caja_diaria(payload: CierreCajaRequest):
    return close_daily_cash(payload)


@router.get("/exportar-csv")
def exportar_caja_csv(
    local_id: Optional[str] = Query(default=None),
    fecha_operativa: Optional[str] = Query(default=None),
):
    fecha = fecha_operativa or _today_arg()
    csv_content = export_daily_cash_csv(local_id=local_id, fecha_operativa=fecha)
    return Response(
        content=csv_content,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="cierre_caja_{fecha}.csv"'
        },
    )
