# Lavinienesaya.md — Estado Técnico Integral del Proyecto **La VienesaYa Delivery**

> **Última actualización verificada:** 9 de diciembre de 2026 (sobre commit `2dcb43a` + rediseño integral UI/UX Pro Max de `/` y `/operaciones`).  
> **Propósito de este documento:** Brindar una fotografía técnica completa, precisa y verificada en código del estado real del proyecto **La VienesaYa Delivery** (Saladillo, Provincia de Buenos Aires, Argentina), cubriendo arquitectura, despliegue unificado en Vercel, seguridad con Supabase Auth + RLS, base de datos y Storage, reglas de negocio implementadas en Backend y Frontend, pruebas verificadas, deuda técnica real y hoja de ruta priorizada.

---

## 1. Resumen Ejecutivo del Estado Actual

- **Proyecto:** **La VienesaYa Delivery** — Plataforma unificada de pedidos delivery y Centro de Operaciones para las 3 unidades de negocio de La Vienesa en Saladillo, Buenos Aires:
  1. **Shop Shell** (`SHOP_SHELL`, *Ruta 205 y Av. Pereyra*, `07:00–23:59`).
  2. **Panadería y Pastelería** (`PANADERIA_PASTELERIA`, *Av. Moreno 3100*, `07:00–22:00`).
  3. **Restobar** (`RESTOBAR`, *Moreno y Mitre*, `07:00–23:59`, corte de cocina `23:00 hs`).
- **Arquitectura actual:** Full-Stack desacoplada en código (`Frontend SPA React/Vite` + `Backend REST API FastAPI` + `PostgreSQL/Auth/Storage en Supabase`), **unificada bajo un mismo dominio productivo en Vercel** (`lavienesaya.com.ar` sirve la SPA en `/` y `/operaciones`, y enruta `/api/*` hacia la función serverless Python `api/index.py` que expone la app FastAPI).
- **Repositorio Git:**
  - Rama activa: `main` sincronizada con `origin/main` (desplegado automáticamente en Vercel).
  - Remoto: `https://github.com/lavienesaya-stack/la-vienesa-delivery.git`.
  - Últimos commits destacados: `e88d3d2` (code-splitting `React.lazy`), `688756a` (Supabase Realtime), `3b16c87` (cierre de los 4 ítems de Prioridad Alta), `ff917e7` (panel de gestión de operadores), `2dcb43a` (polígono real OSM + mapa interactivo Leaflet + `README.md`) y el rediseño integral **UI UX Pro Max** de App Cliente (`/`) y Centro de Operaciones (`/operaciones`).
- **Dominio y DNS:**
  - `lavienesaya.com.ar` y `www.lavienesaya.com.ar` configurados en **Vercel** (`ns1.vercel-dns.com`, `ns2.vercel-dns.com`).
- **Base de Datos, Auth, Realtime y Storage (Supabase):**
  - Proyecto: `https://odefropefuoiqkqtfgbo.supabase.co`.
  - **12 migraciones SQL versionadas** (`001` a `012`) y consolidadas en un único script idempotente `supabase/setup_completo_sql_editor.sql` (hasta `012_cierres_caja_alcance_global.sql` inclusive, ya aplicada y verificada en producción).
  - Persistencia real implementada para **locales, horarios, categorías, productos (con foto en Storage), configuración del sistema, pedidos (con Realtime en `supabase_realtime` y lecturas relacionales/batch sin `N+1`), ítems, auditoría, comandas de ruta, cierres de caja (con alcance `GLOBAL` vs `LOCAL` sin colisión) y operadores autorizados**, manteniendo respaldos seguros en memoria para tests unitarios y operación offline.
- **Estado de calidad y auditoría productiva verificados (09/12/2026):**
  - **Backend (`pytest -v`):** **81/81 tests aprobados** en `26.18s` (Python `3.14.4`, `pytest 8.4.2`, 3 warnings menores de deprecación de `httpx`/`supabase`).
  - **Frontend (`npx tsc --noEmit && npm run build`):** **Compilación TypeScript y bundle Vite 5.4.21 exitosa sin warnings** en `5.93s` (`1654` módulos transformados):
    - **Chunk inicial App Cliente (`/`):** `dist/assets/index-YDvnRAxA.js` **`266.92 kB`** (**`81.62 kB` gzip**) — sin incluir `leaflet`, `@supabase/supabase-js` ni código de `/operaciones`.
    - **Chunk diferido Mapa Interactivo (`/` checkout):** `SaladilloMapPicker` (`152.58 kB` JS / `44.83 kB` gzip + `15.04 kB` CSS) cargado bajo demanda con `React.lazy` + `Suspense` + `ChunkErrorBoundary`.
    - **Chunks diferidos (`/operaciones`):** `supabaseClient` (`233.03 kB`), `AdminConfigCatalogPanel` + `imageCompression` (`45.35 kB`), `OrdersBoard` (`26.70 kB`), `OperatorDashboard` + `useOrdersRealtime` (`25.21 kB`), `MotoDispatchPanel` (`19.13 kB`), `OperatorsAdminPanel` (`19.05 kB`), `DailyCashClosePanel` (`17.54 kB`), `OperatorLogin` (`7.21 kB`), `orderUtils` (`5.06 kB`), `OperatorAuthGuard` (`2.23 kB`).
  - **Producción auditada en vivo (`https://lavienesaya.com.ar` + Supabase):** SPA `/` y `/operaciones` → `HTTP 200`; `/api/v1/health` → `supabase_configured: true`; `/api/v1/pedidos` y `/api/v1/admin/configuracion` → `HTTP 401` sin token y `HTTP 200` con token de operador (`lavienesaya@gmail.com` activo como `admin` en `public.operadores_autorizados`); 12 migraciones (`001`–`012`), 14 tablas con RLS, 12 políticas RLS, publicación `supabase_realtime` sobre `public.pedidos`, índices únicos parciales `uq_cierres_caja_global_fecha` / `uq_cierres_caja_local_fecha` y bucket público `productos-fotos` verificados en producción.

---

## 2. Evolución Cronológica Reciente (Hitos Implementados)

Desde la versión base inicial (`ba55de1`), el sistema incorporó 18 hitos/commits clave que resolvieron los bloqueantes productivos, elevaron la precisión operativa/geográfica y consolidaron el sistema de diseño:

| Commit | Hito / Cambio Principal |
|---|---|
| `ba55de1` → `d2f803f` | Arquitectura inicial FastAPI + Vite React + Supabase, dominio `lavienesaya.com.ar` y CORS. |
| `7f28534` | Módulo administrativo de **Configuración, Horarios y Catálogo** (Bloques A, B y C), migración `007_configuracion_y_catalogo_admin.sql` y artefactos de deploy HTTPS (`render.yaml`, `Dockerfile`, `railway.json`). |
| `e772e16` | Reemplazo del logo oficial **La Vienesa YA!** (`frontend/public/logo-lavienesa.png`) en headers de Cliente y Operador. |
| `7722c67` → `77add9a` | **Unificación de Frontend + FastAPI en Vercel gratuito** bajo el mismo dominio (`vercel.json` en raíz con `"framework": null`, `api/index.py`, `requirements.txt` en raíz y exclusión de `/api/` en rewrite SPA). |
| `7386815` | Exclusión de archivos fuente CorelDRAW (`*.cdr`) en `.gitignore`. |
| `c9cf42a` | **Persistencia real en Supabase** para catálogo (`locales`, `categorias`, `productos`, `horarios_local`), comandas de ruta (`comandas_ruta`, `comanda_paradas`) y cierres de caja (`cierres_caja_diario` con desglose por ítem en pedidos combinados) + migración `008`. |
| `acd7a63` | **Separación de rutas** (`/` pública vs `/operaciones` protegida con `react-router-dom`) y **autenticación/autorización de operadores** vía Supabase Auth + JWT + tabla `operadores_autorizados` + políticas RLS (migración `009`). |
| `35bca6c` → `0bb1cd5` | Soporte para validación de tokens **ES256/RS256** contra Supabase Auth API (`/auth/v1/user` / `auth.get_user`) y caché inmediato del `access_token` en frontend tras login. |
| `a9c0c77` | **Fotos de productos**: columna `imagen_url`, bucket público `productos-fotos` en Supabase Storage (migración `010`), subida multipart desde Bloque C y renderizado en menú cliente. |
| `a3d8ef3` → `0bfd330` | Ajustes visuales mobile-first en App Cliente (header, filtros, footer con enlace discreto *Acceso Operadores*, badge de comprobante centrado y botón WhatsApp en checkout). |
| `d8db777` | **Polling ágil cada 10 segundos** + **alerta visual pulsante y notificación sonora** (Web Audio API con botón `Sonido ON/OFF`) para nuevos pedidos en el Centro de Operaciones. |
| `de0a747` | **Regla de negocio operativa crítica:** confirmar comprobante pasa automáticamente el pedido a `confirmado`, y **solo pedidos confirmados** habilitan el despacho en **Comanda Moto** y contabilizan en **Control de Caja**. |
| `e88d3d2` | **Code-splitting frontend (`React.lazy` + `Suspense`) y auditoría productiva:** extracción de `OperatorAuthGuard.tsx`, carga diferida de `/operaciones` y de los 4 módulos de `OperatorDashboard`, desacople dinámico de `supabaseClient` en `api.ts` (chunk inicial `/` reducido de `604.04 kB` a `244.13 kB` sin `@supabase/supabase-js`) y validación en vivo de Vercel + Supabase. |
| `688756a` | **Supabase Realtime en Centro de Operaciones (`011_realtime_pedidos.sql`):** publicación `supabase_realtime` + `REPLICA IDENTITY FULL` en `public.pedidos`, hook `useOrdersRealtime.ts` con debounce `450ms`, sincronización JWT (`realtime.setAuth`), indicador `En vivo` / `Respaldo (10s)` / `Pausado`, deduplicación en vuelo y polling inteligente (`45s` en vivo / `10s` en fallback). |
| `3b16c87` | **Cierre de los 4 ítems de Prioridad Alta (`012_cierres_caja_alcance_global.sql`):** eliminación de consultas `N+1` en `order_service` y `operations_service` (`select("*, pedido_items(*)")` / batch `.in_()`), separación de cierres de caja `GLOBAL` vs `LOCAL` con índices únicos parciales, compresión automática de fotos `<canvas>` (`<= 1200px`, WebP/JPEG `<= 1.2 MB`) en Bloque C, alineación de KPI `Facturación confirmada` con `CONFIRMED_CASH_STATES` y `ChunkErrorBoundary` en todos los `<Suspense>`. |
| `ff917e7` | **Panel de Gestión de Operadores (`admin`):** dependencia `require_admin_operator` (`403` para no-admin), endpoints `/api/v1/admin/me` y CRUD `/api/v1/admin/operadores` con protección anti-auto-bloqueo y último admin activo, pestaña lazy `OperatorsAdminPanel.tsx` (`Alt+5`) y 6 tests nuevos en `test_operators_admin.py` (`70/70` tests). |
| `2dcb43a` | **Polígono real OSM de Saladillo + Mapa interactivo Leaflet + `README.md`:** reemplazo del rectángulo aproximado por los 4 vértices reales de OpenStreetMap (Dellatorre, Lissalde, M. Ledesma y Arrospide), `perimetro_poligono` expuesto en `GeoCheckResponse`, componente lazy `SaladilloMapPicker.tsx` con pin arrastrable, clic en mapa y GPS en `AddressZoneChecker.tsx`, `README.md` reescrito al estado actual y `11` tests geográficos nuevos (`81/81` tests). |
| `09/12/2026` | **Rediseño integral UI/UX Pro Max (`/` y `/operaciones`) + Pre-Delivery Checklist:** tokens semánticos en `index.css` (`--lv-*`, `:focus-visible` AA, `prefers-reduced-motion`, `scroll-padding-bottom`, `cursor-pointer`, `tabular-nums`), refinamiento mobile-first de App Cliente (reloj Argentina visible, filtro explícito `Todas (3)`, flujo de checkout en 3 pasos, 4 medios de pago —Transferencia, Efectivo con vuelto, Mercado Pago y Débito— y contraste >= `4.5:1`), y refinamiento de alta densidad del Centro de Operaciones PC Windows (semántica visual por estado/comprobante, atajos `Alt+1`–`Alt+5` visibles, modal `Escape`/`role="dialog"`, cero emojis UI y code-splitting intacto). |

---

## 3. Stack Tecnológico y Arquitectura de Despliegue

### 3.1 Estrategia de Despliegue Productivo (Vercel Unificado)
Actualmente el proyecto está preparado para correr **100% en Vercel (plan gratuito) en el mismo dominio (`https://lavienesaya.com.ar`)**, eliminando problemas de CORS y costo de hosting separado para el backend:

- **Configuración raíz (`vercel.json`):**
  - `"framework": null` (desactiva la autodetección conflictiva de FastAPI en raíz).
  - `"buildCommand": "cd frontend && npm install && npm run build"`
  - `"outputDirectory": "frontend/dist"`
  - Rewrites:
    - `/api/(.*)` → `/api/index.py` (Vercel Python Serverless Function).
    - `/((?!api/).*)` → `/index.html` (SPA fallback para React Router `/` y `/operaciones`).
- **Entrypoint Serverless (`api/index.py`):** agrega `backend/` a `sys.path` y exporta `from app.main import app`.
- **Dependencias Python para Vercel (`requirements.txt` en raíz):** replica las dependencias productivas del backend (`fastapi`, `uvicorn[standard]`, `pydantic`, `pydantic-settings`, `supabase`, `python-dotenv`, `python-multipart`, `PyJWT`, `tzdata`, `httpx`).
- **Cliente HTTP Frontend (`frontend/src/lib/api.ts`):** resuelve `API_BASE` automáticamente como `import.meta.env.VITE_API_URL || (import.meta.env.PROD ? "/api/v1" : "http://localhost:8000/api/v1")`.
- **Opciones alternativas listas si se migra el backend a servidor dedicado:**
  - **Render:** `render.yaml` (`rootDir: backend`, `healthCheckPath: /api/v1/health`).
  - **Railway / Docker:** `backend/Dockerfile` (`python:3.12-slim`) y `backend/railway.json`.
  - **Frontend aislado en Vercel:** `frontend/vercel.json`.

### 3.2 Frontend
- **Core:** React `^18.3.1`, TypeScript `^5.6.3`, Vite `^5.4.11`.
- **Enrutamiento, Auth y Mapas:** `react-router-dom ^7.18.7`, `@supabase/supabase-js ^2.120.0`, `leaflet ^1.9.4` (estos dos últimos aislados en chunks diferidos fuera del bundle inicial de `/`).
- **Estilos e Íconos:** Tailwind CSS `^3.4.15`, PostCSS `^8.4.49`, Autoprefixer `^10.4.20`, `lucide-react ^0.460.0`.
- **Tipografías e identidad:** `Fraunces`, `Plus Jakarta Sans`, `JetBrains Mono` en `frontend/index.html`; logotipo oficial en `frontend/public/logo-lavienesa.png`.

### 3.3 Backend
- **Runtime y Framework:** Python (`3.14.4` en entorno local Windows; `3.12-slim` en Docker) + **FastAPI** (`>=0.115.0,<1.0.0`) + **Uvicorn** (`>=0.32.0,<1.0.0`).
- **Validación y Config:** Pydantic `>=2.9.0,<3.0.0`, `pydantic-settings >=2.6.0,<3.0.0`, `python-dotenv >=1.0.1,<2.0.0`.
- **Auth, Archivos, HTTP y DB:** `PyJWT >=2.9.0,<3.0.0`, `python-multipart >=0.0.9,<1.0.0`, `supabase >=2.10.0,<3.0.0`, `httpx >=0.27.2,<1.0.0`, `tzdata >=2024.2`.
- **Testing:** `pytest >=8.3.0,<9.0.0` + `fastapi.testclient.TestClient`.

### 3.4 Variables de Entorno Requeridas

#### Backend / Vercel Serverless (`.env` local y Environment Variables en Vercel)
- **Aplicación:** `APP_NAME`, `APP_ENV`, `DEBUG`, `TIMEZONE` (`America/Argentina/Buenos_Aires`), `CORS_ORIGINS`.
- **Supabase:** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` (opcional; si falta o el token usa ES256/RS256, valida contra Supabase Auth API).
- **Seguridad Operadores:** `OPERATOR_ALLOWED_ROLES` (default `"admin,operador,supervisor"`), `OPERATOR_ALLOWED_EMAILS` (lista separada por comas opcional).
- **Reglas de Negocio (fallback inicial, sobrescribible desde Bloque A/B):** `RESTOBAR_KITCHEN_CUTOFF` (`"23:00"`), `WHATSAPP_ADMIN_PHONE`, `WHATSAPP_OPERACIONES`, `DEFAULT_DELIVERY_FEE_INSIDE` (`1500`), `DEFAULT_DELIVERY_FEE_OUTSIDE` (`2500`), `DELIVERY_SURCHARGE_OUTSIDE` (`1000.0`), `NOMINATIM_ENABLED` (`true`), `BANK_ALIAS`, `BANK_CBU`, `BANK_TITULAR`.

#### Frontend (`frontend/.env` local y Vercel)
- `VITE_API_URL` (local: `http://localhost:8000/api/v1`; producción unificada en Vercel: `/api/v1` o vacío para usar default productivo).
- `VITE_SUPABASE_URL` (`https://odefropefuoiqkqtfgbo.supabase.co`).
- `VITE_SUPABASE_ANON_KEY` (clave pública `anon`).

---

## 4. Arquitectura de Seguridad y Autenticación de Operadores

El acceso al Centro de Operaciones está aislado del público tanto en UI como en API y base de datos:

1. **Separación de rutas en Frontend (`frontend/src/App.tsx`):**
   - `/` (y cualquier ruta no reconocida `*`): renderiza **`CustomerApp`** (tienda móvil pública). No existe botón visible de cambio de modo en cabecera; el acceso al panel está en un enlace discreto *"Acceso Operadores"* en el footer hacia `/operaciones`.
   - `/operaciones` y `/operaciones/*`: protegidas por **`OperatorAuthGuard`**, que consulta `supabase.auth.getSession()` y escucha `onAuthStateChange`. Sin sesión válida muestra **`OperatorLogin`** (login email + contraseña contra `supabase.auth.signInWithPassword`).
2. **Inyección de JWT y caché de sesión (`frontend/src/lib/supabaseClient.ts` y `api.ts`):**
   - `supabaseClient.ts` mantiene `cachedAccessToken` sincronizado por `onAuthStateChange` para evitar condiciones de carrera inmediatamente después de iniciar sesión.
   - `authRequest()` adjunta `Authorization: Bearer <token>` a todas las llamadas privadas (`/pedidos` GET/PATCH, `/rutas`, `/caja`, `/admin`).
   - Respuestas `401`/`403` disparan el evento global `lavienesa:auth-error` (`AUTH_ERROR_EVENT`), mostrando alerta en `OperatorDashboard` y forzando cierre de sesión ante `401`.
3. **Verificación híbrida de JWT y autorización en Backend (`backend/app/core/security.py`):**
   - Dependencia `require_operator` aplicada a los routers completos `/admin`, `/rutas`, `/caja` y a los endpoints operativos de `/pedidos` (`GET /pedidos`, `PATCH .../ajuste-stock`, `PATCH .../estado`, `PATCH .../comprobante`).
   - `verify_supabase_token()` inspecciona el header del JWT:
     - Si el algoritmo es `HS256` y `SUPABASE_JWT_SECRET` está configurado, valida firma/expiración/audience localmente con `PyJWT`.
     - Si el algoritmo es asimétrico (`ES256`/`RS256`, estándar actual en Supabase) o no hay `SUPABASE_JWT_SECRET`, valida remotamente vía `sb_client.auth.get_user(token)` con fallback directo HTTP a `GET {SUPABASE_URL}/auth/v1/user`.
   - `is_authorized_operator()` autoriza al usuario autenticado si cumple **al menos una** de estas 3 fuentes (si no cumple ninguna, devuelve `403 Forbidden`):
     1. Su email figura en `OPERATOR_ALLOWED_EMAILS`.
     2. Sus claims `app_metadata.role(s)` o `user_metadata.role(s)` coinciden con `OPERATOR_ALLOWED_ROLES`.
     3. Existe un registro activo (`activo = TRUE`) en `public.operadores_autorizados` por `user_id` o `email` (case-insensitive).
4. **Protección a nivel PostgreSQL y Storage (`009_operadores_y_rls_seguridad.sql` y `010_producto_imagen.sql`):**
   - Función `SECURITY DEFINER` `public.fn_es_operador_autorizado()` usada en políticas RLS para `pedidos`, `pedido_items`, `pedido_eventos_auditoria`, `comandas_ruta`, `comanda_paradas`, `cierres_caja_diario` y escritura en bucket `productos-fotos`.

---

## 5. Estructura Completa del Código y Reglas de Negocio

### 5.1 Raíz del Repositorio (`d:\LAVIENESAYA\`)
- `vercel.json`, `api/index.py`, `requirements.txt`: configuración de deploy unificado Frontend + FastAPI en Vercel.
- `render.yaml`: manifiesto alternativo para despliegue de API en Render.
- `.env` / `.env.example`: variables de entorno del backend.
- `.gitignore`: excluye `.env`, `.venv/`, `__pycache__/`, `node_modules/`, `frontend/dist/`, `*.cdr`, etc.
- `README.md`: documentación actualizada de arquitectura, deploy unificado en Vercel, 12 migraciones (`001`–`012`), 5 módulos operativos, seguridad y comandos locales/tests.
- `Lavinienesaya.md`: este documento de estado técnico integral.
- Assets locales de diseño: `LV fondo oscuro.png` (y archivos `.cdr` locales ignorados por Git).

### 5.2 Backend FastAPI (`d:\LAVIENESAYA\backend\`)

#### Núcleo y Schemas
- `app/main.py`: instancia FastAPI v`1.0.0`, `CORSMiddleware` y registro de 6 routers bajo `/api/v1`: `health`, `catalogo`, `pedidos`, `rutas`, `caja`, `admin`.
- `app/core/config.py`: `Settings(BaseSettings)` con carga desde `../../.env` y helpers `cors_origins_list`, `operator_allowed_roles_set`, `operator_allowed_emails_set`.
- `app/core/security.py`: `OperatorPrincipal`, `verify_supabase_token`, `is_authorized_operator`, `require_operator`.
- `app/core/supabase_client.py`: cliente singleton lazy (`SUPABASE_SERVICE_ROLE_KEY` prioritaria, fallback `SUPABASE_ANON_KEY`; devuelve `None` si no está configurado).
- `app/schemas/`:
  - `catalogo.py`: `HorarioLocalSchema`, `LocalSchema`, `EstadoHorarioResponse`, `ProductoSchema` (incluye `imagen_url`).
  - `admin.py`: `ConfiguracionSistemaSchema`, `HorarioUnidadAdminUpdate`/`Out` (validador estricto `HH:MM`), `CategoriaOut`, `ProductoAdminCreate`/`Update` (con `imagen_url`).
  - `geo.py`: `GeoCheckRequest`, `GeoCheckResponse` (incluye `tarifa_estandar` y `perimetro_poligono: list[list[float]]` en formato `[lat, lng]` como fuente única de verdad para el mapa).
  - `pedido.py`: `PedidoItemCreate`/`Out`, `PedidoCreateRequest`, `AjusteStockRequest`, `PedidoEstadoUpdateRequest`, `ComprobanteUpdateRequest`, `PedidoOut`, `ConfigPagoResponse`.
  - `operaciones.py`: `PasoRetiroOut`, `ParadaComandaOut`, `ComandaRutaCreateRequest`/`Out`, `CierreCajaRequest`/`Out`.

#### Servicios de Reglas de Negocio (`app/services/`)
1. **`catalog_service.py` (765 líneas):**
   - Lectura real desde Supabase de `public.locales` + `public.horarios_local` (día actual en hora Argentina), `public.categorias` y `public.productos` (con `imagen_url`).
   - Calcula `disponible_ahora` en tiempo real evaluando el horario vigente de la unidad y el corte de cocina del Restobar.
   - Fallback limpio a `admin_service` / `DEFAULT_LOCALES`, `DEFAULT_CATEGORIES`, `DEFAULT_PRODUCTOS` ante ausencia de cliente o error de red.
   - Mapeo de códigos legados (`PANADERIA_CENTRAL → PANADERIA_PASTELERIA`, `RESTOBAR_CENTRO → RESTOBAR`).
2. **`schedule_service.py` (122 líneas):**
   - Evalúa rangos horarios en `America/Argentina/Buenos_Aires` (soporta incluso rangos que cruzan medianoche).
   - Reglas por defecto: `SHOP_SHELL` (`07:00–23:59`), `PANADERIA_PASTELERIA` (`07:00–22:00`), `RESTOBAR` (`07:00–23:59`, corte de cocina a las `23:00` inclusive: `current_t >= corte_cocina` deshabilita `cocina_habilitada` y bloquea ítems con `requiere_cocina=True`).
3. **`zone_service.py`:**
   - Algoritmo **Ray-Casting** (`point_in_polygon`) contra el **polígono real georreferenciado en OpenStreetMap** de Saladillo (cuadrante rotado ~45° delimitado por las 4 intersecciones exactas: Norte *Av. Juan Carlos Dellatorre × Tomás Lissalde* `[-35.6113860, -59.7688469]`, Este *Tomás Lissalde × Av. Máximo Ledesma* `[-35.6268066, -59.7479673]`, Sur *Av. Máximo Ledesma × Carlos Arrospide* `[-35.6609094, -59.7856663]`, Oeste *Carlos Arrospide × Av. Juan Carlos Dellatorre* `[-35.6455226, -59.8066137]`).
   - Cuando `GeoCheckRequest` recibe `lat` y `lng` explícitos (desde el pin manual del mapa o GPS del dispositivo), evalúa directamente esas coordenadas con `point_in_polygon` sin pisarlas con geocodificación textual; expone los vértices cerrados vía `get_saladillo_perimeter_latlng()` en `GeoCheckResponse.perimetro_poligono`.
   - Geocodificación textual en 3 pasos: (1) diccionario local recalibrado con calles/intersecciones/barrios/rutas reales de Saladillo (`barrio apeadero`, `ruta 51` y puntos medios reales de las 4 calles límite; alturas `>= 4500` fuera de perímetro), (2) consulta opcional a **Nominatim OSM** validada dentro del partido de Saladillo, (3) fallback seguro al centro urbano.
   - Lee tarifas vigentes (`tarifa_envio_dentro`, `tarifa_envio_fuera`) dinámicamente desde `admin_service.get_system_config()` (salvo override de settings en tests).
4. **`order_service.py`:**
   - `create_order()`: soporta pedidos **multi-unidad**, valida cada ítem contra el horario/cocina vigente de su unidad (consultando `horarios_local` real si hay Supabase), cotiza envío, calcula subtotal/total/vuelto, genera resumen WhatsApp y persiste en `pedidos`, `pedido_items` y `pedido_eventos_auditoria` (re-sincronizando `numero_pedido` autoincremental devuelto por PostgreSQL).
   - `adjust_order_items_for_stock()`: elimina ítems (`sin_stock`) o reduce cantidades (`ajustado`), recalcula totales/vuelto, pasa el pedido a `ajuste_stock`, regenera el mensaje WhatsApp y sincroniza con Supabase.
   - `update_order_status()`: actualiza estado y `demora_estimada_min`, genera mensaje WhatsApp de demora opcional y registra auditoría.
   - `update_order_payment_receipt()`: actualiza `comprobante_verificado` y `comprobante_nota`. **Regla clave (`de0a747`):** al confirmar el comprobante (`comprobante_verificado = True`) de un pedido en estado `pendiente` o `ajuste_stock`, **cambia automáticamente el estado a `confirmado`**, habilitándolo para Control de Caja y Comanda Moto.
   - `list_memory_orders()`, `get_orders_by_ids()` y `get_order_by_id()`: consultan Supabase **sin `N+1`** mediante `select("*, pedido_items(*)")` (con fallback batch `.in_("pedido_id", ids)` vía `_fetch_items_grouped_by_order()`), respetando filtros `estado`, `fecha` en `-03:00` y `local_id` multi-unidad, con fallback seguro a `_MEMORY_ORDERS`.
5. **`operations_service.py`:**
   - `DISPATCH_ALLOWED_STATES = {"confirmado", "en_preparacion"}` y `CONFIRMED_CASH_STATES = {"confirmado", "en_preparacion", "en_ruta", "entregado"}`.
   - `create_moto_route()`: resuelve todos los pedidos en lote (`get_orders_by_ids()`), rechaza pedidos no confirmados (`ValueError`), arma la comanda en el orden estricto **1° Shop Shell → 2° Panadería y Pastelería → 3° Restobar → 4° Entrega al domicilio**, omite unidades sin ítems activos, calcula efectivo a rendir, cambia pedidos a `en_ruta`, genera correlativo `MOTO-XXX` consultando Supabase y persiste en `comandas_ruta`, `comanda_paradas` y `pedido_eventos_auditoria`.
   - `list_moto_routes()`: lee historial **sin `N+1`** mediante `select("*, comanda_paradas(*)")` (o 1 batch `.in_("comanda_id", ids)`) + 1 sola llamada `get_orders_by_ids()` para todas las paradas, con fallback a `_MEMORY_ROUTES`.
   - `calculate_daily_cash_close()` y `close_daily_cash()`: contabilizan solo `CONFIRMED_CASH_STATES`; en filtros por local específico desglosan pedidos combinados por ítem (`_compute_order_cash_contribution`) sin imputar ventas de otras unidades; separan alcance `GLOBAL` (`local_id = None`) vs `LOCAL` (`local_id = <uuid>`) sobre `cierres_caja_diario` (migración `012`) sin colisión entre cierre global y `RESTOBAR`.
   - `export_daily_cash_csv()`: genera reporte CSV completo de pedidos del día + bloque de totales de cierre.
6. **`admin_service.py` (651 líneas):**
   - **Bloque A (`configuracion_sistema`):** lectura y upsert de `bank_alias`, `bank_cbu`, `bank_titular`, `whatsapp_operaciones`, `tarifa_envio_dentro`, `tarifa_envio_fuera`.
   - **Bloque B (`horarios_local`):** listado y actualización masiva de los 7 días de semana por unidad (`hora_apertura`, `hora_cierre`, `hora_corte_cocina`, `activo`).
   - **Bloque C (`productos` y Storage):** CRUD completo con validación de SKU único, soft-delete (`activo = False`) si el producto tiene FK en pedidos históricos, y `upload_product_image()` que valida MIME (`image/jpeg`, `image/png`, `image/webp`, `image/gif`) y tamaño (`<= 3.5 MB`), sube al bucket público `productos-fotos` de Supabase Storage y retorna la URL pública (con fallback Data URL base64 `<= 512 KB` en modo offline sin Supabase).
7. **`whatsapp_service.py` (187 líneas):**
   - Formatea montos en pesos argentinos (`$12.500`), resúmenes multi-unidad con datos bancarios dinámicos de `get_system_config()`, mensajes de demora y comandas de ruta para repartidor.

#### Inventario Completo de Endpoints REST (`/api/v1`)

| Método | Ruta | Acceso | Módulo | Descripción |
|---|---|---|---|---|
| `GET` | `/api/v1/health` | Público | `health.py` | Estado de la API, entorno, timezone y `supabase_configured`. |
| `GET` | `/api/v1/catalogo/locales` | Público | `catalogo.py` | Lista unidades activas con horarios vigentes. |
| `GET` | `/api/v1/catalogo/categorias` | Público | `catalogo.py` | Lista categorías activas ordenadas. |
| `GET` | `/api/v1/catalogo/locales/{local_id}/horario` | Público | `catalogo.py` | Estado horario y corte de cocina en vivo (acepta UUID o código). |
| `GET` | `/api/v1/catalogo/productos` | Público | `catalogo.py` | Productos activos con `disponible_ahora` e `imagen_url` (filtros `local_id`/`local_codigo`). |
| `GET` | `/api/v1/pedidos/config-pago` | Público | `pedidos.py` | Alias, CBU, titular y WhatsApp del Centro de Operaciones. |
| `POST` | `/api/v1/pedidos/cotizar-envio` | Público | `pedidos.py` | Geocodifica dirección/coords en Saladillo y cotiza envío dentro/fuera de perímetro. |
| `POST` | `/api/v1/pedidos` | Público | `pedidos.py` | Crea pedido multi-unidad validando horarios/cocina. |
| `GET` | `/api/v1/pedidos` | **Operador** | `pedidos.py` | Lista pedidos con filtros `local_id`, `estado`, `fecha`. |
| `PATCH` | `/api/v1/pedidos/{pedido_id}/ajuste-stock` | **Operador** | `pedidos.py` | Quita/ajusta ítems por falta de stock y recalcula totales. |
| `PATCH` | `/api/v1/pedidos/{pedido_id}/estado` | **Operador** | `pedidos.py` | Cambia estado, demora estimada y genera mensaje de demora. |
| `PATCH` | `/api/v1/pedidos/{pedido_id}/comprobante` | **Operador** | `pedidos.py` | Marca comprobante verificado (auto-confirma pedido) y nota. |
| `GET` | `/api/v1/rutas` | **Operador** | `rutas.py` | Lista historial de comandas de ruta para moto. |
| `POST` | `/api/v1/rutas` | **Operador** | `rutas.py` | Crea comanda moto (solo pedidos `confirmado`/`en_preparacion`). |
| `GET` | `/api/v1/caja/resumen` | **Operador** | `caja.py` | Resumen diario de caja y entregados por fecha/local. |
| `POST` | `/api/v1/caja/cerrar` | **Operador** | `caja.py` | Confirma cierre de caja diario en Supabase. |
| `GET` | `/api/v1/caja/exportar-csv` | **Operador** | `caja.py` | Descarga CSV del día + resumen de cierre. |
| `GET` / `PUT` | `/api/v1/admin/configuracion` | **Operador** | `admin.py` | Lee/actualiza Bloque A (Alias, CBU, titular, WhatsApp, tarifas). |
| `GET` | `/api/v1/admin/horarios` | **Operador** | `admin.py` | Lista horarios administrativos de las 3 unidades (Bloque B). |
| `PUT` | `/api/v1/admin/horarios/{local_id}` | **Operador** | `admin.py` | Actualiza horarios (7 días) y corte de cocina de una unidad. |
| `GET` | `/api/v1/admin/categorias` | **Operador** | `admin.py` | Lista categorías disponibles para el gestor de catálogo. |
| `GET` / `POST` | `/api/v1/admin/productos` | **Operador** | `admin.py` | Lista todos los productos (activos/inactivos) y crea nuevos (Bloque C). |
| `POST` | `/api/v1/admin/productos/upload-imagen` | **Operador** | `admin.py` | Sube foto de producto (multipart) al bucket `productos-fotos`. |
| `PUT` / `PATCH` / `DELETE` | `/api/v1/admin/productos/{producto_id}` | **Operador** | `admin.py` | Edita o elimina (o soft-delete) un producto. |
| `GET` | `/api/v1/admin/me` | **Operador** | `admin.py` | Identidad y rol real (`user_id`, `email`, `role`) del operador autenticado. |
| `GET` / `POST` | `/api/v1/admin/operadores` | **Admin** | `admin.py` | Lista y autoriza operadores en `public.operadores_autorizados` (`403` para no-admin, `409` duplicado). |
| `PUT` / `PATCH` / `DELETE` | `/api/v1/admin/operadores/{operator_id}` | **Admin** | `admin.py` | Edita rol/estado/nombre o revoca acceso con protección anti-auto-bloqueo y último admin. |

#### Suite de Pruebas Automatizadas (`backend/tests/` — 81 tests aprobados)
1. `test_admin_config_catalog.py` (6 tests): Bloque A/B/C, reflejo en catálogo/pedidos/WhatsApp, persistencia Supabase mockeada, `imagen_url` y subida de imagen con validaciones MIME/tamaño.
2. `test_api_endpoints.py` (6 tests): health, 3 unidades exactas, filtros de catálogo, config pago, cotizar envío y flujo end-to-end multi-unidad (crear → verificar comprobante → comanda moto → caja).
3. `test_auth_security.py` (20 tests): `401` sin Bearer en 12 endpoints privados, `401` con token inválido/expirado, `401` sin `JWT_SECRET` si Supabase rechaza, `403` para usuario autenticado no operador, `200` por rol/email/tabla `operadores_autorizados` y acceso público intacto.
4. `test_catalog_supabase.py` (3 tests): lectura real de locales/categorías/productos desde Supabase y fallback limpio ante errores de red o cliente `None`.
5. `test_operations_center.py` (12 tests): demora + WhatsApp, verificación de comprobante + auto-confirmación, filtros estado/fecha, sync Supabase de stock/pedidos/rutas/caja, orden estricto de retiro moto, pedidos combinados en caja por local, exportación CSV, consultas por lote sin `N+1` en pedidos y rutas, y coexistencia sin colisión entre cierre de caja `GLOBAL` (`ALL`) y `LOCAL` (`RESTOBAR`).
6. `test_operators_admin.py` (6 tests): bloqueo `401` sin token y `403` para `operador`/`supervisor`, resolución de rol `admin` desde DB con `OPERATOR_ALLOWED_EMAILS`, CRUD completo + filtros + `409`/`422`/`404`, prevención de auto-bloqueo y último admin activo, y error FK `auth.users` (`23503`).
7. `test_order_recalculation.py` (4 tests): recálculo sin stock, pedidos multi-unidad validando las 3 unidades, rechazo tras corte cocina `23:00` y persistencia Supabase con fallback.
8. `test_schedule_service.py` (6 tests): bordes de corte `22:59`, `23:00`, `>23:00` y horarios por defecto de Panadería y Shop Shell.
9. `test_whatsapp_service.py` (2 tests): formato WhatsApp simple y desglose multi-unidad.
10. `test_zone_service.py` (16 tests): Ray-Casting sobre polígono real OSM (6 puntos interiores reales, 4 puntos exteriores cruzando cada uno de los 4 bordes, prioridad de coordenadas explícitas de pin sobre texto), diccionario local, recargo configurable y Nominatim con fallback.

---

### 5.3 Frontend React (`d:\LAVIENESAYA\frontend\src\`)

#### Infraestructura Compartida
- `index.css` y `index.html`: tokens CSS del sistema de diseño **UI UX Pro Max** (`--lv-brand-*`, `--lv-customer-*`, `--lv-ops-*`, `--lv-focus-ring*`), foco visible global `:focus-visible` claro/oscuro (`.lv-dark-surface`), `scroll-padding-bottom` para evitar que la barra flotante tape controles enfocados, regla base `cursor: pointer`, utilidad `tabular-nums` y soporte estricto `@media (prefers-reduced-motion: reduce)`.
- `App.tsx`: `BrowserRouter` con carga directa de `CustomerApp` en `/` (`*`) y carga diferida (`React.lazy` + `Suspense` envuelta en `ChunkErrorBoundary`) de `OperatorAuthGuard` para `/operaciones` y `/operaciones/*`.
- `components/ChunkErrorBoundary.tsx`: `ErrorBoundary` dedicado a chunks diferidos tras redeploys en Vercel, con detección de `ChunkLoadError`, botón **"Recargar página"**, opción **"Reintentar"** y soporte de `resetKey`.
- `lib/supabaseClient.ts`: cliente Supabase Auth singleton + `getSupabaseAccessToken()` con caché en memoria (`cachedAccessToken`) y sincronización automática del JWT hacia WebSockets (`supabase.realtime.setAuth()`); empaquetado en chunk separado (`supabaseClient-*.js`) que no se descarga en `/`.
- `lib/imageCompression.ts`: validación de MIME/peso y compresión/redimensionado en navegador vía `<canvas>` (`<= 1200px`, objetivo `<= 1.2 MB` en WebP/JPEG, techo `3.5 MB`) para evitar errores `413` en Vercel; empaquetado únicamente en el chunk diferido de `AdminConfigCatalogPanel`.
- `lib/api.ts`: cliente HTTP tipado (público + autenticado con Bearer), carga dinámica (`await import("./supabaseClient")`) dentro de `authHeaders()` para no arrastrar `@supabase/supabase-js` a la app pública, manejo centralizado de `ApiError` y `AUTH_ERROR_EVENT`, fallback de geocodificación Nominatim/heurística local y helper `formatARS`.
- `types/domain.ts`: interfaces TypeScript completas alineadas con los schemas FastAPI.

#### App Cliente Mobile-First (`src/apps/customer/`)
- `CustomerApp.tsx`:
  - Header editorial cálido sobre carbón `#171412` con localidad, **reloj en vivo hora Argentina (`HH:MM hs`)**, contador de unidades abiertas, logo oficial **La Vienesa YA!**, tarjetas interactivas de estado por unidad y filtros explícitos (`Todas (3)`, `Shop Shell`, `Panadería y Pastelería`, `Restobar`) con contador de productos disponibles.
  - Tarjetas de producto con **foto (`imagen_url`)** en miniatura `80×80` (`loading="lazy"`), badge `Cocina 23h` sin wrap, bloqueo automático fuera de horario/cocina, controles táctiles `40×40px` (`- / +`) y subtotal en vivo por producto.
  - Flujo guiado en 3 pasos en la vista de checkout (`1. Pedido` → `2. Envío` → `3. Pago`), barra flotante inferior fija con `safe-area-inset-bottom` y región accesible `role="status"` para cambios de carrito.
  - Footer compacto de 2 líneas con contraste AA (`>= 4.5:1`), enlace discreto *Acceso Operadores* (`/operaciones`) y crédito de autoría.
- `businessUnits.ts`: evaluación horaria local/API y construcción del catálogo unificado para las 3 unidades.
- `UnifiedCartSection.tsx`: paso `1` con desglose agrupado por unidad de negocio (borde lateral semántico), `tabular-nums` y edición rápida de cantidades.
- `AddressZoneChecker.tsx`: paso `2` con labels accesibles (`htmlFor`), botón **"Usar mi ubicación"** (`navigator.geolocation`), carga diferida (`React.lazy` + `Suspense` + `ChunkErrorBoundary`) del mapa interactivo `SaladilloMapPicker.tsx`, badge claro de tarifa dentro/fuera de perímetro y selector rápido de respaldo (`aria-pressed`).
- `SaladilloMapPicker.tsx` *(chunk lazy `152.58 kB`)*: mapa Leaflet sobre OpenStreetMap con polígono esmeralda punteado sincronizado con el backend, pin SVG personalizado (`L.divIcon`) arrastrable y clicable, `flyTo` respetando `prefers-reduced-motion` y limpieza segura para React `StrictMode`.
- `saladilloPerimeter.ts`: constantes sincronizadas del polígono `[lat, lng]` y helper Ray-Casting offline `pointInSaladilloPerimeter`.
- `WhatsAppCheckout.tsx`: paso `3` con datos del cliente (`htmlFor`), selector visual de **4 medios de pago** (**Transferencia Bancaria** destacada por defecto con cuenta única, Alias y CBU copiables; **Efectivo** con cálculo de vuelto y alerta de monto insuficiente; **Mercado Pago** con Alias/CVU + comprobante; **Débito** con coordinación de posnet/link), resumen económico `tabular-nums`, badge de comprobante y botón `wa.me` AA (`bg-emerald-700`) sin emojis UI.

#### Centro de Operaciones PC Windows (`src/apps/operator/`)
- `OperatorAuthGuard.tsx`: guard de sesión de `/operaciones` contra Supabase Auth (`getSession()` + `onAuthStateChange`) con carga diferida (`React.lazy` + `Suspense`) independiente para `OperatorLogin` y `OperatorDashboard`.
- `OperatorLogin.tsx`: pantalla de acceso exclusivo para operadores sobre lienzo `#F3F1ED` con cabecera `#141210`, email/contraseña con foco AA, toggle de visibilidad de clave y mapeo de errores de Supabase Auth en español.
- `useOrdersRealtime.ts`: hook dedicado de suscripción a Supabase Realtime (`postgres_changes` sobre `public.pedidos`), debounce `450ms` para colapsar `INSERT` + `UPDATE` inmediato + `pedido_items`, limpieza de canales (`removeChannel`) al desmontar/pausar/cerrar sesión, reconexión automática (`30s`) y resync por `visibilitychange`.
- `OperatorDashboard.tsx`:
  - Cabecera oscura de alta densidad (`#141210`) con logo, email del operador y botón *Salir*, selector de unidad de negocio (`ALL` o local individual), indicador de estado Realtime (`En vivo` / `Conectando...` / `Respaldo (10s)` / `Pausado`), toggle `Auto-actualizar`, botón `Sonido ON/OFF` (doble tono `880 Hz → 1174.66 Hz` vía Web Audio API) y tarjeta `+{N} NUEVO` (`motion-safe:animate-pulse`).
  - Deduplicación de requests en vuelo (`inFlightRef` + `pendingRefreshRef` + `requestSeqRef`) y polling inteligente (`45s` de respaldo silencioso cuando Realtime está `En vivo`, `10s` automáticos si cae a `Respaldo`).
  - 4 tarjetas KPI del turno (*Pedidos activos*, *Pend. comprobante*, *Entregados hoy*, *Facturación confirmada* con `tabular-nums` alineada con `CONFIRMED_CASH_STATES`) y navegación `tablist` de 5 pestañas con indicadores de atajo `Alt+1`–`Alt+5`, cargando cada módulo bajo demanda con `ChunkErrorBoundary` + `React.lazy` + `Suspense`. Pasa `selectedLocalId` (`ALL` o unidad) a `DailyCashClosePanel` para operar cierres `GLOBAL` o `LOCAL`.
- `OrdersBoard.tsx`: bandeja densa con bordes laterales semánticos (alerta roja cuando falta comprobante de transferencia), filtros por estado con `aria-pressed`, buscador por `#pedido`/cliente/calle/teléfono, ítems agrupados por unidad para coordinar telefónicamente, selector de demora (`25/35/45/60` min) + envío WhatsApp AA, botón prioritario **Confirmar Comprobante** con nota editable (auto-confirma a `confirmado`), avance rápido de estado y apertura de ajuste de stock.
- `StockAdjustmentModal.tsx`: diálogo accesible (`role="dialog"`, `aria-modal="true"`, cierre con `Escape`), grilla responsiva por ítem, recálculo en vivo y regeneración de resumen WhatsApp para avisar al cliente.
- `MotoDispatchPanel.tsx`:
  - Filtra estrictamente pedidos listos para despacho (`confirmado` / `en_preparacion`) e informa cuántos pedidos siguen pendientes de verificación de comprobante.
  - Permite reordenar paradas, vista previa en vivo del circuito `1° Shop Shell → 2° Panadería → 3° Restobar → 4° Entregas en domicilio`, copia formateada para WhatsApp al repartidor e impresión limpia (`@media print`).
- `DailyCashClosePanel.tsx`:
  - Contabiliza únicamente pedidos en estados confirmados (`confirmado`, `en_preparacion`, `en_ruta`, `entregado`) filtrados por fecha operativa Argentina.
  - KPIs con `tabular-nums` de entregados, facturación de productos, ingresos por envío, efectivo esperado vs real con diferencia en vivo, conciliación de transferencias verificadas vs pendientes, cierre de turno persistente y descarga CSV (con fallback local BOM UTF-8).
- `AdminConfigCatalogPanel.tsx`:
  - **Bloque A:** edición en vivo de Alias, CBU, Titular, WhatsApp de operaciones y tarifas de envío dentro/fuera de perímetro (con labels accesibles y contraste AA).
  - **Bloque B:** edición de horarios de apertura, cierre, corte de cocina y estado activo por cada una de las 3 unidades.
  - **Bloque C:** gestor completo de catálogo por comercio con buscador, alta de productos, edición inline, activación/desactivación, eliminación y **carga directa de foto de producto** con validación y compresión automática previa en navegador (`prepareProductImageForUpload`, `<= 1200px` / `<= 1.2 MB` WebP/JPEG) antes de subir a Supabase Storage.
- `OperatorsAdminPanel.tsx`: panel de gestión de operadores (`Alt+5`, exclusivo rol `admin`, cargado con `React.lazy`) con búsqueda, filtros (`Todos`/`Activos`/`Inactivos`), formulario de alta accesible (`email`, `nombre`, `rol`, `user_id` opcional, `activo`), cambio rápido de rol, activación/desactivación, revocación con confirmación en 2 pasos, aviso de sincronización con `auth.users` y protecciones anti-auto-bloqueo en UI y backend.
- `orderUtils.ts`: constantes de orden operativo, metadatos semánticos de estados (`pillClass`, `dotClass`, `cardAccentClass`), agrupación por unidad y helpers de enlaces WhatsApp.

---

## 6. Conformación de Base de Datos y Storage (Supabase)

Todas las migraciones (`001` a `012`) están consolidadas en `supabase/setup_completo_sql_editor.sql`.

### 6.1 Tablas Activas (14 tablas en `public`)
- **Núcleo compartido (escalable a salón/depósito):**
  1. `locales` (3 unidades oficiales: `SHOP_SHELL`, `PANADERIA_PASTELERIA`, `RESTOBAR`; legados desactivados por `005`).
  2. `horarios_local` (horarios por día `0..6` y `hora_corte_cocina`).
  3. `depositos` (central y sucursales, base para módulo futuro de inventario).
  4. `categorias` (ordenadas, incluye `Kiosco & Cafetería Shop` en `007`).
  5. `productos` (incluye `local_id` indexado en `007` e `imagen_url TEXT NOT NULL DEFAULT ''` en `010`).
  6. `stock_local_deposito` y `movimientos_stock` (estructura lista para control de stock por sucursal/depósito).
- **Operación Delivery, Rutas y Caja:**
  7. `zonas_entrega` (`PERIMETRO_SALADILLO`, `FUERA_PERIMETRO`).
  8. `clientes` (directorio por WhatsApp).
  9. `pedidos` (`numero_pedido` autoincremental desde 1000 + columnas de `006`: `demora_estimada_min`, `comprobante_verificado`, `comprobante_nota`).
  10. `pedido_items` (incluye `local_id` y `unidad_negocio_codigo` indexados en `005`/`008`, `subtotal_item` generado automáticamente).
  11. `pedido_eventos_auditoria` (bitácora JSONB de creación, cambios de estado, ajustes de stock, comprobantes y asignación a ruta).
  12. `comandas_ruta` (extendida en `008` con `pasos_retiro_json JSONB` y `resumen_whatsapp_moto TEXT`) y `comanda_paradas` (`UNIQUE(pedido_id)`).
  13. `cierres_caja_diario` (extendida en `008` con métricas operativas y en `012` con `alcance IN ('GLOBAL', 'LOCAL')`, `local_id` nullable para `GLOBAL` e índices únicos parciales `uq_cierres_caja_global_fecha` y `uq_cierres_caja_local_fecha`).
- **Configuración y Seguridad:**
  14. `configuracion_sistema` (`007`, singleton `codigo = 'DEFAULT'`, lectura pública por RLS).
  15. `operadores_autorizados` (`009`, vinculada a `auth.users(id)` y `email`, roles `admin`/`operador`/`supervisor`).

*(Nota: contando `stock_local_deposito`, `movimientos_stock`, `comanda_paradas` por separado, el esquema suma **17 tablas** operativas + vista `v_resumen_ventas_local`.)*

### 6.2 Triggers, Funciones y Storage
- **Triggers:** `fn_set_updated_at()` en tablas maestras y operativas; `trg_recalcular_totales_pedido` (`fn_recalcular_totales_pedido`) para mantener consistencia automática de `subtotal`, `total` y `vuelto` al modificar `pedido_items`.
- **Función de Seguridad RLS:** `public.fn_es_operador_autorizado()` (`SECURITY DEFINER STABLE`), valida `service_role` o coincidencia activa en `operadores_autorizados`.
- **Supabase Storage (`010_producto_imagen.sql`):** bucket público **`productos-fotos`** con política de lectura pública (`SELECT`) y políticas de escritura/actualización/borrado (`INSERT`, `UPDATE`, `DELETE`) restringidas a usuarios `authenticated` que pasen `fn_es_operador_autorizado()`.
- **Supabase Realtime (`011_realtime_pedidos.sql`):** `public.pedidos` con `REPLICA IDENTITY FULL` e incluida en la publicación `supabase_realtime`, protegida por la política RLS `Operadores gestionan pedidos`.

---

## 7. Riesgos Técnicos, Limitaciones y Deuda Técnica Actual

Relevamiento directo sobre el código actual (diciembre 2026):

1. **Naturaleza efímera del estado en memoria en Vercel Serverless:**
   - Aunque la persistencia real en Supabase ya cubre toda la operación (sin consultas `N+1` ni colisiones en `cierres_caja_diario`), las estructuras `_MEMORY_ORDERS`, `_MEMORY_ROUTES`, `_MEMORY_SYSTEM_CONFIG` y `_MEMORY_PRODUCTS` no se comparten entre instancias serverless ni sobreviven a un cold start. Cualquier fallo transitorio de escritura en Supabase que caiga silenciosamente en `logger.warning` podría generar divergencia visual temporal. Además, `resolve_business_unit()` en `catalog_service.py` aún consulta `get_default_locales()` con UUIDs fijos (`1111...`, `2222...`, `3333...`) como primer paso; conviene mantener alineados esos UUIDs o resolverlos desde los locales cacheados de Supabase.
2. **Rate limit de geocodificación Nominatim:**
   - Nominatim público tiene rate limit estricto (1 req/seg) y existen dos lógicas de geocodificación fallback paralelas (en `zone_service.py` y en `frontend/src/lib/api.ts`), aunque ahora el usuario puede ajustar con precisión su ubicación exacta arrastrando el pin en `SaladilloMapPicker` o usando GPS sin depender del texto.
3. **Nombres menores y warnings de dependencias:**
   - El archivo de estado técnico en Git se llama históricamente `Lavinienesaya.md` (con typo *"vini"* en lugar de `Lavienesaya.md`).
   - La suite `pytest` muestra 3 warnings menores de deprecación (`StarletteDeprecationWarning` por `httpx` y `supabase` `timeout`/`verify`).
4. **Ajustes operativos menores pendientes en Producción (auditados el 08/12/2026):**
   - En Vercel (*Production*): `/api/v1/health` aún reporta `"env":"development"`; setear `APP_ENV=production` y `DEBUG=false` + redeploy.
   - En `public.configuracion_sistema` (`DEFAULT`): reemplazar los valores de ejemplo `bank_cbu` (`0000000000000000000000`) y `whatsapp_operaciones` (`5492344400000`) desde `/operaciones` → **Bloque A**.

---

## 8. Hoja de Ruta y Próximas Mejoras Recomendadas

*(Todos los ítems de Prioridad Alta — eliminación de `N+1`, cierre global vs local `012`, code-splitting `React.lazy`, compresión de imágenes Bloque C, KPI confirmada, `ChunkErrorBoundary`, Supabase Realtime `011`, panel de operadores `admin`, polígono real OSM + mapa interactivo Leaflet y actualización de `README.md` — se encuentran completados y verificados.)*

### Prioridad Media (Experiencia Operativa)
1. **Impresión térmica 80mm:** añadir estilos `@media print` optimizados para ticketeadora térmica de 80mm en PC Windows para comandas de cocina y moto.

### Prioridad Baja (Expansión del Ecosistema La Vienesa)
2. **Módulo de Stock de Depósito Central y Sucursales:** construir UI y endpoints sobre las tablas ya existentes (`depositos`, `stock_local_deposito`, `movimientos_stock`) para descuento automático de inventario por venta y reposiciones internas.
3. **Integración de Ventas en Salón/Mostrador por Local:** unificar caja presencial y delivery de Shop Shell, Panadería y Restobar sobre el mismo núcleo compartido de `locales`, `productos` y `cierres_caja_diario`.
