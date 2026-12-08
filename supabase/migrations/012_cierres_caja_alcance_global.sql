-- ============================================================================
-- 012_cierres_caja_alcance_global.sql
-- Permite distinguir de forma limpia cierres de caja GLOBALES (alcance='GLOBAL',
-- local_id IS NULL) de cierres POR UNIDAD DE NEGOCIO (alcance='LOCAL',
-- local_id NOT NULL), evitando que un cierre global sobrescriba el cierre del
-- Restobar del mismo día (ni viceversa).
-- ============================================================================

-- 1. Agregar columna alcance (filas existentes pasan a 'LOCAL' por defecto)
ALTER TABLE public.cierres_caja_diario
    ADD COLUMN IF NOT EXISTS alcance VARCHAR(15) NOT NULL DEFAULT 'LOCAL';

-- 2. Permitir local_id NULL únicamente cuando alcance = 'GLOBAL'
ALTER TABLE public.cierres_caja_diario
    ALTER COLUMN local_id DROP NOT NULL;

-- 3. Asegurar constraints de dominio para alcance y coherencia con local_id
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

-- 4. Reemplazar restricción UNIQUE (local_id, fecha_operativa) por índices únicos parciales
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
