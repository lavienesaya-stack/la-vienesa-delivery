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
