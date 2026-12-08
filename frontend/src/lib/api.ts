import type {
  CategoriaAdmin,
  CierreCaja,
  ComandaRuta,
  ConfigPago,
  ConfiguracionSistema,
  ConfiguracionSistemaUpdatePayload,
  EstadoHorario,
  EstadoPedido,
  GeoCheckRequestInput,
  GeoCheckResponse,
  HorarioUnidadAdmin,
  HorarioUnidadAdminUpdatePayload,
  Local,
  MetodoPago,
  OperadorAutorizado,
  OperadorAutorizadoCreatePayload,
  OperadorAutorizadoUpdatePayload,
  OperatorProfile,
  Pedido,
  Producto,
  ProductoAdminCreatePayload,
  ProductoAdminUpdatePayload,
} from "../types/domain";

const API_BASE =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.PROD ? "/api/v1" : "http://localhost:8000/api/v1");

export const AUTH_ERROR_EVENT = "lavienesa:auth-error";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function isAuthError(err: unknown): err is ApiError {
  return err instanceof ApiError && (err.status === 401 || err.status === 403);
}

function notifyAuthError(status: number, message: string): void {
  if (typeof window !== "undefined" && (status === 401 || status === 403)) {
    window.dispatchEvent(
      new CustomEvent(AUTH_ERROR_EVENT, { detail: { status, message } })
    );
  }
}

async function parseErrorResponse(res: Response): Promise<ApiError> {
  const err = await res.json().catch(() => ({ detail: res.statusText }));
  let detailText =
    typeof err.detail === "string"
      ? err.detail
      : Array.isArray(err.detail)
        ? err.detail
            .map((d: { msg?: string }) => d.msg || "Error de validación")
            .join(", ")
        : "Error de comunicación con la API";

  if (res.status === 401 && (!detailText || detailText === "Unauthorized")) {
    detailText = "Sesión expirada o no autenticada. Volvé a iniciar sesión.";
  } else if (res.status === 403 && (!detailText || detailText === "Forbidden")) {
    detailText = "Tu cuenta no tiene permisos de operador para esta acción.";
  }

  notifyAuthError(res.status, detailText);
  return new ApiError(detailText, res.status);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  const text = await res.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

async function authHeaders(extra?: HeadersInit): Promise<HeadersInit> {
  const { getSupabaseAccessToken } = await import("./supabaseClient");
  const token = await getSupabaseAccessToken();
  const base: Record<string, string> = {};
  if (extra) {
    new Headers(extra).forEach((value, key) => {
      base[key] = value;
    });
  }
  if (token) {
    base["Authorization"] = `Bearer ${token}`;
  }
  return base;
}

async function authRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = await authHeaders(init?.headers);
  return request<T>(path, { ...init, headers });
}

const SALADILLO_FALLBACK_GEO = {
  dentro: { lat: -35.6375, lng: -59.7788 },
  fuera: { lat: -35.66, lng: -59.81 },
};

const SALADILLO_OUTSIDE_KEYWORDS = [
  "quinta",
  "quintas",
  "ruta 205",
  "ruta 51",
  "cazon",
  "cazón",
  "polvaredas",
  "del carril",
  "alvear",
  "aeroclub",
  "parque industrial",
  "31 de julio",
  "procrear",
];

const SALADILLO_INSIDE_KEYWORDS = [
  "rivadavia",
  "san martin",
  "san martín",
  "moreno",
  "mitre",
  "belgrano",
  "sarmiento",
  "sojo",
  "frocham",
  "ibañez frocham",
  "pereyra",
  "almafuerte",
  "roca",
  "yriyoyen",
  "yrigoyen",
  "25 de mayo",
  "9 de julio",
  "12 de octubre",
  "sargento cabral",
  "dellatorre",
  "arrospide",
  "ledesma",
  "lissalde",
];

async function geocodeSaladilloAddress(
  direccion: string
): Promise<{ lat: number; lng: number; displayName?: string; source: string }> {
  const normalized = direccion.toLowerCase();
  const hasSaladillo = normalized.includes("saladillo");
  const query = hasSaladillo
    ? `${direccion}, Buenos Aires, Argentina`
    : `${direccion}, Saladillo, Buenos Aires, Argentina`;

  try {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 3500);
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=ar&q=${encodeURIComponent(
      query
    )}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    window.clearTimeout(timeoutId);

    if (res.ok) {
      const results = (await res.json()) as Array<{
        lat: string;
        lon: string;
        display_name?: string;
      }>;
      if (results.length > 0) {
        const parsedLat = Number(results[0].lat);
        const parsedLng = Number(results[0].lon);
        // Validar que caiga en el partido de Saladillo aprox.
        if (
          Number.isFinite(parsedLat) &&
          Number.isFinite(parsedLng) &&
          parsedLat >= -35.85 &&
          parsedLat <= -35.45 &&
          parsedLng >= -60.05 &&
          parsedLng <= -59.55
        ) {
          return {
            lat: parsedLat,
            lng: parsedLng,
            displayName: results[0].display_name,
            source: "Nominatim OpenStreetMap",
          };
        }
      }
    }
  } catch {
    // Continuar con heurística local de Saladillo
  }

  const looksOutside = SALADILLO_OUTSIDE_KEYWORDS.some((kw) => normalized.includes(kw));
  if (looksOutside) {
    return {
      ...SALADILLO_FALLBACK_GEO.fuera,
      source: "Referencia zonal Saladillo (fuera de perímetro)",
    };
  }

  const looksInside = SALADILLO_INSIDE_KEYWORDS.some((kw) => normalized.includes(kw));
  if (looksInside) {
    return {
      ...SALADILLO_FALLBACK_GEO.dentro,
      source: "Referencia calles céntricas Saladillo",
    };
  }

  return {
    ...SALADILLO_FALLBACK_GEO.dentro,
    source: "Centro Saladillo (referencia base)",
  };
}

export const DEFAULT_CONFIG_PAGO: ConfigPago = {
  titular: "La Vienesa Saladillo S.R.L.",
  alias: "LAVIENESA.SALADILLO",
  cbu: "0110444220044400123456",
  banco: "Banco de la Nación Argentina",
  cuit: "30-71000000-8",
  whatsapp_centro_operaciones: "5492344400000",
  nombre_centro_operaciones: "Centro de Operaciones La VienesaYa",
  instrucciones:
    "Transferí el total exacto a la cuenta única y enviá el comprobante por WhatsApp antes de que salga la moto.",
  es_respaldo_local: true,
};

function normalizeConfigPago(raw: Record<string, unknown>): ConfigPago {
  const titular = String(
    raw.titular || raw.nombre_titular || DEFAULT_CONFIG_PAGO.titular
  );
  const alias = String(raw.alias || raw.alias_cbu || DEFAULT_CONFIG_PAGO.alias);
  const cbu = String(raw.cbu || raw.cvu || raw.cbu_cvu || DEFAULT_CONFIG_PAGO.cbu);
  const whatsapp = String(
    raw.whatsapp_centro_operaciones ||
      raw.whatsapp_operaciones ||
      raw.telefono_whatsapp ||
      raw.whatsapp ||
      DEFAULT_CONFIG_PAGO.whatsapp_centro_operaciones
  );

  return {
    titular,
    alias,
    cbu,
    banco: raw.banco ? String(raw.banco) : DEFAULT_CONFIG_PAGO.banco,
    cuit: raw.cuit ? String(raw.cuit) : undefined,
    whatsapp_centro_operaciones: whatsapp,
    nombre_centro_operaciones: raw.nombre_centro_operaciones
      ? String(raw.nombre_centro_operaciones)
      : DEFAULT_CONFIG_PAGO.nombre_centro_operaciones,
    instrucciones: raw.instrucciones
      ? String(raw.instrucciones)
      : DEFAULT_CONFIG_PAGO.instrucciones,
    es_respaldo_local: false,
  };
}

export const api = {
  listarLocales: () => request<Local[]>("/catalogo/locales"),

  estadoHorarioLocal: (localId: string) =>
    request<EstadoHorario>(`/catalogo/locales/${encodeURIComponent(localId)}/horario`),

  listarProductos: (localId?: string) =>
    request<Producto[]>(
      localId
        ? `/catalogo/productos?local_id=${encodeURIComponent(localId)}`
        : "/catalogo/productos"
    ),

  obtenerConfigPago: async (): Promise<ConfigPago> => {
    try {
      const raw = await request<Record<string, unknown>>("/pedidos/config-pago");
      return normalizeConfigPago(raw);
    } catch {
      return DEFAULT_CONFIG_PAGO;
    }
  },

  cotizarEnvio: async (
    input: GeoCheckRequestInput | number,
    lngArg?: number,
    direccionArg?: string
  ): Promise<GeoCheckResponse> => {
    const payload: GeoCheckRequestInput =
      typeof input === "number"
        ? { lat: input, lng: lngArg, direccion: direccionArg || "" }
        : input;

    const hasExplicitCoords =
      typeof payload.lat === "number" && typeof payload.lng === "number";

    try {
      const response = await request<GeoCheckResponse>("/pedidos/cotizar-envio", {
        method: "POST",
        body: JSON.stringify(
          hasExplicitCoords
            ? {
                lat: payload.lat,
                lng: payload.lng,
                direccion: payload.direccion,
              }
            : { direccion: payload.direccion }
        ),
      });
      return {
        ...response,
        lat: response.lat ?? payload.lat,
        lng: response.lng ?? payload.lng,
        tarifa_estandar: response.tarifa_estandar ?? 1500,
        recargo_fuera_perimetro: response.recargo_fuera_perimetro ?? 1000,
      };
    } catch (err) {
      // Si el backend actual exige lat/lng (422) cuando solo se envió dirección de texto,
      // geocodificamos en Saladillo y volvemos a cotizar contra /pedidos/cotizar-envio.
      if (!hasExplicitCoords && err instanceof ApiError && err.status === 422) {
        const geo = await geocodeSaladilloAddress(payload.direccion);
        const retry = await request<GeoCheckResponse>("/pedidos/cotizar-envio", {
          method: "POST",
          body: JSON.stringify({
            lat: geo.lat,
            lng: geo.lng,
            direccion: payload.direccion,
          }),
        });
        return {
          ...retry,
          lat: geo.lat,
          lng: geo.lng,
          direccion_normalizada: geo.displayName || payload.direccion,
          fuente_geocodificacion: geo.source,
          tarifa_estandar: retry.tarifa_estandar ?? 1500,
          recargo_fuera_perimetro: retry.recargo_fuera_perimetro ?? 1000,
        };
      }
      throw err;
    }
  },

  crearPedido: (payload: {
    local_id: string;
    local_codigo: string;
    cliente_nombre: string;
    cliente_whatsapp: string;
    direccion_entrega: string;
    referencias: string;
    lat: number;
    lng: number;
    metodo_pago: MetodoPago;
    paga_con?: number | null;
    observaciones: string;
    items: Array<{
      producto_id: string;
      nombre_snapshot: string;
      cantidad_pedida: number;
      precio_unitario: number;
      requiere_cocina: boolean;
      local_id?: string;
      unidad_negocio_codigo?: string;
    }>;
  }) =>
    request<Pedido>("/pedidos", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listarPedidos: (localId?: string) =>
    authRequest<Pedido[]>(
      localId && localId !== "ALL"
        ? `/pedidos?local_id=${encodeURIComponent(localId)}`
        : "/pedidos"
    ),

  actualizarEstadoPedido: (
    pedidoId: string,
    payload: {
      estado: EstadoPedido;
      demora_estimada_min?: number;
      operador?: string;
    }
  ) =>
    authRequest<Pedido>(`/pedidos/${encodeURIComponent(pedidoId)}/estado`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  actualizarComprobante: (
    pedidoId: string,
    payload: {
      comprobante_verificado: boolean;
      comprobante_nota?: string;
      operador?: string;
    }
  ) =>
    authRequest<Pedido>(`/pedidos/${encodeURIComponent(pedidoId)}/comprobante`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  ajustarPedidoStock: (
    pedidoId: string,
    operador: string,
    ajustes: Array<{ item_id: string; cantidad_final: number; motivo_ajuste: string }>
  ) =>
    authRequest<Pedido>(`/pedidos/${encodeURIComponent(pedidoId)}/ajuste-stock`, {
      method: "PATCH",
      body: JSON.stringify({ operador, ajustes }),
    }),

  crearComandaMoto: (payload: {
    local_origen_id: string;
    repartidor_nombre: string;
    moto_patente: string;
    pedido_ids: string[];
  }) =>
    authRequest<ComandaRuta>("/rutas", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  resumenCaja: (localId: string, fechaOperativa: string) =>
    authRequest<CierreCaja>(
      `/caja/resumen?local_id=${encodeURIComponent(localId)}&fecha_operativa=${encodeURIComponent(
        fechaOperativa
      )}`
    ),

  cerrarCaja: (payload: {
    local_id: string;
    fecha_operativa: string;
    operador_cierre: string;
    total_efectivo_real: number;
    observaciones: string;
  }) =>
    authRequest<CierreCaja>("/caja/cerrar", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  descargarCajaCsv: async (
    localId: string,
    fechaOperativa: string
  ): Promise<Blob> => {
    const headers = await authHeaders();
    const url = `${API_BASE}/caja/exportar-csv?local_id=${encodeURIComponent(
      localId
    )}&fecha_operativa=${encodeURIComponent(fechaOperativa)}`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    return res.blob();
  },

  // --- Administración: Configuración, Horarios y Catálogo ---
  obtenerConfiguracionSistema: () =>
    authRequest<ConfiguracionSistema>("/admin/configuracion"),

  guardarConfiguracionSistema: (payload: ConfiguracionSistemaUpdatePayload) =>
    authRequest<ConfiguracionSistema>("/admin/configuracion", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  listarHorariosAdmin: () =>
    authRequest<HorarioUnidadAdmin[]>("/admin/horarios"),

  guardarHorarioAdmin: (
    localId: string,
    payload: HorarioUnidadAdminUpdatePayload
  ) =>
    authRequest<HorarioUnidadAdmin>(
      `/admin/horarios/${encodeURIComponent(localId)}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      }
    ),

  listarCategoriasAdmin: () =>
    authRequest<CategoriaAdmin[]>("/admin/categorias"),

  listarProductosAdmin: (localId?: string) =>
    authRequest<Producto[]>(
      localId
        ? `/admin/productos?local_id=${encodeURIComponent(localId)}`
        : "/admin/productos"
    ),

  subirImagenProductoAdmin: async (file: File): Promise<{ imagen_url: string }> => {
    const formData = new FormData();
    formData.append("file", file);
    const headers = await authHeaders();
    const res = await fetch(`${API_BASE}/admin/productos/upload-imagen`, {
      method: "POST",
      headers,
      body: formData,
    });
    if (!res.ok) {
      throw await parseErrorResponse(res);
    }
    return res.json() as Promise<{ imagen_url: string }>;
  },

  crearProductoAdmin: (payload: ProductoAdminCreatePayload) =>
    authRequest<Producto>("/admin/productos", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  actualizarProductoAdmin: (id: string, payload: ProductoAdminUpdatePayload) =>
    authRequest<Producto>(`/admin/productos/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  eliminarProductoAdmin: (id: string) =>
    authRequest<{ ok?: boolean; id?: string; detail?: string } | void>(
      `/admin/productos/${encodeURIComponent(id)}`,
      {
        method: "DELETE",
      }
    ),

  // --- Identidad y Gestión de Operadores Autorizados (solo rol 'admin') ---
  obtenerPerfilOperador: () => authRequest<OperatorProfile>("/admin/me"),

  listarOperadoresAdmin: (params?: { activo?: boolean; search?: string }) => {
    const query = new URLSearchParams();
    if (typeof params?.activo === "boolean") {
      query.set("activo", String(params.activo));
    }
    if (params?.search?.trim()) {
      query.set("search", params.search.trim());
    }
    const qs = query.toString();
    return authRequest<OperadorAutorizado[]>(
      qs ? `/admin/operadores?${qs}` : "/admin/operadores"
    );
  },

  crearOperadorAdmin: (payload: OperadorAutorizadoCreatePayload) =>
    authRequest<OperadorAutorizado>("/admin/operadores", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  actualizarOperadorAdmin: (
    id: string,
    payload: OperadorAutorizadoUpdatePayload
  ) =>
    authRequest<OperadorAutorizado>(
      `/admin/operadores/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      }
    ),

  eliminarOperadorAdmin: (id: string) =>
    authRequest<{ deleted: boolean; id: string }>(
      `/admin/operadores/${encodeURIComponent(id)}`,
      {
        method: "DELETE",
      }
    ),
};

export function formatARS(amount: number): string {
  return `$${Math.round(amount).toLocaleString("es-AR")}`;
}
