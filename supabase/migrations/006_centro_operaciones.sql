-- ============================================================================
-- 006_centro_operaciones.sql
-- Campos operativos para coordinación de demora estimada y verificación de
-- comprobantes de transferencia en el Centro de Operaciones.
-- ============================================================================

ALTER TABLE public.pedidos
    ADD COLUMN IF NOT EXISTS demora_estimada_min SMALLINT NOT NULL DEFAULT 35,
    ADD COLUMN IF NOT EXISTS comprobante_verificado BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS comprobante_nota TEXT NOT NULL DEFAULT '';
