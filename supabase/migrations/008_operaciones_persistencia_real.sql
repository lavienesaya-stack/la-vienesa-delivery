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
