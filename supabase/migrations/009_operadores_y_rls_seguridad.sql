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
