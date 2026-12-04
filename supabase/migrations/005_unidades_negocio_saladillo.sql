-- ============================================================================
-- 005_unidades_negocio_saladillo.sql
-- Actualiza las 3 unidades de negocio oficiales de La VienesaYa Delivery
-- y habilita ítems multi-unidad en un mismo pedido.
-- ============================================================================

-- 1. Asegurar soporte de unidad de negocio por ítem en pedidos combinados
ALTER TABLE public.pedido_items
    ADD COLUMN IF NOT EXISTS local_id UUID NULL REFERENCES public.locales(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS unidad_negocio_codigo VARCHAR(40) NOT NULL DEFAULT 'RESTOBAR';

ALTER TABLE public.productos
    ADD COLUMN IF NOT EXISTS local_id UUID NULL REFERENCES public.locales(id) ON DELETE SET NULL;

-- 2. Upsert de las 3 unidades de negocio oficiales en Saladillo
INSERT INTO public.locales (codigo, nombre, tipo, direccion, lat, lng, telefono_whatsapp, activo)
VALUES
    ('SHOP_SHELL', 'Shop Shell', 'sucursal', 'Ruta 205 y Av. Pereyra, Saladillo', -35.630500, -59.768500, '5492344400000', TRUE),
    ('PANADERIA_PASTELERIA', 'Panadería y Pastelería', 'panaderia', 'Av. Moreno 3100, Saladillo', -35.639200, -59.781100, '5492344400000', TRUE),
    ('RESTOBAR', 'Restobar', 'restobar', 'Moreno y Mitre, Saladillo', -35.637800, -59.779500, '5492344400000', TRUE)
ON CONFLICT (codigo) DO UPDATE SET
    nombre = EXCLUDED.nombre,
    tipo = EXCLUDED.tipo,
    direccion = EXCLUDED.direccion,
    lat = EXCLUDED.lat,
    lng = EXCLUDED.lng,
    telefono_whatsapp = EXCLUDED.telefono_whatsapp,
    activo = TRUE;

-- 3. Horarios exactos por unidad de negocio (0=Lunes .. 6=Domingo)
-- Shop Shell: 07:00 a 24:00 (23:59:59)
INSERT INTO public.horarios_local (local_id, dia_semana, hora_apertura, hora_cierre, hora_corte_cocina, solo_delivery, activo)
SELECT l.id, d.dia, '07:00:00'::TIME, '23:59:59'::TIME, NULL, FALSE, TRUE
FROM public.locales l
CROSS JOIN generate_series(0, 6) AS d(dia)
WHERE l.codigo = 'SHOP_SHELL'
ON CONFLICT (local_id, dia_semana) DO UPDATE SET
    hora_apertura = EXCLUDED.hora_apertura,
    hora_cierre = EXCLUDED.hora_cierre,
    hora_corte_cocina = EXCLUDED.hora_corte_cocina,
    activo = TRUE;

-- 4. Desactivar códigos legados del seed inicial (004) para dejar activas solo las 3 unidades oficiales
UPDATE public.locales
SET activo = FALSE
WHERE codigo IN ('RESTOBAR_CENTRO', 'PANADERIA_CENTRAL');

-- Panadería y Pastelería: 07:00 a 22:00
INSERT INTO public.horarios_local (local_id, dia_semana, hora_apertura, hora_cierre, hora_corte_cocina, solo_delivery, activo)
SELECT l.id, d.dia, '07:00:00'::TIME, '22:00:00'::TIME, NULL, FALSE, TRUE
FROM public.locales l
CROSS JOIN generate_series(0, 6) AS d(dia)
WHERE l.codigo = 'PANADERIA_PASTELERIA'
ON CONFLICT (local_id, dia_semana) DO UPDATE SET
    hora_apertura = EXCLUDED.hora_apertura,
    hora_cierre = EXCLUDED.hora_cierre,
    hora_corte_cocina = EXCLUDED.hora_corte_cocina,
    activo = TRUE;

-- 4. Desactivar códigos legados del seed inicial (004) para dejar activas solo las 3 unidades oficiales
UPDATE public.locales
SET activo = FALSE
WHERE codigo IN ('RESTOBAR_CENTRO', 'PANADERIA_CENTRAL');

-- Restobar: 07:00 a 24:00, cocina hasta las 23:00 hs
INSERT INTO public.horarios_local (local_id, dia_semana, hora_apertura, hora_cierre, hora_corte_cocina, solo_delivery, activo)
SELECT l.id, d.dia, '07:00:00'::TIME, '23:59:59'::TIME, '23:00:00'::TIME, FALSE, TRUE
FROM public.locales l
CROSS JOIN generate_series(0, 6) AS d(dia)
WHERE l.codigo = 'RESTOBAR'
ON CONFLICT (local_id, dia_semana) DO UPDATE SET
    hora_apertura = EXCLUDED.hora_apertura,
    hora_cierre = EXCLUDED.hora_cierre,
    hora_corte_cocina = EXCLUDED.hora_corte_cocina,
    activo = TRUE;

-- 4. Desactivar códigos legados del seed inicial (004) para dejar activas solo las 3 unidades oficiales
UPDATE public.locales
SET activo = FALSE
WHERE codigo IN ('RESTOBAR_CENTRO', 'PANADERIA_CENTRAL');
