from typing import Optional
from supabase import Client, create_client
from app.core.config import settings

_supabase_client: Optional[Client] = None


def get_supabase_client() -> Optional[Client]:
    """Retorna un cliente singleton de Supabase si las credenciales están configuradas."""
    global _supabase_client
    if _supabase_client is not None:
        return _supabase_client

    api_key = settings.SUPABASE_SERVICE_ROLE_KEY or settings.SUPABASE_ANON_KEY
    if not settings.SUPABASE_URL or not api_key or api_key.startswith("REEMPLAZAR"):
        return None

    _supabase_client = create_client(settings.SUPABASE_URL, api_key)
    return _supabase_client
