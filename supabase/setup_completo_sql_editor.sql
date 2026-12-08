-- ============================================================================
-- 001_core_schema.sql
-- La VienesaYa Delivery (Saladillo, Buenos Aires, Argentina)
-- Núcleo compartido escalable: locales, horarios, depósitos, catálogo y stock.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. Locales (Restobar, Panadería, Rotisería, Sucursales)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.locales (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo VARCHAR(40) NOT NULL UNIQUE,
    nombre VARCHAR(120) NOT NULL,
    tipo VARCHAR(30) NOT NULL CHECK (tipo IN ('restobar', 'panaderia', 'rotiseria', 'sucursal')),
    direccion TEXT NOT NULL,
    lat NUMERIC(9, 6) NOT NULL,
    lng NUMERIC(9, 6) NOT NULL,
    telefono_whatsapp VARCHAR(30) NOT NULL,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. Horarios por local (incluye corte de cocina para Restobar a las 23:00 hs)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.horarios_local (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    local_id UUID NOT NULL REFERENCES public.locales(id) ON DELETE CASCADE,
    dia_semana SMALLINT NOT NULL CHECK (dia_semana BETWEEN 0 AND 6), -- 0=Lunes .. 6=Domingo (ISO Python)
    hora_apertura TIME NOT NULL,
    hora_cierre TIME NOT NULL,
    hora_corte_cocina TIME NULL, -- Ej: 23:00:00 en Restobar
    solo_delivery BOOLEAN NOT NULL DEFAULT FALSE,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (local_id, dia_semana)
);

-- ----------------------------------------------------------------------------
-- 3. Depósitos (Central y por sucursal para futuro control integral de stock)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.depositos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo VARCHAR(40) NOT NULL UNIQUE,
    nombre VARCHAR(120) NOT NULL,
    es_central BOOLEAN NOT NULL DEFAULT FALSE,
    direccion TEXT,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. Categorías y Productos
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre VARCHAR(80) NOT NULL UNIQUE,
    orden SMALLINT NOT NULL DEFAULT 0,
    requiere_cocina BOOLEAN NOT NULL DEFAULT FALSE,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.productos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sku VARCHAR(50) NOT NULL UNIQUE,
    nombre VARCHAR(140) NOT NULL,
    descripcion TEXT DEFAULT '',
    categoria_id UUID NOT NULL REFERENCES public.categorias(id) ON DELETE RESTRICT,
    precio_base NUMERIC(12, 2) NOT NULL CHECK (precio_base >= 0),
    requiere_cocina BOOLEAN NOT NULL DEFAULT FALSE,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 5. Stock unificado por Local o Depósito + Movimientos de Auditoría
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_local_deposito (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    producto_id UUID NOT NULL REFERENCES public.productos(id) ON DELETE CASCADE,
    local_id UUID NULL REFERENCES public.locales(id) ON DELETE CASCADE,
    deposito_id UUID NULL REFERENCES public.depositos(id) ON DELETE CASCADE,
    cantidad_actual NUMERIC(12, 3) NOT NULL DEFAULT 0 CHECK (cantidad_actual >= 0),
    stock_minimo NUMERIC(12, 3) NOT NULL DEFAULT 0 CHECK (stock_minimo >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_stock_owner CHECK (
        (local_id IS NOT NULL AND deposito_id IS NULL) OR
        (local_id IS NULL AND deposito_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_producto_local
    ON public.stock_local_deposito (producto_id, local_id)
    WHERE local_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_producto_deposito
    ON public.stock_local_deposito (producto_id, deposito_id)
    WHERE deposito_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.movimientos_stock (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    producto_id UUID NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
    local_id UUID NULL REFERENCES public.locales(id) ON DELETE SET NULL,
    deposito_id UUID NULL REFERENCES public.depositos(id) ON DELETE SET NULL,
    tipo_movimiento VARCHAR(30) NOT NULL CHECK (
        tipo_movimiento IN ('ingreso', 'egreso', 'transferencia', 'venta_delivery', 'ajuste_faltante')
    ),
    cantidad NUMERIC(12, 3) NOT NULL,
    referencia_pedido_id UUID NULL,
    usuario_operador VARCHAR(80) NOT NULL DEFAULT 'sistema',
    observacion TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);


-- ============================================================================
-- 002_delivery_operations.sql
-- La VienesaYa Delivery (Saladillo, Buenos Aires, Argentina)
-- Operación delivery: zonas/perímetro, clientes, pedidos, ajuste stock, rutas y caja.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Zonas de entrega y perímetro urbano de Saladillo
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.zonas_entrega (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo VARCHAR(40) NOT NULL UNIQUE, -- Ej: PERIMETRO_SALADILLO, FUERA_PERIMETRO
    nombre VARCHAR(120) NOT NULL,
    poligono_geojson JSONB NULL, -- Polígono con vértices Dellatorre, Arrospide, M. Ledesma, Tomás Lissalde
    costo_envio NUMERIC(12, 2) NOT NULL CHECK (costo_envio >= 0),
    tiempo_estimado_min SMALLINT NOT NULL DEFAULT 35,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. Clientes
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clientes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre VARCHAR(120) NOT NULL,
    telefono_whatsapp VARCHAR(30) NOT NULL UNIQUE,
    direccion_habitual TEXT NOT NULL DEFAULT '',
    referencias TEXT DEFAULT '',
    lat NUMERIC(9, 6) NULL,
    lng NUMERIC(9, 6) NULL,
    zona_id UUID NULL REFERENCES public.zonas_entrega(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 3. Pedidos y Detalle de Ítems (con soporte de ajuste por falta de stock)
-- ----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.seq_numero_pedido START 1000;

CREATE TABLE IF NOT EXISTS public.pedidos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    numero_pedido BIGINT NOT NULL UNIQUE DEFAULT nextval('public.seq_numero_pedido'),
    local_id UUID NOT NULL REFERENCES public.locales(id) ON DELETE RESTRICT,
    cliente_id UUID NULL REFERENCES public.clientes(id) ON DELETE SET NULL,
    cliente_nombre VARCHAR(120) NOT NULL,
    cliente_whatsapp VARCHAR(30) NOT NULL,
    estado VARCHAR(30) NOT NULL DEFAULT 'pendiente' CHECK (
        estado IN ('pendiente', 'confirmado', 'en_preparacion', 'ajuste_stock', 'en_ruta', 'entregado', 'cancelado')
    ),
    direccion_entrega TEXT NOT NULL,
    referencias TEXT DEFAULT '',
    lat NUMERIC(9, 6) NOT NULL,
    lng NUMERIC(9, 6) NOT NULL,
    zona_entrega_id UUID NULL REFERENCES public.zonas_entrega(id) ON DELETE SET NULL,
    es_dentro_perimetro BOOLEAN NOT NULL DEFAULT TRUE,
    subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
    costo_envio NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (costo_envio >= 0),
    descuento NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (descuento >= 0),
    total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total >= 0),
    metodo_pago VARCHAR(25) NOT NULL CHECK (
        metodo_pago IN ('efectivo', 'transferencia', 'mercadopago', 'debito')
    ),
    paga_con NUMERIC(12, 2) NULL CHECK (paga_con IS NULL OR paga_con >= 0),
    vuelto NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (vuelto >= 0),
    resumen_whatsapp TEXT DEFAULT '',
    observaciones TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.pedido_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pedido_id UUID NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
    producto_id UUID NOT NULL REFERENCES public.productos(id) ON DELETE RESTRICT,
    nombre_snapshot VARCHAR(140) NOT NULL,
    cantidad_pedida SMALLINT NOT NULL CHECK (cantidad_pedida > 0),
    cantidad_final SMALLINT NOT NULL CHECK (cantidad_final >= 0),
    precio_unitario NUMERIC(12, 2) NOT NULL CHECK (precio_unitario >= 0),
    subtotal_item NUMERIC(12, 2) GENERATED ALWAYS AS (cantidad_final * precio_unitario) STORED,
    estado_item VARCHAR(20) NOT NULL DEFAULT 'activo' CHECK (
        estado_item IN ('activo', 'ajustado', 'sin_stock')
    ),
    motivo_ajuste TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.pedido_eventos_auditoria (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pedido_id UUID NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
    tipo_evento VARCHAR(40) NOT NULL CHECK (
        tipo_evento IN ('creacion', 'cambio_estado', 'ajuste_sin_stock', 'asignacion_ruta', 'whatsapp_generado')
    ),
    detalle_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    operador VARCHAR(80) NOT NULL DEFAULT 'sistema',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. Comandas de Ruta para Moto
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.comandas_ruta (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo_ruta VARCHAR(40) NOT NULL UNIQUE,
    local_origen_id UUID NOT NULL REFERENCES public.locales(id) ON DELETE RESTRICT,
    repartidor_nombre VARCHAR(100) NOT NULL,
    moto_patente VARCHAR(20) DEFAULT '',
    estado VARCHAR(20) NOT NULL DEFAULT 'armando' CHECK (
        estado IN ('armando', 'en_camino', 'finalizada')
    ),
    total_a_rendir_efectivo NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_a_rendir_efectivo >= 0),
    fecha_salida TIMESTAMPTZ NULL,
    fecha_regreso TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.comanda_paradas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    comanda_id UUID NOT NULL REFERENCES public.comandas_ruta(id) ON DELETE CASCADE,
    pedido_id UUID NOT NULL UNIQUE REFERENCES public.pedidos(id) ON DELETE RESTRICT,
    orden_entrega SMALLINT NOT NULL CHECK (orden_entrega > 0),
    estado_entrega VARCHAR(20) NOT NULL DEFAULT 'pendiente' CHECK (
        estado_entrega IN ('pendiente', 'entregado', 'no_encontrado')
    ),
    cobrado_efectivo NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cobrado_efectivo >= 0),
    hora_entrega TIMESTAMPTZ NULL,
    observacion TEXT DEFAULT ''
);

-- ----------------------------------------------------------------------------
-- 5. Cierre de Caja Diario por Local
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cierres_caja_diario (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    local_id UUID NOT NULL REFERENCES public.locales(id) ON DELETE RESTRICT,
    fecha_operativa DATE NOT NULL,
    estado VARCHAR(15) NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta', 'cerrada')),
    operador_apertura VARCHAR(80) NOT NULL DEFAULT 'operador',
    operador_cierre VARCHAR(80) NULL,
    total_ventas_brutas NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_envios NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_ajustes_stock NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_efectivo_esperado NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_efectivo_real NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_transferencias NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_digital NUMERIC(12, 2) NOT NULL DEFAULT 0,
    diferencia NUMERIC(12, 2) GENERATED ALWAYS AS (total_efectivo_real - total_efectivo_esperado) STORED,
    observaciones TEXT DEFAULT '',
    cerrado_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (local_id, fecha_operativa)
);


-- ============================================================================
-- 003_rls_and_functions.sql
-- Índices, triggers de recálculo/updated_at, vistas operativas y políticas RLS.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Índices de rendimiento
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_pedidos_local_estado_fecha
    ON public.pedidos (local_id, estado, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pedidos_fecha
    ON public.pedidos (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pedido_items_pedido
    ON public.pedido_items (pedido_id);

CREATE INDEX IF NOT EXISTS idx_horarios_local_dia
    ON public.horarios_local (local_id, dia_semana);

CREATE INDEX IF NOT EXISTS idx_comanda_paradas_comanda
    ON public.comanda_paradas (comanda_id, orden_entrega);

-- ----------------------------------------------------------------------------
-- 2. Trigger genérico de updated_at
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_locales_updated_at ON public.locales;
CREATE TRIGGER trg_locales_updated_at
    BEFORE UPDATE ON public.locales
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_productos_updated_at ON public.productos;
CREATE TRIGGER trg_productos_updated_at
    BEFORE UPDATE ON public.productos
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_pedidos_updated_at ON public.pedidos;
CREATE TRIGGER trg_pedidos_updated_at
    BEFORE UPDATE ON public.pedidos
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_pedido_items_updated_at ON public.pedido_items;
CREATE TRIGGER trg_pedido_items_updated_at
    BEFORE UPDATE ON public.pedido_items
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Trigger de recálculo automático de subtotal y total al editar ítems
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_recalcular_totales_pedido()
RETURNS TRIGGER AS $$
DECLARE
    v_pedido_id UUID;
    v_subtotal NUMERIC(12, 2);
    v_costo_envio NUMERIC(12, 2);
    v_descuento NUMERIC(12, 2);
    v_paga_con NUMERIC(12, 2);
    v_total NUMERIC(12, 2);
BEGIN
    v_pedido_id := COALESCE(NEW.pedido_id, OLD.pedido_id);

    SELECT COALESCE(SUM(subtotal_item), 0)
    INTO v_subtotal
    FROM public.pedido_items
    WHERE pedido_id = v_pedido_id AND estado_item <> 'sin_stock';

    SELECT costo_envio, descuento, paga_con
    INTO v_costo_envio, v_descuento, v_paga_con
    FROM public.pedidos
    WHERE id = v_pedido_id;

    v_total := GREATEST(0, v_subtotal + COALESCE(v_costo_envio, 0) - COALESCE(v_descuento, 0));

    UPDATE public.pedidos
    SET subtotal = v_subtotal,
        total = v_total,
        vuelto = CASE
            WHEN metodo_pago = 'efectivo' AND v_paga_con IS NOT NULL AND v_paga_con >= v_total
                THEN v_paga_con - v_total
            ELSE 0
        END
    WHERE id = v_pedido_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_recalcular_totales_pedido ON public.pedido_items;
CREATE TRIGGER trg_recalcular_totales_pedido
    AFTER INSERT OR UPDATE OR DELETE ON public.pedido_items
    FOR EACH ROW EXECUTE FUNCTION public.fn_recalcular_totales_pedido();

-- ----------------------------------------------------------------------------
-- 4. Vistas operativas (Ventas por local y estado de caja diario)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_resumen_ventas_local AS
SELECT
    p.local_id,
    l.nombre AS local_nombre,
    DATE(p.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires') AS fecha_operativa,
    COUNT(*) FILTER (WHERE p.estado <> 'cancelado') AS cantidad_pedidos,
    COALESCE(SUM(p.subtotal) FILTER (WHERE p.estado <> 'cancelado'), 0) AS total_productos,
    COALESCE(SUM(p.costo_envio) FILTER (WHERE p.estado <> 'cancelado'), 0) AS total_envios,
    COALESCE(SUM(p.total) FILTER (WHERE p.estado <> 'cancelado'), 0) AS total_ventas,
    COALESCE(SUM(p.total) FILTER (WHERE p.estado <> 'cancelado' AND p.metodo_pago = 'efectivo'), 0) AS total_efectivo,
    COALESCE(SUM(p.total) FILTER (WHERE p.estado <> 'cancelado' AND p.metodo_pago = 'transferencia'), 0) AS total_transferencia,
    COALESCE(SUM(p.total) FILTER (WHERE p.estado <> 'cancelado' AND p.metodo_pago IN ('mercadopago', 'debito')), 0) AS total_digital
FROM public.pedidos p
JOIN public.locales l ON l.id = p.local_id
GROUP BY p.local_id, l.nombre, DATE(p.created_at AT TIME ZONE 'America/Argentina/Buenos_Aires');

-- ----------------------------------------------------------------------------
-- 5. Seguridad RLS (Row Level Security)
-- ----------------------------------------------------------------------------
ALTER TABLE public.locales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.horarios_local ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.depositos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categorias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_local_deposito ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movimientos_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zonas_entrega ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_eventos_auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comandas_ruta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comanda_paradas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cierres_caja_diario ENABLE ROW LEVEL SECURITY;

-- Lectura pública controlada para catálogo, locales, horarios y zonas activas
DROP POLICY IF EXISTS "Lectura publica locales activos" ON public.locales;
CREATE POLICY "Lectura publica locales activos" ON public.locales
    FOR SELECT USING (activo = TRUE);

DROP POLICY IF EXISTS "Lectura publica horarios activos" ON public.horarios_local;
CREATE POLICY "Lectura publica horarios activos" ON public.horarios_local
    FOR SELECT USING (activo = TRUE);

DROP POLICY IF EXISTS "Lectura publica categorias activas" ON public.categorias;
CREATE POLICY "Lectura publica categorias activas" ON public.categorias
    FOR SELECT USING (activo = TRUE);

DROP POLICY IF EXISTS "Lectura publica productos activos" ON public.productos;
CREATE POLICY "Lectura publica productos activos" ON public.productos
    FOR SELECT USING (activo = TRUE);

DROP POLICY IF EXISTS "Lectura publica zonas activas" ON public.zonas_entrega;
CREATE POLICY "Lectura publica zonas activas" ON public.zonas_entrega
    FOR SELECT USING (activo = TRUE);

-- Acceso total para service_role (usado por el backend FastAPI)
-- Nota: en Supabase, service_role bypassa RLS por defecto, pero se dejan políticas explícitas para claridad operativa.


-- ============================================================================
-- 001_saladillo_base.sql
-- Seed inicial para La VienesaYa Delivery (Saladillo, Buenos Aires, Argentina)
-- ============================================================================

-- 1. Locales
INSERT INTO public.locales (codigo, nombre, tipo, direccion, lat, lng, telefono_whatsapp)
VALUES
    ('RESTOBAR_CENTRO', 'La Vienesa Restobar', 'restobar', 'Av. San Martín y Rivadavia, Saladillo', -35.637500, -59.778800, '5492344400001'),
    ('PANADERIA_CENTRAL', 'La Vienesa Panadería & Rotisería', 'panaderia', 'Av. Moreno 3100, Saladillo', -35.639200, -59.781100, '5492344400002')
ON CONFLICT (codigo) DO NOTHING;

-- 2. Depósito Central
INSERT INTO public.depositos (codigo, nombre, es_central, direccion)
VALUES
    ('DEP_CENTRAL', 'Depósito Central La Vienesa', TRUE, 'Parque Industrial / Base Saladillo')
ON CONFLICT (codigo) DO NOTHING;

-- 3. Horarios por Local
-- Restobar: abierto 11:00 a 00:30 (corte de cocina estricto a las 23:00 hs)
INSERT INTO public.horarios_local (local_id, dia_semana, hora_apertura, hora_cierre, hora_corte_cocina, solo_delivery)
SELECT l.id, d.dia, '11:00:00'::TIME, '23:59:00'::TIME, '23:00:00'::TIME, FALSE
FROM public.locales l
CROSS JOIN generate_series(0, 6) AS d(dia)
WHERE l.codigo = 'RESTOBAR_CENTRO'
ON CONFLICT (local_id, dia_semana) DO NOTHING;

-- Panadería & Rotisería: 07:30 a 21:30 sin corte anticipado de cocina
INSERT INTO public.horarios_local (local_id, dia_semana, hora_apertura, hora_cierre, hora_corte_cocina, solo_delivery)
SELECT l.id, d.dia, '07:30:00'::TIME, '21:30:00'::TIME, NULL, FALSE
FROM public.locales l
CROSS JOIN generate_series(0, 6) AS d(dia)
WHERE l.codigo = 'PANADERIA_CENTRAL'
ON CONFLICT (local_id, dia_semana) DO NOTHING;

-- 4. Zonas de entrega en Saladillo
-- Perímetro delimitado por: Juan Carlos Dellatorre, Carlos Arrospide, M. Ledesma y Tomás Lissalde
INSERT INTO public.zonas_entrega (codigo, nombre, poligono_geojson, costo_envio, tiempo_estimado_min)
VALUES (
    'PERIMETRO_SALADILLO',
    'Dentro del Perímetro Urbano (Dellatorre - Arrospide - M. Ledesma - Tomás Lissalde)',
    '{
        "type": "Polygon",
        "coordinates": [[
            [-59.7935, -35.6275],
            [-59.7635, -35.6275],
            [-59.7635, -35.6495],
            [-59.7935, -35.6495],
            [-59.7935, -35.6275]
        ]]
    }'::jsonb,
    1500.00,
    30
),
(
    'FUERA_PERIMETRO',
    'Fuera del Perímetro Urbano (Barrios / Quintas Saladillo)',
    NULL,
    2500.00,
    45
)
ON CONFLICT (codigo) DO NOTHING;

-- 5. Categorías
INSERT INTO public.categorias (nombre, orden, requiere_cocina)
VALUES
    ('Hamburguesas & Lomos (Cocina)', 1, TRUE),
    ('Pizzas & Empanadas (Cocina)', 2, TRUE),
    ('Minutas & Guarniciones (Cocina)', 3, TRUE),
    ('Panadería & Facturas', 4, FALSE),
    ('Bebidas & Postres Fríos', 5, FALSE)
ON CONFLICT (nombre) DO NOTHING;

-- 6. Productos base
INSERT INTO public.productos (sku, nombre, descripcion, categoria_id, precio_base, requiere_cocina)
SELECT 'HAM-COMP', 'Hamburguesa La Vienesa Completa', 'Medallón doble, cheddar, panceta, huevo y papas fritas', c.id, 9500.00, TRUE
FROM public.categorias c WHERE c.nombre = 'Hamburguesas & Lomos (Cocina)'
ON CONFLICT (sku) DO NOTHING;

INSERT INTO public.productos (sku, nombre, descripcion, categoria_id, precio_base, requiere_cocina)
SELECT 'LOM-ESP', 'Lomo Completo en Pan Casero', 'Bife de lomo, jamón, queso, lechuga, tomate, huevo y papas', c.id, 12500.00, TRUE
FROM public.categorias c WHERE c.nombre = 'Hamburguesas & Lomos (Cocina)'
ON CONFLICT (sku) DO NOTHING;

INSERT INTO public.productos (sku, nombre, descripcion, categoria_id, precio_base, requiere_cocina)
SELECT 'PIZ-MUZ', 'Pizza Muzzarella Grande', '8 porciones con salsa casera, muzzarella y aceitunas', c.id, 10800.00, TRUE
FROM public.categorias c WHERE c.nombre = 'Pizzas & Empanadas (Cocina)'
ON CONFLICT (sku) DO NOTHING;

INSERT INTO public.productos (sku, nombre, descripcion, categoria_id, precio_base, requiere_cocina)
SELECT 'FAC-DOC', 'Docena de Facturas Surtidas', 'Medialunas de manteca, vigilantes y crema pastelera', c.id, 6200.00, FALSE
FROM public.categorias c WHERE c.nombre = 'Panadería & Facturas'
ON CONFLICT (sku) DO NOTHING;

INSERT INTO public.productos (sku, nombre, descripcion, categoria_id, precio_base, requiere_cocina)
SELECT 'BEB-COCA15', 'Coca-Cola 1.5L', 'Botella fría 1.5 litros', c.id, 3800.00, FALSE
FROM public.categorias c WHERE c.nombre = 'Bebidas & Postres Fríos'
ON CONFLICT (sku) DO NOTHING;


-- ============================================================================
-- 005_unidades_negocio_saladillo.sql
-- Actualiza las 3 unidades de negocio oficiales de La VienesaYa Delivery
-- y habilita ítems multi-unidad en un mismo pedido.
-- ============================================================================

-- 1. Asegurar soporte de unidad de negocio por ítem en pedidos combinados
ALTER TABLE public.pedido_items
    ADD COLUMN IF NOT EXISTS local_id UUID NULL REFERENCES public.locales(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS unidad_negocio_codigo VARCHAR(40) NOT NULL DEFAULT 'RESTOBAR';

ALTER TABLE public.productos
    ADD COLUMN IF NOT EXISTS local_id UUID NULL REFERENCES public.locales(id) ON DELETE SET NULL;

-- 2. Upsert de las 3 unidades de negocio oficiales en Saladillo
INSERT INTO public.locales (codigo, nombre, tipo, direccion, lat, lng, telefono_whatsapp, activo)
VALUES
    ('SHOP_SHELL', 'Shop Shell', 'sucursal', 'Ruta 205 y Av. Pereyra, Saladillo', -35.630500, -59.768500, '5492344400000', TRUE),
    ('PANADERIA_PASTELERIA', 'Panadería y Pastelería', 'panaderia', 'Av. Moreno 3100, Saladillo', -35.639200, -59.781100, '5492344400000', TRUE),
    ('RESTOBAR', 'Restobar', 'restobar', 'Moreno y Mitre, Saladillo', -35.637800, -59.779500, '5492344400000', TRUE)
ON CONFLICT (codigo) DO UPDATE SET
    nombre = EXCLUDED.nombre,
    tipo = EXCLUDED.tipo,
    direccion = EXCLUDED.direccion,
    lat = EXCLUDED.lat,
    lng = EXCLUDED.lng,
    telefono_whatsapp = EXCLUDED.telefono_whatsapp,
    activo = TRUE;

-- 3. Horarios exactos por unidad de negocio (0=Lunes .. 6=Domingo)
-- Shop Shell: 07:00 a 24:00 (23:59:59)
INSERT INTO public.horarios_local (local_id, dia_semana, hora_apertura, hora_cierre, hora_corte_cocina, solo_delivery, activo)
SELECT l.id, d.dia, '07:00:00'::TIME, '23:59:59'::TIME, NULL, FALSE, TRUE
FROM public.locales l
CROSS JOIN generate_series(0, 6) AS d(dia)
WHERE l.codigo = 'SHOP_SHELL'
ON CONFLICT (local_id, dia_semana) DO UPDATE SET
    hora_apertura = EXCLUDED.hora_apertura,
    hora_cierre = EXCLUDED.hora_cierre,
    hora_corte_cocina = EXCLUDED.hora_corte_cocina,
    activo = TRUE;

-- 4. Desactivar códigos legados del seed inicial (004) para dejar activas solo las 3 unidades oficiales
UPDATE public.locales
SET activo = FALSE
WHERE codigo IN ('RESTOBAR_CENTRO', 'PANADERIA_CENTRAL');

-- Panadería y Pastelería: 07:00 a 22:00
INSERT INTO public.horarios_local (local_id, dia_semana, hora_apertura, hora_cierre, hora_corte_cocina, solo_delivery, activo)
SELECT l.id, d.dia, '07:00:00'::TIME, '22:00:00'::TIME, NULL, FALSE, TRUE
FROM public.locales l
CROSS JOIN generate_series(0, 6) AS d(dia)
WHERE l.codigo = 'PANADERIA_PASTELERIA'
ON CONFLICT (local_id, dia_semana) DO UPDATE SET
    hora_apertura = EXCLUDED.hora_apertura,
    hora_cierre = EXCLUDED.hora_cierre,
    hora_corte_cocina = EXCLUDED.hora_corte_cocina,
    activo = TRUE;

-- 4. Desactivar códigos legados del seed inicial (004) para dejar activas solo las 3 unidades oficiales
UPDATE public.locales
SET activo = FALSE
WHERE codigo IN ('RESTOBAR_CENTRO', 'PANADERIA_CENTRAL');

-- Restobar: 07:00 a 24:00, cocina hasta las 23:00 hs
INSERT INTO public.horarios_local (local_id, dia_semana, hora_apertura, hora_cierre, hora_corte_cocina, solo_delivery, activo)
SELECT l.id, d.dia, '07:00:00'::TIME, '23:59:59'::TIME, '23:00:00'::TIME, FALSE, TRUE
FROM public.locales l
CROSS JOIN generate_series(0, 6) AS d(dia)
WHERE l.codigo = 'RESTOBAR'
ON CONFLICT (local_id, dia_semana) DO UPDATE SET
    hora_apertura = EXCLUDED.hora_apertura,
    hora_cierre = EXCLUDED.hora_cierre,
    hora_corte_cocina = EXCLUDED.hora_corte_cocina,
    activo = TRUE;

-- 4. Desactivar códigos legados del seed inicial (004) para dejar activas solo las 3 unidades oficiales
UPDATE public.locales
SET activo = FALSE
WHERE codigo IN ('RESTOBAR_CENTRO', 'PANADERIA_CENTRAL');


-- ============================================================================
-- 006_centro_operaciones.sql
-- Campos operativos para coordinación de demora estimada y verificación de
-- comprobantes de transferencia en el Centro de Operaciones.
-- ============================================================================

ALTER TABLE public.pedidos
    ADD COLUMN IF NOT EXISTS demora_estimada_min SMALLINT NOT NULL DEFAULT 35,
    ADD COLUMN IF NOT EXISTS comprobante_verificado BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS comprobante_nota TEXT NOT NULL DEFAULT '';


-- ============================================================================
-- 007_configuracion_y_catalogo_admin.sql
-- Configuración editable desde el panel (Alias/CBU, WhatsApp, tarifas),
-- y asignación de productos base a las 3 unidades de negocio oficiales.
-- ============================================================================

-- 1. Tabla de configuración operativa del sistema (singleton 'DEFAULT')
CREATE TABLE IF NOT EXISTS public.configuracion_sistema (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo VARCHAR(30) NOT NULL UNIQUE DEFAULT 'DEFAULT',
    bank_alias VARCHAR(100) NOT NULL DEFAULT 'LAVIENESA.SALADILLO',
    bank_cbu VARCHAR(40) NOT NULL DEFAULT '0000000000000000000000',
    bank_titular VARCHAR(120) NOT NULL DEFAULT 'La Vienesa S.R.L.',
    whatsapp_operaciones VARCHAR(30) NOT NULL DEFAULT '5492344400000',
    tarifa_envio_dentro NUMERIC(12, 2) NOT NULL DEFAULT 1500.00 CHECK (tarifa_envio_dentro >= 0),
    tarifa_envio_fuera NUMERIC(12, 2) NOT NULL DEFAULT 2500.00 CHECK (tarifa_envio_fuera >= 0),
    updated_by VARCHAR(80) NOT NULL DEFAULT 'sistema',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_configuracion_sistema_updated_at ON public.configuracion_sistema;
CREATE TRIGGER trg_configuracion_sistema_updated_at
    BEFORE UPDATE ON public.configuracion_sistema
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

INSERT INTO public.configuracion_sistema (
    codigo,
    bank_alias,
    bank_cbu,
    bank_titular,
    whatsapp_operaciones,
    tarifa_envio_dentro,
    tarifa_envio_fuera
)
VALUES (
    'DEFAULT',
    'LAVIENESA.SALADILLO',
    '0000000000000000000000',
    'La Vienesa S.R.L.',
    '5492344400000',
    1500.00,
    2500.00
)
ON CONFLICT (codigo) DO NOTHING;

-- RLS para configuracion_sistema (lectura pública de datos de pago/envío; escritura vía service_role)
ALTER TABLE public.configuracion_sistema ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Lectura publica configuracion sistema" ON public.configuracion_sistema;
CREATE POLICY "Lectura publica configuracion sistema" ON public.configuracion_sistema
    FOR SELECT USING (TRUE);

-- 2. Asegurar columna local_id en productos y vincular los productos base de 004 a las 3 unidades oficiales
ALTER TABLE public.productos
    ADD COLUMN IF NOT EXISTS local_id UUID NULL REFERENCES public.locales(id) ON DELETE SET NULL;

UPDATE public.productos
SET local_id = (SELECT id FROM public.locales WHERE codigo = 'RESTOBAR' LIMIT 1)
WHERE sku IN ('HAM-COMP', 'LOM-ESP', 'PIZ-MUZ')
  AND local_id IS NULL;

UPDATE public.productos
SET local_id = (SELECT id FROM public.locales WHERE codigo = 'PANADERIA_PASTELERIA' LIMIT 1)
WHERE sku IN ('FAC-DOC')
  AND local_id IS NULL;

UPDATE public.productos
SET local_id = (SELECT id FROM public.locales WHERE codigo = 'SHOP_SHELL' LIMIT 1)
WHERE sku IN ('BEB-COCA15')
  AND local_id IS NULL;

-- 3. Categoría adicional útil para Shop Shell
INSERT INTO public.categorias (nombre, orden, requiere_cocina)
VALUES ('Kiosco & Cafetería Shop', 6, FALSE)
ON CONFLICT (nombre) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_productos_local_activo
    ON public.productos (local_id, activo);


-- ============================================================================
-- 008_operaciones_persistencia_real.sql
-- Completa columnas operativas para persistencia real de comandas de ruta,
-- métricas de cierre de caja diario y consultas multi-unidad por pedido_items.
-- ============================================================================

-- 1. Columnas adicionales en comandas_ruta para recuperar hoja de ruta completa
ALTER TABLE public.comandas_ruta
    ADD COLUMN IF NOT EXISTS pasos_retiro_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS resumen_whatsapp_moto TEXT NOT NULL DEFAULT '';

-- 2. Columnas métricas del Centro de Operaciones en cierres_caja_diario
ALTER TABLE public.cierres_caja_diario
    ADD COLUMN IF NOT EXISTS cantidad_entregados INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS total_facturacion_productos NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS transferencias_verificadas NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS transferencias_pendientes NUMERIC(12, 2) NOT NULL DEFAULT 0;

-- 3. Asegurar columnas multi-unidad en pedido_items e índices para consultas rápidas
ALTER TABLE public.pedido_items
    ADD COLUMN IF NOT EXISTS local_id UUID NULL REFERENCES public.locales(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS unidad_negocio_codigo VARCHAR(40) NOT NULL DEFAULT 'RESTOBAR';

CREATE INDEX IF NOT EXISTS idx_pedido_items_local_unidad
    ON public.pedido_items (local_id, unidad_negocio_codigo);

CREATE INDEX IF NOT EXISTS idx_comandas_ruta_created
    ON public.comandas_ruta (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cierres_caja_fecha
    ON public.cierres_caja_diario (fecha_operativa DESC, local_id);


-- ============================================================================
-- 009_operadores_y_rls_seguridad.sql
-- Tabla de operadores autorizados vinculados a Supabase Auth y refuerzo de RLS
-- para proteger las tablas operativas del Centro de Operaciones.
-- ============================================================================

-- 1. Tabla de operadores autorizados (por email o user_id de auth.users)
CREATE TABLE IF NOT EXISTS public.operadores_autorizados (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    email VARCHAR(160) NOT NULL UNIQUE,
    nombre VARCHAR(120) NOT NULL DEFAULT 'Operador La Vienesa',
    rol VARCHAR(30) NOT NULL DEFAULT 'operador' CHECK (rol IN ('admin', 'operador', 'supervisor')),
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_operadores_autorizados_updated_at ON public.operadores_autorizados;
CREATE TRIGGER trg_operadores_autorizados_updated_at
    BEFORE UPDATE ON public.operadores_autorizados
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

ALTER TABLE public.operadores_autorizados ENABLE ROW LEVEL SECURITY;

-- Función helper para validar en RLS si el usuario autenticado actual es operador activo
CREATE OR REPLACE FUNCTION public.fn_es_operador_autorizado()
RETURNS BOOLEAN AS $$
BEGIN
    IF auth.role() = 'service_role' THEN
        RETURN TRUE;
    END IF;

    IF auth.uid() IS NULL THEN
        RETURN FALSE;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.operadores_autorizados op
        WHERE op.activo = TRUE
          AND (
              op.user_id = auth.uid()
              OR LOWER(op.email) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
          )
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE;

-- Políticas de lectura propia en operadores_autorizados
DROP POLICY IF EXISTS "Operador ve su propio registro" ON public.operadores_autorizados;
CREATE POLICY "Operador ve su propio registro" ON public.operadores_autorizados
    FOR SELECT
    TO authenticated
    USING (
        user_id = auth.uid()
        OR LOWER(email) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
    );

-- Refuerzo RLS para tablas operativas cuando se accede con sesión authenticated
DROP POLICY IF EXISTS "Operadores gestionan pedidos" ON public.pedidos;
CREATE POLICY "Operadores gestionan pedidos" ON public.pedidos
    FOR ALL
    TO authenticated
    USING (public.fn_es_operador_autorizado())
    WITH CHECK (public.fn_es_operador_autorizado());

DROP POLICY IF EXISTS "Operadores gestionan pedido_items" ON public.pedido_items;
CREATE POLICY "Operadores gestionan pedido_items" ON public.pedido_items
    FOR ALL
    TO authenticated
    USING (public.fn_es_operador_autorizado())
    WITH CHECK (public.fn_es_operador_autorizado());

DROP POLICY IF EXISTS "Operadores leen auditoria pedidos" ON public.pedido_eventos_auditoria;
CREATE POLICY "Operadores leen auditoria pedidos" ON public.pedido_eventos_auditoria
    FOR ALL
    TO authenticated
    USING (public.fn_es_operador_autorizado())
    WITH CHECK (public.fn_es_operador_autorizado());

DROP POLICY IF EXISTS "Operadores gestionan comandas_ruta" ON public.comandas_ruta;
CREATE POLICY "Operadores gestionan comandas_ruta" ON public.comandas_ruta
    FOR ALL
    TO authenticated
    USING (public.fn_es_operador_autorizado())
    WITH CHECK (public.fn_es_operador_autorizado());

DROP POLICY IF EXISTS "Operadores gestionan comanda_paradas" ON public.comanda_paradas;
CREATE POLICY "Operadores gestionan comanda_paradas" ON public.comanda_paradas
    FOR ALL
    TO authenticated
    USING (public.fn_es_operador_autorizado())
    WITH CHECK (public.fn_es_operador_autorizado());

DROP POLICY IF EXISTS "Operadores gestionan cierres_caja" ON public.cierres_caja_diario;
CREATE POLICY "Operadores gestionan cierres_caja" ON public.cierres_caja_diario
    FOR ALL
    TO authenticated
    USING (public.fn_es_operador_autorizado())
    WITH CHECK (public.fn_es_operador_autorizado());


-- ============================================================================
-- 010_producto_imagen.sql
-- Agrega imagen_url a public.productos y crea el bucket público 'productos-fotos'
-- en Supabase Storage para fotos de productos cargadas desde el Bloque C.
-- ============================================================================

ALTER TABLE public.productos
    ADD COLUMN IF NOT EXISTS imagen_url TEXT NOT NULL DEFAULT '';

-- Bucket público en Supabase Storage (idempotente)
INSERT INTO storage.buckets (id, name, public)
VALUES ('productos-fotos', 'productos-fotos', TRUE)
ON CONFLICT (id) DO UPDATE SET public = TRUE;

-- Lectura pública de fotos de productos
DROP POLICY IF EXISTS "Lectura publica fotos productos" ON storage.objects;
CREATE POLICY "Lectura publica fotos productos" ON storage.objects
    FOR SELECT
    USING (bucket_id = 'productos-fotos');

-- Escritura autenticada para operadores autorizados
DROP POLICY IF EXISTS "Operadores suben fotos productos" ON storage.objects;
CREATE POLICY "Operadores suben fotos productos" ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (bucket_id = 'productos-fotos' AND public.fn_es_operador_autorizado());

DROP POLICY IF EXISTS "Operadores actualizan fotos productos" ON storage.objects;
CREATE POLICY "Operadores actualizan fotos productos" ON storage.objects
    FOR UPDATE
    TO authenticated
    USING (bucket_id = 'productos-fotos' AND public.fn_es_operador_autorizado());

DROP POLICY IF EXISTS "Operadores eliminan fotos productos" ON storage.objects;
CREATE POLICY "Operadores eliminan fotos productos" ON storage.objects
    FOR DELETE
    TO authenticated
    USING (bucket_id = 'productos-fotos' AND public.fn_es_operador_autorizado());


-- ============================================================================
-- 011_realtime_pedidos.sql
-- Habilita Supabase Realtime (Postgres Changes) para public.pedidos de forma
-- idempotente, apoyándose en la política RLS de 009_operadores_y_rls_seguridad
-- (public.fn_es_operador_autorizado()).
-- ============================================================================

ALTER TABLE public.pedidos REPLICA IDENTITY FULL;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_publication
        WHERE pubname = 'supabase_realtime'
    ) THEN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'pedidos'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.pedidos;
        END IF;
    END IF;
END $$;

-- ============================================================================
-- 012_cierres_caja_alcance_global.sql
-- Permite distinguir cierres de caja GLOBALES (alcance='GLOBAL', local_id NULL)
-- de cierres POR LOCAL (alcance='LOCAL', local_id NOT NULL), evitando colisión
-- entre cierre global ('ALL') y cierre individual de RESTOBAR.
-- ============================================================================

ALTER TABLE public.cierres_caja_diario
    ADD COLUMN IF NOT EXISTS alcance VARCHAR(15) NOT NULL DEFAULT 'LOCAL';

ALTER TABLE public.cierres_caja_diario
    ALTER COLUMN local_id DROP NOT NULL;

ALTER TABLE public.cierres_caja_diario
    DROP CONSTRAINT IF EXISTS chk_cierres_caja_alcance;
ALTER TABLE public.cierres_caja_diario
    ADD CONSTRAINT chk_cierres_caja_alcance
    CHECK (alcance IN ('GLOBAL', 'LOCAL'));

ALTER TABLE public.cierres_caja_diario
    DROP CONSTRAINT IF EXISTS chk_cierres_caja_alcance_local;
ALTER TABLE public.cierres_caja_diario
    ADD CONSTRAINT chk_cierres_caja_alcance_local
    CHECK (
        (alcance = 'GLOBAL' AND local_id IS NULL)
        OR (alcance = 'LOCAL' AND local_id IS NOT NULL)
    );

ALTER TABLE public.cierres_caja_diario
    DROP CONSTRAINT IF EXISTS cierres_caja_diario_local_id_fecha_operativa_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_cierres_caja_global_fecha
    ON public.cierres_caja_diario (fecha_operativa)
    WHERE alcance = 'GLOBAL';

CREATE UNIQUE INDEX IF NOT EXISTS uq_cierres_caja_local_fecha
    ON public.cierres_caja_diario (local_id, fecha_operativa)
    WHERE alcance = 'LOCAL';

CREATE INDEX IF NOT EXISTS idx_cierres_caja_alcance_fecha
    ON public.cierres_caja_diario (alcance, fecha_operativa DESC, local_id);
