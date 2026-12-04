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
