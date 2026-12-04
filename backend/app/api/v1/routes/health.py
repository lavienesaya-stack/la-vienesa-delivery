from fastapi import APIRouter
from app.core.config import settings
from app.core.supabase_client import get_supabase_client

router = APIRouter(prefix="/health", tags=["Health"])


@router.get("")
def healthcheck():
    client = get_supabase_client()
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "env": settings.APP_ENV,
        "timezone": settings.TIMEZONE,
        "supabase_configured": client is not None,
    }
