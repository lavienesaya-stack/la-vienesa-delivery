# La VienesaYa Delivery — Saladillo, Buenos Aires

Sistema integral de delivery y gestión operativa para **La VienesaYa** (Saladillo, Provincia de Buenos Aires, Argentina), conectado a **Supabase** y estructurado sobre un núcleo compartido escalable para control de ventas por local, stock de depósito central/sucursales y administración general.

## Estructura del Proyecto

- `supabase/`: Migraciones SQL en orden (`001_core_schema.sql`, `002_delivery_operations.sql`, `003_rls_and_functions.sql`, `004_saladillo_base.sql`).
- `backend/`: API en Python + FastAPI con reglas de negocio (horarios por local, corte de cocina Restobar 23:00 hs, cálculo automático de perímetro Saladillo, ajuste por falta de stock con recálculo, resumen WhatsApp, comandas de moto y cierre de caja diario).
- `frontend/`: Aplicación React + TypeScript + Vite + Tailwind CSS con dos modos integrados:
  - **Cliente (Mobile-First)**: selección de local, catálogo, validación de dirección en perímetro y envío por WhatsApp.
  - **Operador (PC Windows)**: tablero de pedidos, edición rápida por falta de stock, comanda de ruta para moto y cierre de caja diario.

## Configuración Inicial

1. Copiar `.env.example` a `.env` en la raíz (y `frontend/.env.example` a `frontend/.env`) y completar las credenciales de Supabase (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`).
2. Aplicar las migraciones SQL de `supabase/migrations/` (`001` a `004`) en orden en el proyecto Supabase.
3. Backend:
   ```bash
   cd backend
   python -m venv .venv
   .venv\Scripts\activate
   pip install -r requirements.txt
   uvicorn app.main:app --reload --port 8000
   ```
4. Tests Backend:
   ```bash
   cd backend
   pytest -v
   ```
5. Frontend:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
