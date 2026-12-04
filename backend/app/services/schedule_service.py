from datetime import datetime, time
from typing import Optional
from zoneinfo import ZoneInfo

from app.core.config import settings
from app.schemas.catalogo import EstadoHorarioResponse, HorarioLocalSchema


def parse_hhmm(value: str) -> time:
    """Convierte una cadena HH:MM en datetime.time."""
    parts = value.strip().split(":")
    return time(int(parts[0]), int(parts[1]))


def _default_schedule_for_unit(
    local_tipo: str,
    local_codigo: Optional[str] = None,
) -> tuple[time, time, Optional[time]]:
    """Retorna (apertura, cierre, corte_cocina) por unidad de negocio."""
    codigo = (local_codigo or "").upper()
    if codigo in ("RESTOBAR", "RESTOBAR_CENTRO") or local_tipo == "restobar":
        return time(7, 0), time(23, 59), parse_hhmm(settings.RESTOBAR_KITCHEN_CUTOFF)
    if codigo in ("PANADERIA_PASTELERIA", "PANADERIA_CENTRAL") or local_tipo == "panaderia":
        return time(7, 0), time(22, 0), None
    if codigo == "SHOP_SHELL" or local_tipo == "sucursal":
        return time(7, 0), time(23, 59), None
    return time(7, 0), time(22, 0), None


def evaluate_local_schedule(
    local_id: str,
    local_nombre: str,
    local_tipo: str,
    horario: Optional[HorarioLocalSchema] = None,
    now: Optional[datetime] = None,
    local_codigo: Optional[str] = None,
) -> EstadoHorarioResponse:
    """
    Evalúa si el local está abierto y si la cocina está habilitada.
    Regla estricta:
      - SHOP_SHELL (sucursal): 07:00 a 23:59
      - PANADERIA_PASTELERIA (panaderia): 07:00 a 22:00
      - RESTOBAR (restobar): 07:00 a 23:59 con corte de cocina a las 23:00 hs
        (America/Argentina/Buenos_Aires).
    """
    tz = ZoneInfo(settings.TIMEZONE)
    current_dt = (
        now.astimezone(tz)
        if now and now.tzinfo
        else (now.replace(tzinfo=tz) if now else datetime.now(tz))
    )
    current_t = current_dt.time()

    if horario is None:
        apertura, cierre, corte_cocina = _default_schedule_for_unit(local_tipo, local_codigo)
        activo = True
    else:
        apertura = horario.hora_apertura
        cierre = horario.hora_cierre
        corte_cocina = horario.hora_corte_cocina
        if local_tipo == "restobar" and corte_cocina is None:
            corte_cocina = parse_hhmm(settings.RESTOBAR_KITCHEN_CUTOFF)
        activo = horario.activo

    if not activo:
        return EstadoHorarioResponse(
            local_id=local_id,
            local_codigo=local_codigo or "",
            local_nombre=local_nombre,
            local_abierto=False,
            cocina_habilitada=False,
            hora_actual_arg=current_dt.strftime("%H:%M"),
            mensaje="El local se encuentra cerrado hoy.",
        )

    # Soporta rangos normales (apertura <= cierre) y nocturnos que cruzan medianoche
    if apertura <= cierre:
        local_abierto = apertura <= current_t <= cierre
    else:
        local_abierto = current_t >= apertura or current_t <= cierre

    if not local_abierto:
        return EstadoHorarioResponse(
            local_id=local_id,
            local_codigo=local_codigo or "",
            local_nombre=local_nombre,
            local_abierto=False,
            cocina_habilitada=False,
            hora_actual_arg=current_dt.strftime("%H:%M"),
            mensaje=f"Local cerrado. Horario: {apertura.strftime('%H:%M')} a {cierre.strftime('%H:%M')} hs.",
        )

    cocina_habilitada = True
    mensaje = "Local y cocina abiertos." if local_tipo == "restobar" else "Local abierto."
    if corte_cocina is not None and current_t >= corte_cocina:
        cocina_habilitada = False
        mensaje = (
            f"Cocina cerrada después de las {corte_cocina.strftime('%H:%M')} hs. "
            "Solo disponibles bebidas y productos sin cocina."
        )

    return EstadoHorarioResponse(
        local_id=local_id,
        local_codigo=local_codigo or "",
        local_nombre=local_nombre,
        local_abierto=True,
        cocina_habilitada=cocina_habilitada,
        hora_actual_arg=current_dt.strftime("%H:%M"),
        mensaje=mensaje,
    )


def validate_items_against_schedule(
    items_require_kitchen: list[bool],
    estado_horario: EstadoHorarioResponse,
) -> tuple[bool, str]:
    """Valida que no se pidan ítems que requieren cocina fuera del horario habilitado."""
    if not estado_horario.local_abierto:
        return False, estado_horario.mensaje
    if any(items_require_kitchen) and not estado_horario.cocina_habilitada:
        return False, estado_horario.mensaje
    return True, "OK"
