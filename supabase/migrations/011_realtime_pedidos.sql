-- ============================================================================
-- 011_realtime_pedidos.sql
-- Habilita Supabase Realtime (Postgres Changes) para public.pedidos de forma
-- idempotente, apoyándose en la política RLS de 009_operadores_y_rls_seguridad
-- (public.fn_es_operador_autorizado()).
-- ============================================================================

-- Garantiza payload completo en eventos UPDATE/DELETE bajo RLS
ALTER TABLE public.pedidos REPLICA IDENTITY FULL;

-- Agregar public.pedidos a la publicación supabase_realtime solo si no existe ya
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
