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
