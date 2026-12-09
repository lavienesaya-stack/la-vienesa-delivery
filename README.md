# La VienesaYa Delivery — Saladillo, Buenos Aires

Plataforma integral de delivery y Centro de Operaciones para las **3 unidades de negocio** de **La Vienesa** en Saladillo, Provincia de Buenos Aires, Argentina:

1. **Shop Shell** (`SHOP_SHELL`) — Ruta 205 y Av. Pereyra (`07:00–23:59`)
2. **Panadería y Pastelería** (`PANADERIA_PASTELERIA`) — Av. Moreno 3100 (`07:00–22:00`)
3. **Restobar** (`RESTOBAR`) — Moreno y Mitre (`07:00–23:59`, corte de cocina `23:00 hs`)

Desplegada de forma unificada en **Vercel** (`https://lavienesaya.com.ar`) con **Frontend React + Vite**, **Backend FastAPI Serverless** (`/api/v1/*`) y **Supabase** (PostgreSQL + RLS + Auth + Realtime + Storage).

---

## Arquitectura y Estructura del Repositorio

```text
├── api/
│   └── index.py                  # Entrypoint FastAPI Serverless para Vercel (/api/*)
├── backend/
│   ├── app/
│   │   ├── api/v1/routes/        # health, catalogo, pedidos, rutas, caja, admin
│   │   ├── core/                 # config, security (JWT + require_operator/admin), supabase_client
│   │   ├── schemas/              # Contratos Pydantic v2
│   │   └── services/             # Reglas de negocio (horarios, perímetro, pedidos, caja, admin)
│   ├── tests/                    # Suite pytest (70 tests)
│   ├── Dockerfile                # Despliegue alternativo Docker / Railway
│   └── requirements.txt
├── frontend/
│   ├── public/logo-lavienesa.png # Logo oficial
│   └── src/
│       ├── App.tsx               # Rutas separadas: / (pública) y /operaciones (protegida + lazy)
│       ├── apps/customer/        # Tienda móvil: carrito unificado, geozona Saladillo y checkout WhatsApp
│       ├── apps/operator/        # Centro de Operaciones PC Windows (5 módulos con React.lazy)
│       ├── components/           # ChunkErrorBoundary para chunks diferidos
│       └── lib/                  # api.ts, supabaseClient.ts, imageCompression.ts
├── supabase/
│   ├── migrations/               # Migraciones 001 a 012 en orden cronológico
│   └── setup_completo_sql_editor.sql  # Script consolidado idempotente (001–012)
├── vercel.json                   # Build SPA + rewrites /api/* -> /api/index.py
├── requirements.txt              # Dependencias Python para Vercel Serverless
├── render.yaml                   # Alternativa de deploy API en Render
└── Lavinienesaya.md              # Documentación técnica integral y estado del proyecto
```

---

## Funcionalidades Principales

### App Cliente Mobile-First (`/`)
- Catálogo en vivo de las **3 unidades de negocio** con fotos (`Supabase Storage`), validación horaria en hora Argentina y bloqueo automático de platos de cocina tras las `23:00 hs`.
- **Carrito unificado multi-unidad** (permite combinar productos de Shop Shell, Panadería y Restobar en un único pedido).
- Cotización automática de envío mediante algoritmo **Ray-Casting** sobre el perímetro urbano de Saladillo (*Dellatorre, Arrospide, M. Ledesma y Tomás Lissalde*) + diccionario local y geocodificación Nominatim.
- Checkout con **cuenta bancaria única** (Alias/CBU copiables) y generación directa de mensaje **WhatsApp** al Centro de Operaciones.
- **Code-splitting:** el bundle inicial de `/` (`~248 kB` / `~77 kB` gzip) excluye `@supabase/supabase-js` y todo el código de `/operaciones`.

### Centro de Operaciones PC Windows (`/operaciones`)
Protegido mediante **Supabase Auth** + validación JWT (`HS256` / `ES256` / `RS256`) + tabla `public.operadores_autorizados` + políticas **RLS**:

1. **Bandeja de Pedidos (`Alt+1`):** recepción instantánea por **Supabase Realtime** (`public.pedidos`) con respaldo automático por polling (`45s` en vivo / `10s` en fallback), alerta visual pulsante + chime sonoro, demora estimada por WhatsApp, ajuste en vivo por falta de stock con recálculo automático y verificación de comprobante (que pasa el pedido a `confirmado`).
2. **Comanda para la Moto (`Alt+2`):** admite únicamente pedidos confirmados, arma circuito estricto **`1° Shop Shell → 2° Panadería → 3° Restobar → 4° Entregas en domicilio`**, calcula efectivo a rendir y ofrece copia WhatsApp + impresión limpia (`@media print`).
3. **Control de Caja y Entregados (`Alt+3`):** contabiliza pedidos confirmados con desglose por ítem en pedidos combinados, soporta cierres separados **`GLOBAL` (`ALL`) vs `LOCAL`** sin colisión (migración `012`), concilia transferencias y exporta CSV.
4. **Configuración y Catálogo (`Alt+4`):**
   - **Bloque A:** edición en vivo de Alias, CBU, Titular, WhatsApp de operaciones y tarifas de envío.
   - **Bloque B:** horarios de atención y corte de cocina por unidad.
   - **Bloque C:** CRUD de productos por comercio con compresión automática de fotos en navegador (`<= 1200px`, WebP/JPEG `<= 1.2 MB`) y subida a Supabase Storage (`productos-fotos`).
5. **Gestión de Operadores (`Alt+5`, exclusivo rol `admin`):** alta, edición de rol (`admin`/`supervisor`/`operador`), activación/desactivación y revocación de accesos con protecciones anti-auto-bloqueo y mínimo de un administrador activo.

---

## Base de Datos (Supabase)

Las migraciones `001` a `012` están en `supabase/migrations/` y consolidadas en un único script idempotente:

1. Abrir el **SQL Editor** de tu proyecto Supabase.
2. Ejecutar [`supabase/setup_completo_sql_editor.sql`](supabase/setup_completo_sql_editor.sql) (incluye núcleo de catálogo, pedidos, RLS, 3 unidades Saladillo, configuración dinámica, persistencia real de rutas/caja, tabla `operadores_autorizados`, bucket público `productos-fotos`, publicación `supabase_realtime` sobre `public.pedidos` y alcance `GLOBAL`/`LOCAL` en `cierres_caja_diario`).
3. Crear al menos un usuario en **Supabase → Authentication → Users** y vincularlo como `admin` activo en `public.operadores_autorizados`.

---

## Desarrollo Local

### 1. Variables de entorno
Copiar `.env.example` a `.env` en la raíz y `frontend/.env.example` a `frontend/.env`, completando las claves de Supabase (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`). **Nunca exponer `SUPABASE_SERVICE_ROLE_KEY` en variables `VITE_*`.**

### 2. Backend FastAPI
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate      # Windows (en Linux/macOS: source .venv/bin/activate)
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 3. Tests Backend (`pytest`)
```bash
cd backend
pytest -v
```

### 4. Frontend React + Vite
```bash
cd frontend
npm install
npm run dev                 # http://localhost:5173
```

### 5. Verificación TypeScript y Build de Producción
```bash
cd frontend
npx tsc --noEmit
npm run build
```

---

## Despliegue Productivo en Vercel (Unificado)

El repositorio está configurado para desplegar **Frontend + Backend en el mismo proyecto de Vercel** (`Root Directory` vacío / raíz del repositorio) usando [`vercel.json`](vercel.json):

- **Variables de entorno en Vercel (*Production*):**
  - Backend: `APP_ENV=production`, `DEBUG=false`, `TIMEZONE=America/Argentina/Buenos_Aires`, `CORS_ORIGINS=https://lavienesaya.com.ar,https://www.lavienesaya.com.ar`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `OPERATOR_ALLOWED_ROLES=admin,operador,supervisor`.
  - Frontend: `VITE_API_URL=/api/v1` *(opcional, es el default productivo)*, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

Para el detalle técnico completo de endpoints, arquitectura, auditoría y hoja de ruta, consultar [`Lavinienesaya.md`](Lavinienesaya.md).
