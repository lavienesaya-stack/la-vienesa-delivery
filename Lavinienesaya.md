# Lavinienesaya.md — Estado Técnico Integral del Proyecto **La VienesaYa Delivery**

> **Propósito de este documento:** Brindar a Gemini (y al equipo de desarrollo) una fotografía técnica completa, precisa y actualizada del estado real del proyecto **La VienesaYa Delivery** (Saladillo, Provincia de Buenos Aires, Argentina), incluyendo stack tecnológico, despliegue, arquitectura de código, base de datos Supabase, reglas de negocio implementadas, posibles fallas/limitaciones actuales y hoja de ruta recomendada para los próximos pasos.

---

## 1. Resumen Ejecutivo del Estado Actual

- **Nombre del proyecto:** La VienesaYa Delivery (Saladillo, Buenos Aires, Argentina).
- **Arquitectura:** Desacoplada Full-Stack (`Frontend SPA` + `Backend REST API` + `PostgreSQL/Supabase`).
- **Repositorio Git:**
  - Rama local: `main` (commit inicial `ba55de1` + cambios recientes de configuración Vercel/CORS pendientes de commit/push).
  - Remoto configurado: `https://github.com/lavienesaya-stack/la-vienesa-delivery.git`.
- **Dominio definitivo y DNS:**
  - Dominio: `lavienesaya.com.ar` (y `www.lavienesaya.com.ar`), agregado en **Vercel** y delegado a `ns1.vercel-dns.com` y `ns2.vercel-dns.com`.
- **Base de datos Supabase:**
  - URL de proyecto: `https://odefropefuoiqkqtfgbo.supabase.co`.
  - Migraciones `001` a `005` aplicadas y verificadas (3 unidades activas: `SHOP_SHELL`, `PANADERIA_PASTELERIA`, `RESTOBAR`).
  - Migración `006_centro_operaciones.sql` creada en repo (pendiente confirmar aplicación en el SQL Editor de Supabase si aún no se corrió después de `005`).
- **Estado de calidad verificado:**
  - **Backend (`pytest`):** **29/29 tests aprobados** (`1.72s`).
  - **Frontend (`tsc && vite build`):** compilación de TypeScript y bundle de producción exitosa (`4.34s`).

---

## 2. Stack Tecnológico y Despliegue

### 2.1 Frontend
- **Framework / Bundler:** React `^18.3.1` + TypeScript `^5.6.3` + Vite `^5.4.11` (SPA, **no** usa Next.js).
- **Estilos e Íconos:** Tailwind CSS `^3.4.15`, PostCSS `^8.4.49`, Autoprefixer `^10.4.20`, `lucide-react ^0.460.0`.
- **Tipografías:** `Fraunces`, `Plus Jakarta Sans`, `JetBrains Mono` cargadas en `frontend/index.html`.
- **Despliegue previsto (Vercel):**
  - Archivo de configuración: `frontend/vercel.json` (`framework: "vite"`, `buildCommand: "npm run build"`, `outputDirectory: "dist"`, rewrite `/(.*) -> /index.html` para SPA).
  - **Root Directory en Vercel:** `frontend`.
  - **Variables de entorno requeridas en Vercel:**
    - `VITE_API_URL` (URL pública del backend FastAPI en producción, ej. `https://api.lavienesaya.com.ar/api/v1`).
    - `VITE_SUPABASE_URL` (`https://odefropefuoiqkqtfgbo.supabase.co`).
    - `VITE_SUPABASE_ANON_KEY` (clave pública anon de Supabase).

### 2.2 Backend
- **Lenguaje y Framework:** Python (`3.14.4` en entorno local) + **FastAPI** (`>=0.115.0`) + **Uvicorn** (`>=0.32.0`).
- **Validación y Configuración:** Pydantic `>=2.9.0` + `pydantic-settings >=2.6.0` + `python-dotenv`.
- **Zona horaria en Windows/Linux:** `tzdata >=2024.2` (indispensable en Windows para `ZoneInfo("America/Argentina/Buenos_Aires")`).
- **Integración DB y HTTP:** `supabase >=2.10.0`, `httpx >=0.27.2`.
- **Testing:** `pytest >=8.3.0` con `TestClient` de FastAPI.
- **Despliegue:** **Pendiente de hosting productivo** (ej. Render, Railway, Fly.io o VPS). Actualmente corre localmente en `http://localhost:8000`.
  - CORS ya configurado en `backend/app/core/config.py` y `.env.example` para aceptar `http://localhost:5173`, `http://127.0.0.1:5173`, `https://lavienesaya.com.ar` y `https://www.lavienesaya.com.ar`.

### 2.3 Base de Datos
- **Motor:** PostgreSQL gestionado en **Supabase** (`https://odefropefuoiqkqtfgbo.supabase.co`).
- **Seguridad:** Row Level Security (RLS) habilitada en todas las tablas operativas; el backend utiliza `SUPABASE_SERVICE_ROLE_KEY` (o `SUPABASE_ANON_KEY`) desde `.env` sin secretos hardcodeados en código.

---

## 3. Estructura Completa del Código y Funcionamiento

### 3.1 Raíz (`d:\LAVIENESAYA\`)
- `.env.example` / `.env`: variables de entorno del backend (`APP_NAME`, `APP_ENV`, `DEBUG`, `TIMEZONE`, `CORS_ORIGINS`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESTOBAR_KITCHEN_CUTOFF`, `WHATSAPP_ADMIN_PHONE`, `WHATSAPP_OPERACIONES`, `DEFAULT_DELIVERY_FEE_INSIDE`, `DEFAULT_DELIVERY_FEE_OUTSIDE`, `DELIVERY_SURCHARGE_OUTSIDE`, `NOMINATIM_ENABLED`, `BANK_ALIAS`, `BANK_CBU`, `BANK_TITULAR`).
- `.gitignore`: excluye `.env`, `.venv/`, `__pycache__/`, `node_modules/`, `frontend/dist/`, etc.
- `README.md`: guía rápida de instalación y arranque local.

### 3.2 Base de Datos (`d:\LAVIENESAYA\supabase\`)
- `migrations/001_core_schema.sql`: núcleo compartido escalable (locales, horarios, depósitos, categorías, productos, stock unificado local/depósito, movimientos de stock).
- `migrations/002_delivery_operations.sql`: zonas de entrega, clientes, pedidos, ítems de pedido, auditoría, comandas de ruta y cierres de caja diario.
- `migrations/003_rls_and_functions.sql`: índices, triggers (`fn_set_updated_at`, `fn_recalcular_totales_pedido`), vista `v_resumen_ventas_local` y políticas RLS.
- `migrations/004_saladillo_base.sql`: seed inicial de Saladillo (zonas, categorías, productos).
- `migrations/005_unidades_negocio_saladillo.sql`: consolida las 3 unidades oficiales (`SHOP_SHELL`, `PANADERIA_PASTELERIA`, `RESTOBAR`), agrega `local_id` y `unidad_negocio_codigo` en `pedido_items` y desactiva códigos legados (`RESTOBAR_CENTRO`, `PANADERIA_CENTRAL`).
- `migrations/006_centro_operaciones.sql`: agrega `demora_estimada_min`, `comprobante_verificado` y `comprobante_nota` a `public.pedidos`.
- `setup_completo_sql_editor.sql`: script consolidado (`001` a `006`) listo para ejecutar de una sola vez en el SQL Editor de Supabase.

### 3.3 Backend FastAPI (`d:\LAVIENESAYA\backend\`)

#### Núcleo (`app/core/` y `app/main.py`)
- `app/main.py`: instancia FastAPI, registra `CORSMiddleware` y monta los routers bajo `/api/v1`.
- `app/core/config.py`: `Settings(BaseSettings)` leyendo `../../.env`.
- `app/core/supabase_client.py`: cliente singleton lazy (`get_supabase_client()`). Si faltan credenciales o tienen placeholders, retorna `None` para que el backend opere en modo respaldo en memoria y los tests unitarios no dependan de red.

#### Schemas (`app/schemas/`)
- `catalogo.py`: `LocalSchema`, `HorarioLocalSchema`, `EstadoHorarioResponse`, `ProductoSchema`.
- `geo.py`: `GeoCheckRequest`, `GeoCheckResponse`.
- `pedido.py`: `PedidoItemCreate`, `PedidoItemOut`, `PedidoCreateRequest`, `AjusteItemStockInput`, `AjusteStockRequest`, `PedidoEstadoUpdateRequest`, `ComprobanteUpdateRequest`, `PedidoOut`.
- `operaciones.py`: `PasoRetiroOut`, `ParadaComandaOut`, `ComandaRutaCreateRequest`, `ComandaRutaOut`, `CierreCajaRequest`, `CierreCajaOut`.

#### Servicios de Reglas de Negocio (`app/services/`)
1. **`catalog_service.py`**: define las 3 unidades de negocio oficiales con sus horarios y productos base (cuando no se consultan directamente de Supabase):
   - `SHOP_SHELL` (*Shop Shell*, `Ruta 205 y Av. Pereyra, Saladillo`, `07:00` a `23:59`).
   - `PANADERIA_PASTELERIA` (*Panadería y Pastelería*, `Av. Moreno 3100, Saladillo`, `07:00` a `22:00`).
   - `RESTOBAR` (*Restobar*, `Moreno y Mitre, Saladillo`, `07:00` a `23:59`, corte de cocina a las `23:00` hs).
2. **`schedule_service.py`**: evalúa en `America/Argentina/Buenos_Aires` si cada unidad está abierta y si la cocina del Restobar sigue habilitada (`current_t < 23:00` o `<=` según corte estricto; después de `23:00` bloquea ítems con `requiere_cocina=True` manteniendo habilitados productos sin cocina).
3. **`zone_service.py`**:
   - Implementa algoritmo **Ray-Casting** (`point_in_polygon`) contra el polígono urbano de Saladillo delimitado por **Juan Carlos Dellatorre, Carlos Arrospide, M. Ledesma y Tomás Lissalde**.
   - Geocodifica direcciones de Saladillo mediante diccionario local de calles/referencias + consulta opcional a **Nominatim (OpenStreetMap)** si `NOMINATIM_ENABLED=True`, con respaldo seguro al centro de Saladillo o coordenadas manuales.
   - Calcula tarifa estándar (`DEFAULT_DELIVERY_FEE_INSIDE`, default `$1500`) dentro del perímetro o suma recargo (`DEFAULT_DELIVERY_FEE_OUTSIDE` / `DEFAULT_DELIVERY_FEE_INSIDE + DELIVERY_SURCHARGE_OUTSIDE`, default `$2500`) fuera del perímetro.
4. **`order_service.py`**:
   - `create_order()`: valida **cada ítem** contra el horario/cocina de su propia unidad de negocio (permitiendo combinar productos de las 3 unidades en un único pedido), calcula envío, subtotal, total y vuelto, genera resumen WhatsApp y persiste en Supabase (`pedidos`, `pedido_items`, `pedido_eventos_auditoria`) con respaldo en `_MEMORY_ORDERS`.
   - `adjust_order_items_for_stock()`: permite quitar ítems (`cantidad_final=0`, estado `sin_stock`) o reducir cantidades (`estado_item="ajustado"`), recalcula subtotal, total y vuelto, cambia el estado del pedido a `ajuste_stock`, regenera el mensaje WhatsApp de aviso al cliente y sincroniza en Supabase.
   - `update_order_status()` y `update_order_payment_receipt()`: actualizan estado, `demora_estimada_min`, mensaje WhatsApp de demora y verificación de comprobante bancario (`comprobante_verificado`, `comprobante_nota`), sincronizando con Supabase.
5. **`whatsapp_service.py`**:
   - `build_whatsapp_order_summary()`: formatea el mensaje con desglose agrupado por unidad de negocio, datos de transferencia (`BANK_ALIAS`, `BANK_CBU`, `BANK_TITULAR`) y aclaración para enviar comprobante al WhatsApp del Centro de Operaciones (`WHATSAPP_OPERACIONES`) antes de la salida de la moto.
   - `build_whatsapp_delay_message()`: mensaje de aviso de demora estimada.
   - `build_whatsapp_moto_route()`: comanda de ruta para moto ordenada por circuito operativo.
6. **`operations_service.py`**:
   - `create_moto_route()`: arma la comanda de ruta respetando estrictamente el orden de retiro operativo: **1° Shop Shell (Ruta 205 y Av. Pereyra) → 2° Panadería y Pastelería → 3° Restobar (Moreno y Mitre) → 4° Entrega al domicilio**, omitiendo unidades sin ítems activos y calculando efectivo a rendir.
   - `calculate_daily_cash_close()` y `close_daily_cash()`: calculan pedidos entregados del día, facturación de productos (`subtotal`), ingresos por envío, efectivo esperado vs real, transferencias verificadas vs pendientes y diferencia.

#### Endpoints REST (`app/api/v1/routes/`)
- `GET /api/v1/health` (`health.py`): estado del servicio y `supabase_configured`.
- `GET /api/v1/catalogo/locales` (`catalogo.py`): lista las 3 unidades activas.
- `GET /api/v1/catalogo/locales/{local_id}/horario` (`catalogo.py`): estado horario/cocina en vivo.
- `GET /api/v1/catalogo/productos` (`catalogo.py`): productos filtrables por `local_id` o `local_codigo`, con flag `disponible_ahora`.
- `POST /api/v1/pedidos/cotizar-envio` (`pedidos.py`): cotización automática de zona y envío por dirección o coordenadas.
- `GET /api/v1/pedidos/config-pago` (`pedidos.py`): retorna `alias`, `cbu`, `titular` y `whatsapp_operaciones`.
- `POST /api/v1/pedidos` (`pedidos.py`): crea pedido multi-unidad.
- `GET /api/v1/pedidos` (`pedidos.py`): lista pedidos con filtros opcionales `local_id`, `estado`, `fecha`.
- `PATCH /api/v1/pedidos/{pedido_id}/ajuste-stock` (`pedidos.py`): ajuste en vivo por falta de stock.
- `PATCH /api/v1/pedidos/{pedido_id}/estado` (`pedidos.py`): cambio de estado y demora estimada.
- `PATCH /api/v1/pedidos/{pedido_id}/comprobante` (`pedidos.py`): verificación de comprobante de transferencia.
- `POST /api/v1/rutas` (`rutas.py`): creación de comanda de ruta para moto.
- `GET /api/v1/caja/resumen` (`caja.py`): resumen diario de caja y entregados.
- `POST /api/v1/caja/cerrar` (`caja.py`): cierre de turno.
- `GET /api/v1/caja/exportar-csv` (`caja.py`): descarga CSV de pedidos y cierre del día.

#### Suite de Pruebas (`backend/tests/`)
- `test_api_endpoints.py`: pruebas de endpoints con `TestClient`.
- `test_operations_center.py`: demora, comprobantes, filtros, sync Supabase mockeado, comanda moto y CSV.
- `test_order_recalculation.py`: recálculo por falta de stock y pedidos multi-unidad.
- `test_schedule_service.py`: horarios de las 3 unidades y corte 23:00 hs.
- `test_whatsapp_service.py`: formato WhatsApp simple y multi-unidad.
- `test_zone_service.py`: perímetro de Saladillo, geocodificación diccionario/Nominatim y recargo configurable.

### 3.4 Frontend React (`d:\LAVIENESAYA\frontend\src\`)

- `App.tsx`: selector superior entre **Cliente (Móvil)** y **Operador (PC Windows)** (oculto en impresión con `print:hidden`).
- `types/domain.ts` y `lib/api.ts`: tipos compartidos y cliente HTTP tipado hacia `VITE_API_URL`, con fallbacks seguros para previsualización.

#### App Cliente Mobile-First (`src/apps/customer/`)
- `businessUnits.ts`: definición y evaluación horaria en vivo (hora Argentina) de Shop Shell, Panadería y Pastelería y Restobar.
- `CustomerApp.tsx`: navegación por pestañas de las 3 unidades, badges de horario/cocina, bloqueo de ítems fuera de horario y barra flotante móvil inferior.
- `UnifiedCartSection.tsx`: carrito unificado que combina productos de las 3 unidades en un solo pedido, agrupado por unidad con subtotales.
- `AddressZoneChecker.tsx`: entrada de dirección en Saladillo + selector rápido de respaldo dentro/fuera del perímetro Dellatorre – Arrospide – M. Ledesma – Tomás Lissalde.
- `WhatsAppCheckout.tsx`: flujo de transferencia bancaria hacia cuenta única (Alias/CBU copiables), desglose de subtotal/envío/total y botón directo `wa.me` al Centro de Operaciones para enviar el comprobante antes de la salida de la moto.

#### App Centro de Operaciones PC Windows (`src/apps/operator/`)
- `orderUtils.ts`: ordenamiento estricto de ítems por unidad (`Shop Shell -> Panadería -> Restobar`) y plantillas de mensajes WhatsApp.
- `OperatorDashboard.tsx`: cabecera operativa con métricas del turno, auto-refresh cada 20 segundos y atajos `Alt+1` / `Alt+2` / `Alt+3`.
- `OrdersBoard.tsx`: bandeja con filtros por estado, búsqueda, vista agrupada por unidad para coordinar por teléfono, selector rápido de demora (`25/35/45/60` min) con envío WhatsApp, verificación de comprobantes y botón de ajuste de stock.
- `StockAdjustmentModal.tsx`: modal de edición rápida por falta de stock con recálculo inmediato y envío de aviso actualizado por WhatsApp.
- `MotoDispatchPanel.tsx`: armado de Comanda para la Moto con datos del cliente, circuito ordenado `1° Shop Shell -> 2° Panadería -> 3° Restobar -> 4° Entrega en domicilio`, copia formateada e impresión limpia (`@media print`).
- `DailyCashClosePanel.tsx`: Control de Caja y Pedidos Entregados por Día (selector de fecha, facturación productos, envíos, transferencias verificadas/pendientes, cierre de turno y exportación CSV).

---

## 4. Conformación y Utilización de la Base de Datos (Supabase)

### Tablas del Núcleo Compartido (escalables a ventas por local y stock de depósito)
1. `locales`: unidades de negocio (`codigo`, `nombre`, `tipo`, `direccion`, `lat`, `lng`, `telefono_whatsapp`, `activo`).
2. `horarios_local`: horarios por día de semana (`hora_apertura`, `hora_cierre`, `hora_corte_cocina`, `solo_delivery`).
3. `depositos`: depósitos central y sucursales (`codigo`, `nombre`, `es_central`).
4. `categorias` y `productos`: catálogo maestro con flag `requiere_cocina` y `local_id` opcional.
5. `stock_local_deposito` y `movimientos_stock`: preparadas para control de inventario por local o depósito central (`ingreso`, `egreso`, `transferencia`, `venta_delivery`, `ajuste_faltante`).

### Tablas de Operación Delivery, Rutas y Caja
6. `zonas_entrega`: polígonos GeoJSON, tarifas y tiempos estimados (`PERIMETRO_SALADILLO`, `FUERA_PERIMETRO`).
7. `clientes`: directorio de clientes por WhatsApp.
8. `pedidos`: cabecera del pedido (`numero_pedido` autoincremental desde 1000, `local_id`, `estado`, `es_dentro_perimetro`, `subtotal`, `costo_envio`, `descuento`, `total`, `metodo_pago`, `paga_con`, `vuelto`, `resumen_whatsapp`, `demora_estimada_min`, `comprobante_verificado`, `comprobante_nota`).
9. `pedido_items`: detalle con `local_id`, `unidad_negocio_codigo`, `cantidad_pedida`, `cantidad_final`, `subtotal_item` (`GENERATED ALWAYS`), `estado_item` (`activo`, `ajustado`, `sin_stock`), `motivo_ajuste`.
10. `pedido_eventos_auditoria`: bitácora JSONB de cambios (`creacion`, `cambio_estado`, `ajuste_sin_stock`, `asignacion_ruta`, `whatsapp_generado`).
11. `comandas_ruta` y `comanda_paradas`: despacho de moto (`pedido_id` único en paradas para evitar doble asignación).
12. `cierres_caja_diario`: consolidación por `(local_id, fecha_operativa)` con columna calculada `diferencia`.

### Triggers y Vistas
- `trg_recalcular_totales_pedido`: recalcula `subtotal`, `total` y `vuelto` en `pedidos` automáticamente al insertar/actualizar/borrar filas de `pedido_items`.
- `v_resumen_ventas_local`: vista agregada por local y fecha en zona horaria Argentina.

---

## 5. Posibles Fallas y Riesgos Técnicos Actuales

1. **Persistencia parcial en memoria en rutas y cierre de caja (`operations_service.py`):**
   - `create_order`, `adjust_order_items_for_stock`, `update_order_status` y `update_order_payment_receipt` sincronizan con Supabase cuando está disponible, pero `create_moto_route` y `close_daily_cash` operan principalmente sobre `_MEMORY_ROUTES` / `_MEMORY_ORDERS` y aún no leen/escriben directamente en `comandas_ruta`, `comanda_paradas` y `cierres_caja_diario` de Supabase. Ante un reinicio del servidor backend, las comandas y cierres en memoria se pierden.
2. **Backend FastAPI aún no desplegado en producción:**
   - El frontend apunta a Vercel (`lavienesaya.com.ar`), pero el backend necesita desplegarse en un servidor HTTPS (Render/Railway/Fly.io/VPS) y configurar `VITE_API_URL` en Vercel para que el sitio en producción no intente conectarse a `localhost:8000`.
3. **Ausencia de autenticación / control de acceso en el Centro de Operaciones:**
   - Actualmente `App.tsx` permite alternar libremente entre "Cliente (Móvil)" y "Operador (PC Windows)" mediante un botón en la barra superior, y los endpoints de operador (`PATCH /estado`, `PATCH /comprobante`, `POST /rutas`, `POST /caja/cerrar`) no requieren token JWT / login de Supabase Auth. En producción, cualquier usuario podría abrir la vista de operador si no se separa por ruta/autenticación.
4. **Catálogo de productos en Supabase vs fallback estático:**
   - `catalog_service.py` / `catalogo.py` consultan `locales` desde Supabase, pero `listar_productos()` sigue sirviendo `DEFAULT_PRODUCTOS` en memoria en lugar de consultar `public.productos` de Supabase (con filtro de stock/activo).
5. **Precisión exacta del polígono de Saladillo:**
   - `SALADILLO_PERIMETER_POLYGON` usa un cuadrante rectangular aproximado (`-59.7935` a `-59.7635`, `-35.6275` a `-35.6495`) representativo de las calles Dellatorre, Arrospide, M. Ledesma y Tomás Lissalde. Conviene validar las coordenadas exactas de los 4 vértices reales en mapa.
6. **Geocodificación con Nominatim:**
   - Nominatim público tiene límite estricto de 1 req/seg y puede fallar o devolver ambigüedades en calles rurales; actualmente tiene un buen fallback por diccionario local, pero para producción conviene ampliar el callejero de Saladillo o integrar Google Maps / Geoapify / Mapbox con API key en `.env`.
7. **Migración `006_centro_operaciones.sql`:**
   - Si el usuario solo aplicó hasta `005`, las columnas `demora_estimada_min`, `comprobante_verificado` y `comprobante_nota` aún no existirán en Supabase hasta ejecutar `006`.
8. **Pedidos multi-unidad frente a `pedidos.local_id NOT NULL` en SQL:**
   - En `002_delivery_operations.sql`, `pedidos.local_id` es `NOT NULL`, mientras que un pedido combinado tiene ítems de 3 unidades (`pedido_items.local_id` / `unidad_negocio_codigo`). Actualmente se usa el `local_id` del primer ítem/unidad cabecera en `pedidos`, lo cual funciona, pero debe tenerse en cuenta al calcular reportes de ventas por local para no imputar todo el total combinado a una sola unidad (debe sumarizarse desde `pedido_items`).

---

## 6. Posibles Mejoras y Próximos Pasos Recomendados

### Prioridad Alta (Para salir a Producción Real)
1. **Aplicar `006_centro_operaciones.sql` en Supabase** (verificar que existan las 3 columnas nuevas en `pedidos`).
2. **Desplegar Backend FastAPI en producción** (Render, Railway o VPS con HTTPS) y setear `VITE_API_URL` + `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` en Vercel; completar `git push` de los últimos cambios a `lavienesaya-stack/la-vienesa-delivery`.
3. **Autenticación y separación de rutas (Cliente vs Operador):**
   - Implementar login con **Supabase Auth** (o PIN/JWT de operador) para el Centro de Operaciones y separar rutas con `react-router-dom` (ej. `/` para App Cliente pública y `/operaciones` protegida para PC Windows).
4. **Persistencia 100% real en Supabase para Productos, Comandas y Cierre de Caja:**
   - Leer `public.productos` y `public.categorias` desde Supabase en `catalogo.py`.
   - Persistir y consultar `comandas_ruta`, `comanda_paradas` y `cierres_caja_diario` directamente en Supabase desde `operations_service.py`.
   - Hacer que el reporte de ventas por unidad de negocio sume desde `pedido_items` para pedidos combinados.

### Prioridad Media (Experiencia Operativa y Precisión)
5. **Tiempo real con Supabase Realtime (WebSockets):** suscribir `OrdersBoard.tsx` a cambios `INSERT`/`UPDATE` en `public.pedidos` para que los pedidos nuevos suenen/aparezcan al instante en la PC Windows sin esperar el polling de 20s.
6. **Ajuste fino del polígono y callejero de Saladillo:** trazar los vértices exactos de Juan Carlos Dellatorre, Carlos Arrospide, M. Ledesma y Tomás Lissalde sobre mapa real (Leaflet/Mapbox) y permitir al cliente mover un pin en mapa desde el celular.
7. **Impresión térmica (80mm):** adaptar un CSS de impresión específico para impresora térmica de comandas de cocina/moto en Windows.

### Prioridad Baja / Siguientes Etapas del Ecosistema La Vienesa
8. **Módulo de Stock de Depósito y Reposición:** activar pantallas de administración sobre `depositos`, `stock_local_deposito` y `movimientos_stock` para descontar stock automáticamente al confirmar ventas y gestionar transferencias desde Depósito Central hacia Shop Shell, Panadería y Restobar.
9. **Integración de Ventas en Salón/Mostrador por Local:** conectar las ventas presenciales de cada unidad de negocio al mismo núcleo `locales` / `productos` / `cierres_caja_diario` para administración general unificada.
