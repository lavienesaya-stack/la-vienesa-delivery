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
