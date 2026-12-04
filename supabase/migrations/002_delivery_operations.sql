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
