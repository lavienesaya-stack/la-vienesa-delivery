from datetime import datetime, time
from zoneinfo import ZoneInfo

from app.schemas.catalogo import HorarioLocalSchema
from app.services.schedule_service import evaluate_local_schedule, validate_items_against_schedule

ARG_TZ = ZoneInfo("America/Argentina/Buenos_Aires")


def test_restobar_kitchen_open_at_22_59():
    dt = datetime(2026, 12, 3, 22, 59, tzinfo=ARG_TZ)
    estado = evaluate_local_schedule(
        local_id="loc-1",
        local_nombre="Restobar",
        local_tipo="restobar",
        local_codigo="RESTOBAR",
        now=dt,
    )
    assert estado.local_abierto is True
    assert estado.cocina_habilitada is True

    ok, _ = validate_items_against_schedule([True, False], estado)
    assert ok is True


def test_restobar_kitchen_closed_after_23_00():
    dt = datetime(2026, 12, 3, 23, 5, tzinfo=ARG_TZ)
    estado = evaluate_local_schedule(
        local_id="loc-1",
        local_nombre="Restobar",
        local_tipo="restobar",
        local_codigo="RESTOBAR",
        now=dt,
    )
    assert estado.local_abierto is True
    assert estado.cocina_habilitada is False

    ok_cocina, msg = validate_items_against_schedule([True], estado)
    assert ok_cocina is False
    assert "23:00" in msg

    ok_bebida, _ = validate_items_against_schedule([False], estado)
    assert ok_bebida is True


def test_restobar_kitchen_closed_at_exact_23_00():
    dt = datetime(2026, 12, 3, 23, 0, tzinfo=ARG_TZ)
    estado = evaluate_local_schedule(
        local_id="loc-1",
        local_nombre="Restobar",
        local_tipo="restobar",
        local_codigo="RESTOBAR",
        now=dt,
    )
    assert estado.local_abierto is True
    assert estado.cocina_habilitada is False


def test_panaderia_closed_late_night():
    dt = datetime(2026, 12, 3, 22, 0, tzinfo=ARG_TZ)
    horario = HorarioLocalSchema(
        dia_semana=3,
        hora_apertura=time(7, 30),
        hora_cierre=time(21, 30),
        hora_corte_cocina=None,
    )
    estado = evaluate_local_schedule(
        local_id="loc-2",
        local_nombre="Panadería y Pastelería",
        local_tipo="panaderia",
        horario=horario,
        now=dt,
    )
    assert estado.local_abierto is False
    assert estado.cocina_habilitada is False


def test_panaderia_default_schedule_07_to_22():
    dt_open = datetime(2026, 12, 3, 22, 0, tzinfo=ARG_TZ)
    dt_closed = datetime(2026, 12, 3, 22, 1, tzinfo=ARG_TZ)

    estado_open = evaluate_local_schedule(
        local_id="loc-2",
        local_nombre="Panadería y Pastelería",
        local_tipo="panaderia",
        local_codigo="PANADERIA_PASTELERIA",
        now=dt_open,
    )
    estado_closed = evaluate_local_schedule(
        local_id="loc-2",
        local_nombre="Panadería y Pastelería",
        local_tipo="panaderia",
        local_codigo="PANADERIA_PASTELERIA",
        now=dt_closed,
    )
    assert estado_open.local_abierto is True
    assert estado_closed.local_abierto is False


def test_shop_shell_default_schedule_07_to_23_59():
    dt_early = datetime(2026, 12, 3, 6, 59, tzinfo=ARG_TZ)
    dt_late = datetime(2026, 12, 3, 23, 30, tzinfo=ARG_TZ)

    estado_early = evaluate_local_schedule(
        local_id="loc-3",
        local_nombre="Shop Shell",
        local_tipo="sucursal",
        local_codigo="SHOP_SHELL",
        now=dt_early,
    )
    estado_late = evaluate_local_schedule(
        local_id="loc-3",
        local_nombre="Shop Shell",
        local_tipo="sucursal",
        local_codigo="SHOP_SHELL",
        now=dt_late,
    )
    assert estado_early.local_abierto is False
    assert estado_late.local_abierto is True
    assert estado_late.cocina_habilitada is True
