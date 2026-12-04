import type {
  EstadoHorario,
  Local,
  Producto,
  UnidadNegocioCatalogo,
  UnidadNegocioCodigo,
} from "../../types/domain";

export interface BusinessUnitDefinition {
  codigo: UnidadNegocioCodigo;
  defaultLocalId: string;
  nombre: string;
  nombreCorto: string;
  ubicacion: string;
  horarioTexto: string;
  corteCocinaTexto?: string;
  aperturaHHMM: string;
  cierreHHMM: string;
  corteCocinaHHMM?: string;
  accentBg: string;
  accentText: string;
  accentBorder: string;
  fallbackProductos: Producto[];
}

export const BUSINESS_UNITS: BusinessUnitDefinition[] = [
  {
    codigo: "SHOP_SHELL",
    defaultLocalId: "33333333-3333-3333-3333-333333333333",
    nombre: "Shop Shell",
    nombreCorto: "Shop Shell",
    ubicacion: "Ruta 205 y Av. Pereyra",
    horarioTexto: "07:00 a 24:00 hs",
    aperturaHHMM: "07:00",
    cierreHHMM: "24:00",
    accentBg: "bg-amber-50",
    accentText: "text-red-700",
    accentBorder: "border-amber-300",
    fallbackProductos: [
      {
        id: "shell-cafe-med",
        sku: "SHL-CAFE-MED",
        nombre: "Combo Café Latte + 3 Medialunas",
        descripcion: "Café de especialidad grande para llevar con medialunas tibias.",
        categoria_id: "cat-shell-cafe",
        categoria_nombre: "Cafetería al Paso",
        precio_base: 5400,
        requiere_cocina: false,
        activo: true,
        disponible_ahora: true,
        unidad_negocio_codigo: "SHOP_SHELL",
      },
      {
        id: "shell-tostado",
        sku: "SHL-TOST-JYQ",
        nombre: "Tostado de Migas Jamón y Queso",
        descripcion: "Triples tostados en plancha rápida, disponibles hasta las 24:00 hs.",
        categoria_id: "cat-shell-snacks",
        categoria_nombre: "Sandwichería & Snacks",
        precio_base: 6200,
        requiere_cocina: false,
        activo: true,
        disponible_ahora: true,
        unidad_negocio_codigo: "SHOP_SHELL",
      },
      {
        id: "shell-agua-coca",
        sku: "SHL-BEB-PACK",
        nombre: "Coca-Cola 1.5L + Hielo 2kg",
        descripcion: "Bebida bien fría + bolsa de hielo lista para llevar.",
        categoria_id: "cat-shell-bebidas",
        categoria_nombre: "Bebidas Frías & Kiosco",
        precio_base: 5200,
        requiere_cocina: false,
        activo: true,
        disponible_ahora: true,
        unidad_negocio_codigo: "SHOP_SHELL",
      },
      {
        id: "shell-energizante",
        sku: "SHL-ENERG-2",
        nombre: "Pack 2 Latas Speed / Monster",
        descripcion: "Energizantes bien fríos (473ml) para ruta o trasnoche.",
        categoria_id: "cat-shell-bebidas",
        categoria_nombre: "Bebidas Frías & Kiosco",
        precio_base: 6800,
        requiere_cocina: false,
        activo: true,
        disponible_ahora: true,
        unidad_negocio_codigo: "SHOP_SHELL",
      },
    ],
  },
  {
    codigo: "PANADERIA_PASTELERIA",
    defaultLocalId: "22222222-2222-2222-2222-222222222222",
    nombre: "Panadería y Pastelería",
    nombreCorto: "Panadería",
    ubicacion: "Saladillo Centro",
    horarioTexto: "07:00 a 22:00 hs",
    aperturaHHMM: "07:00",
    cierreHHMM: "22:00",
    accentBg: "bg-orange-50",
    accentText: "text-orange-900",
    accentBorder: "border-orange-300",
    fallbackProductos: [
      {
        id: "aaaa4444-4444-4444-4444-444444444444",
        sku: "FAC-DOC",
        nombre: "Docena de Facturas Surtidas",
        descripcion: "Medialunas de manteca, vigilantes, cañoncitos y crema pastelera.",
        categoria_id: "cat-panaderia",
        categoria_nombre: "Panadería & Facturas",
        precio_base: 6200,
        requiere_cocina: false,
        activo: true,
        disponible_ahora: true,
        unidad_negocio_codigo: "PANADERIA_PASTELERIA",
      },
      {
        id: "pan-sang-miga",
        sku: "PAN-MIGA-12",
        nombre: "12 Sándwiches de Miga Surtidos",
        descripcion: "Jamón y queso, salame, roquefort y primavera en pan artesanal.",
        categoria_id: "cat-panaderia",
        categoria_nombre: "Panadería & Facturas",
        precio_base: 14500,
        requiere_cocina: false,
        activo: true,
        disponible_ahora: true,
        unidad_negocio_codigo: "PANADERIA_PASTELERIA",
      },
      {
        id: "pan-tarta-dulce",
        sku: "PAS-LEMON-POR",
        nombre: "Porción Lemon Pie / Chocotorta",
        descripcion: "Pastelería fresca del día elaborada en La Vienesa.",
        categoria_id: "cat-pasteleria",
        categoria_nombre: "Pastelería Artesanal",
        precio_base: 4900,
        requiere_cocina: false,
        activo: true,
        disponible_ahora: true,
        unidad_negocio_codigo: "PANADERIA_PASTELERIA",
      },
      {
        id: "pan-pan-campo",
        sku: "PAN-CAMPO",
        nombre: "Pan de Campo + Chipá x6",
        descripcion: "Horneado artesanal del día, corteza crocante.",
        categoria_id: "cat-panaderia",
        categoria_nombre: "Panadería & Facturas",
        precio_base: 4600,
        requiere_cocina: false,
        activo: true,
        disponible_ahora: true,
        unidad_negocio_codigo: "PANADERIA_PASTELERIA",
      },
    ],
  },
  {
    codigo: "RESTOBAR",
    defaultLocalId: "11111111-1111-1111-1111-111111111111",
    nombre: "Restobar",
    nombreCorto: "Restobar",
    ubicacion: "Moreno y Mitre",
    horarioTexto: "07:00 a 24:00 hs",
    corteCocinaTexto: "Cocina hasta las 23:00 hs",
    aperturaHHMM: "07:00",
    cierreHHMM: "24:00",
    corteCocinaHHMM: "23:00",
    accentBg: "bg-stone-100",
    accentText: "text-stone-900",
    accentBorder: "border-stone-300",
    fallbackProductos: [
      {
        id: "aaaa1111-1111-1111-1111-111111111111",
        sku: "HAM-COMP",
        nombre: "Hamburguesa La Vienesa Completa",
        descripcion: "Medallón doble, cheddar, panceta, huevo y papas fritas.",
        categoria_id: "cat-cocina",
        categoria_nombre: "Hamburguesas & Lomos (Cocina)",
        precio_base: 9500,
        requiere_cocina: true,
        activo: true,
        disponible_ahora: true,
        unidad_negocio_codigo: "RESTOBAR",
      },
      {
        id: "aaaa2222-2222-2222-2222-222222222222",
        sku: "LOM-ESP",
        nombre: "Lomo Completo en Pan Casero",
        descripcion: "Bife de lomo, jamón, queso, lechuga, tomate, huevo y papas.",
        categoria_id: "cat-cocina",
        categoria_nombre: "Hamburguesas & Lomos (Cocina)",
        precio_base: 12500,
        requiere_cocina: true,
        activo: true,
        disponible_ahora: true,
        unidad_negocio_codigo: "RESTOBAR",
      },
      {
        id: "aaaa3333-3333-3333-3333-333333333333",
        sku: "PIZ-MUZ",
        nombre: "Pizza Muzzarella Grande",
        descripcion: "8 porciones con salsa casera, muzzarella y aceitunas.",
        categoria_id: "cat-pizzas",
        categoria_nombre: "Pizzas & Empanadas (Cocina)",
        precio_base: 10800,
        requiere_cocina: true,
        activo: true,
        disponible_ahora: true,
        unidad_negocio_codigo: "RESTOBAR",
      },
      {
        id: "aaaa5555-5555-5555-5555-555555555555",
        sku: "BEB-COCA15",
        nombre: "Coca-Cola 1.5L (Sin cocina)",
        descripcion: "Botella fría 1.5 litros — disponible hasta las 24:00 hs.",
        categoria_id: "cat-bebidas",
        categoria_nombre: "Bebidas & Postres Fríos",
        precio_base: 3800,
        requiere_cocina: false,
        activo: true,
        disponible_ahora: true,
        unidad_negocio_codigo: "RESTOBAR",
      },
    ],
  },
];

export function getArgentinaTimeHHMM(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const hour = parts.find((p) => p.type === "hour")?.value || "00";
  const minute = parts.find((p) => p.type === "minute")?.value || "00";
  return `${hour === "24" ? "00" : hour}:${minute}`;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function evaluateUnitScheduleLive(
  unit: BusinessUnitDefinition,
  localId: string,
  nowHHMM: string = getArgentinaTimeHHMM()
): EstadoHorario {
  const nowMin = toMinutes(nowHHMM);
  const openMin = toMinutes(unit.aperturaHHMM);
  const closeMin = unit.cierreHHMM === "24:00" ? 24 * 60 : toMinutes(unit.cierreHHMM);
  const localAbierto = nowMin >= openMin && nowMin < closeMin;

  if (!localAbierto) {
    return {
      local_id: localId,
      local_nombre: unit.nombre,
      local_abierto: false,
      cocina_habilitada: false,
      hora_actual_arg: nowHHMM,
      unidad_codigo: unit.codigo,
      hora_corte_cocina: unit.corteCocinaHHMM || null,
      mensaje: `Cerrado • Horario ${unit.horarioTexto}`,
    };
  }

  if (unit.corteCocinaHHMM) {
    const cutoffMin = toMinutes(unit.corteCocinaHHMM);
    if (nowMin >= cutoffMin) {
      return {
        local_id: localId,
        local_nombre: unit.nombre,
        local_abierto: true,
        cocina_habilitada: false,
        hora_actual_arg: nowHHMM,
        unidad_codigo: unit.codigo,
        hora_corte_cocina: unit.corteCocinaHHMM,
        mensaje: `Cocina cerrada desde ${unit.corteCocinaHHMM} hs • Solo bebidas y sin cocina hasta 24:00 hs`,
      };
    }
    return {
      local_id: localId,
      local_nombre: unit.nombre,
      local_abierto: true,
      cocina_habilitada: true,
      hora_actual_arg: nowHHMM,
      unidad_codigo: unit.codigo,
      hora_corte_cocina: unit.corteCocinaHHMM,
      mensaje: `Abierto • Cocina habilitada hasta ${unit.corteCocinaHHMM} hs`,
    };
  }

  return {
    local_id: localId,
    local_nombre: unit.nombre,
    local_abierto: true,
    cocina_habilitada: true,
    hora_actual_arg: nowHHMM,
    unidad_codigo: unit.codigo,
    hora_corte_cocina: null,
    mensaje: `Abierto ahora • Hasta las ${unit.cierreHHMM} hs`,
  };
}

export function matchUnidadCodigo(local: Partial<Local>): UnidadNegocioCodigo | null {
  const code = (local.codigo || "").toUpperCase();
  const name = (local.nombre || "").toUpperCase();
  if (code.includes("SHELL") || name.includes("SHELL")) return "SHOP_SHELL";
  if (code.includes("PANAD") || name.includes("PANAD") || local.tipo === "panaderia") {
    return "PANADERIA_PASTELERIA";
  }
  if (code.includes("RESTO") || name.includes("RESTO") || local.tipo === "restobar") {
    return "RESTOBAR";
  }
  return null;
}

export function isProductoDisponible(
  prod: Producto,
  estadoHorario: EstadoHorario
): boolean {
  if (!prod.activo) return false;
  if (!estadoHorario.local_abierto) return false;
  if (prod.requiere_cocina && !estadoHorario.cocina_habilitada) return false;
  return true;
}

export function buildUnifiedCatalogUnits(
  localesFromApi: Local[],
  apiProductsByLocalId: Record<string, Producto[]>,
  apiHorariosByLocalId: Record<string, EstadoHorario>,
  nowHHMM: string
): UnidadNegocioCatalogo[] {
  const localByUnit = new Map<UnidadNegocioCodigo, Local>();
  for (const loc of localesFromApi) {
    const unitCode = matchUnidadCodigo(loc);
    if (unitCode && !localByUnit.has(unitCode)) {
      localByUnit.set(unitCode, loc);
    }
  }

  return BUSINESS_UNITS.map((unitDef) => {
    const matchedLocal = localByUnit.get(unitDef.codigo);
    const localId = matchedLocal?.id || unitDef.defaultLocalId;

    // Evaluamos el horario en vivo con las reglas oficiales de la unidad
    // y respetamos si la API marcó el local explícitamente cerrado por feriado/desactivación
    const liveSchedule = evaluateUnitScheduleLive(unitDef, localId, nowHHMM);
    const apiSchedule = matchedLocal ? apiHorariosByLocalId[matchedLocal.id] : undefined;
    const estadoHorario: EstadoHorario =
      apiSchedule && apiSchedule.mensaje.toLowerCase().includes("cerrado hoy")
        ? apiSchedule
        : liveSchedule;

    const apiProducts = matchedLocal ? apiProductsByLocalId[matchedLocal.id] || [] : [];
    const dedicatedApiProducts = apiProducts.filter((p) => {
      if (p.unidad_negocio_codigo) {
        return p.unidad_negocio_codigo.toUpperCase().includes(unitDef.codigo.split("_")[0]);
      }
      if (p.local_id) {
        return p.local_id === localId;
      }
      return false;
    });

    const sourceProducts =
      dedicatedApiProducts.length > 0
        ? dedicatedApiProducts
        : unitDef.fallbackProductos;

    const productos = sourceProducts.map((prod) => ({
      ...prod,
      local_id: localId,
      unidad_negocio_codigo: unitDef.codigo,
      unidad_negocio_nombre: unitDef.nombre,
      disponible_ahora: isProductoDisponible(prod, estadoHorario),
    }));

    return {
      codigo: unitDef.codigo,
      local_id: localId,
      nombre: unitDef.nombre,
      ubicacion: matchedLocal?.direccion || unitDef.ubicacion,
      horarioTexto: unitDef.horarioTexto,
      corteCocinaTexto: unitDef.corteCocinaTexto,
      aperturaHHMM: unitDef.aperturaHHMM,
      cierreHHMM: unitDef.cierreHHMM,
      corteCocinaHHMM: unitDef.corteCocinaHHMM,
      estadoHorario,
      productos,
      telefonoWhatsapp: matchedLocal?.telefono_whatsapp || "5492344400000",
    };
  });
}
