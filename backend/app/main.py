from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.routes import admin, caja, catalogo, health, pedidos, rutas
from app.core.config import settings

app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="API de La VienesaYa Delivery (Saladillo, Buenos Aires, Argentina)",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

API_V1_PREFIX = "/api/v1"
app.include_router(health.router, prefix=API_V1_PREFIX)
app.include_router(catalogo.router, prefix=API_V1_PREFIX)
app.include_router(pedidos.router, prefix=API_V1_PREFIX)
app.include_router(rutas.router, prefix=API_V1_PREFIX)
app.include_router(caja.router, prefix=API_V1_PREFIX)
app.include_router(admin.router, prefix=API_V1_PREFIX)
