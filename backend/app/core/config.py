from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_ENV_PATH = Path(__file__).resolve().parents[3] / ".env"


class Settings(BaseSettings):
    """Configuración global de La VienesaYa Delivery cargada desde variables de entorno."""

    APP_NAME: str = "La VienesaYa Delivery API"
    APP_ENV: str = "development"
    DEBUG: bool = True
    TIMEZONE: str = "America/Argentina/Buenos_Aires"
    CORS_ORIGINS: str = (
        "http://localhost:5173,http://127.0.0.1:5173,"
        "https://lavienesaya.com.ar,https://www.lavienesaya.com.ar"
    )

    # Supabase (siempre desde entorno, nunca hardcodeados)
    SUPABASE_URL: str = ""
    SUPABASE_ANON_KEY: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    SUPABASE_JWT_SECRET: str = ""

    # Autorización de operadores del Centro de Operaciones
    OPERATOR_ALLOWED_ROLES: str = "admin,operador,supervisor"
    OPERATOR_ALLOWED_EMAILS: str = ""

    # Reglas de negocio Saladillo
    RESTOBAR_KITCHEN_CUTOFF: str = "23:00"
    WHATSAPP_ADMIN_PHONE: str = "5492344000000"
    WHATSAPP_OPERACIONES: str = "5492344400000"
    DEFAULT_DELIVERY_FEE_INSIDE: float = 1500.0
    DEFAULT_DELIVERY_FEE_OUTSIDE: float = 2500.0
    DELIVERY_SURCHARGE_OUTSIDE: float = 1000.0
    NOMINATIM_ENABLED: bool = True

    # Datos bancarios para transferencia
    BANK_ALIAS: str = "LAVIENESA.SALADILLO"
    BANK_CBU: str = "0000000000000000000000"
    BANK_TITULAR: str = "La Vienesa S.R.L."

    model_config = SettingsConfigDict(
        env_file=str(ROOT_ENV_PATH),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def operator_allowed_roles_set(self) -> set[str]:
        return {
            role.strip().lower()
            for role in self.OPERATOR_ALLOWED_ROLES.split(",")
            if role.strip()
        }

    @property
    def operator_allowed_emails_set(self) -> set[str]:
        return {
            email.strip().lower()
            for email in self.OPERATOR_ALLOWED_EMAILS.split(",")
            if email.strip()
        }


settings = Settings()
