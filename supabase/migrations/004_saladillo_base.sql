-- ============================================================================
-- 001_saladillo_base.sql
-- Seed inicial para La VienesaYa Delivery (Saladillo, Buenos Aires, Argentina)
-- ============================================================================

-- 1. Locales
INSERT INTO public.locales (codigo, nombre, tipo, direccion, lat, lng, telefono_whatsapp)
VALUES
    ('RESTOBAR_CENTRO', 'La Vienesa Restobar', 'restobar', 'Av. San Martín y Rivadavia, Saladillo', -35.637500, -59.778800, '5492344400001'),
    ('PANADERIA_CENTRAL', 'La Vienesa Panadería & Rotisería', 'panaderia', 'Av. Moreno 3100, Saladillo', -35.639200, -59.781100, '5492344400002')
ON CONFLICT (codigo) DO NOTHING;

-- 2. Depósito Central
INSERT INTO public.depositos (codigo, nombre, es_central, direccion)
VALUES
    ('DEP_CENTRAL', 'Depósito Central La Vienesa', TRUE, 'Parque Industrial / Base Saladillo')
ON CONFLICT (codigo) DO NOTHING;

-- 3. Horarios por Local
-- Restobar: abierto 11:00 a 00:30 (corte de cocina estricto a las 23:00 hs)
INSERT INTO public.horarios_local (local_id, dia_semana, hora_apertura, hora_cierre, hora_corte_cocina, solo_delivery)
SELECT l.id, d.dia, '11:00:00'::TIME, '23:59:00'::TIME, '23:00:00'::TIME, FALSE
FROM public.locales l
CROSS JOIN generate_series(0, 6) AS d(dia)
WHERE l.codigo = 'RESTOBAR_CENTRO'
ON CONFLICT (local_id, dia_semana) DO NOTHING;

-- Panadería & Rotisería: 07:30 a 21:30 sin corte anticipado de cocina
INSERT INTO public.horarios_local (local_id, dia_semana, hora_apertura, hora_cierre, hora_corte_cocina, solo_delivery)
SELECT l.id, d.dia, '07:30:00'::TIME, '21:30:00'::TIME, NULL, FALSE
FROM public.locales l
CROSS JOIN generate_series(0, 6) AS d(dia)
WHERE l.codigo = 'PANADERIA_CENTRAL'
ON CONFLICT (local_id, dia_semana) DO NOTHING;

-- 4. Zonas de entrega en Saladillo
-- Perímetro delimitado por: Juan Carlos Dellatorre, Carlos Arrospide, M. Ledesma y Tomás Lissalde
INSERT INTO public.zonas_entrega (codigo, nombre, poligono_geojson, costo_envio, tiempo_estimado_min)
VALUES (
    'PERIMETRO_SALADILLO',
    'Dentro del Perímetro Urbano (Dellatorre - Arrospide - M. Ledesma - Tomás Lissalde)',
    '{
        "type": "Polygon",
        "coordinates": [[
            [-59.7935, -35.6275],
            [-59.7635, -35.6275],
            [-59.7635, -35.6495],
            [-59.7935, -35.6495],
            [-59.7935, -35.6275]
        ]]
    }'::jsonb,
    1500.00,
    30
),
(
    'FUERA_PERIMETRO',
    'Fuera del Perímetro Urbano (Barrios / Quintas Saladillo)',
    NULL,
    2500.00,
    45
)
ON CONFLICT (codigo) DO NOTHING;

-- 5. Categorías
INSERT INTO public.categorias (nombre, orden, requiere_cocina)
VALUES
    ('Hamburguesas & Lomos (Cocina)', 1, TRUE),
    ('Pizzas & Empanadas (Cocina)', 2, TRUE),
    ('Minutas & Guarniciones (Cocina)', 3, TRUE),
    ('Panadería & Facturas', 4, FALSE),
    ('Bebidas & Postres Fríos', 5, FALSE)
ON CONFLICT (nombre) DO NOTHING;

-- 6. Productos base
INSERT INTO public.productos (sku, nombre, descripcion, categoria_id, precio_base, requiere_cocina)
SELECT 'HAM-COMP', 'Hamburguesa La Vienesa Completa', 'Medallón doble, cheddar, panceta, huevo y papas fritas', c.id, 9500.00, TRUE
FROM public.categorias c WHERE c.nombre = 'Hamburguesas & Lomos (Cocina)'
ON CONFLICT (sku) DO NOTHING;

INSERT INTO public.productos (sku, nombre, descripcion, categoria_id, precio_base, requiere_cocina)
SELECT 'LOM-ESP', 'Lomo Completo en Pan Casero', 'Bife de lomo, jamón, queso, lechuga, tomate, huevo y papas', c.id, 12500.00, TRUE
FROM public.categorias c WHERE c.nombre = 'Hamburguesas & Lomos (Cocina)'
ON CONFLICT (sku) DO NOTHING;

INSERT INTO public.productos (sku, nombre, descripcion, categoria_id, precio_base, requiere_cocina)
SELECT 'PIZ-MUZ', 'Pizza Muzzarella Grande', '8 porciones con salsa casera, muzzarella y aceitunas', c.id, 10800.00, TRUE
FROM public.categorias c WHERE c.nombre = 'Pizzas & Empanadas (Cocina)'
ON CONFLICT (sku) DO NOTHING;

INSERT INTO public.productos (sku, nombre, descripcion, categoria_id, precio_base, requiere_cocina)
SELECT 'FAC-DOC', 'Docena de Facturas Surtidas', 'Medialunas de manteca, vigilantes y crema pastelera', c.id, 6200.00, FALSE
FROM public.categorias c WHERE c.nombre = 'Panadería & Facturas'
ON CONFLICT (sku) DO NOTHING;

INSERT INTO public.productos (sku, nombre, descripcion, categoria_id, precio_base, requiere_cocina)
SELECT 'BEB-COCA15', 'Coca-Cola 1.5L', 'Botella fría 1.5 litros', c.id, 3800.00, FALSE
FROM public.categorias c WHERE c.nombre = 'Bebidas & Postres Fríos'
ON CONFLICT (sku) DO NOTHING;
