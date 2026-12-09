export type TipoLocal = "restobar" | "panaderia" | "rotiseria" | "sucursal";

export type UnidadNegocioCodigo =
  | "SHOP_SHELL"
  | "PANADERIA_PASTELERIA"
  | "RESTOBAR";

export type EstadoPedido =
  | "pendiente"
  | "confirmado"
  | "en_preparacion"
  | "ajuste_stock"
  | "en_ruta"
  | "entregado"
  | "cancelado";

export type MetodoPago = "efectivo" | "transferencia" | "mercadopago" | "debito";
export type EstadoItem = "activo" | "ajustado" | "sin_stock";

export interface Local {
  id: string;
  codigo: string;
  nombre: string;
  tipo: TipoLocal;
  direccion: string;
  lat: number;
  lng: number;
  telefono_whatsapp: string;
  activo: boolean;
  hora_apertura?: string;
  hora_cierre?: string;
  hora_corte_cocina?: string | null;
}

export interface EstadoHorario {
  local_id: string;
  local_nombre: string;
  local_abierto: boolean;
  cocina_habilitada: boolean;
  hora_actual_arg: string;
  mensaje: string;
  unidad_codigo?: string;
  hora_corte_cocina?: string | null;
}

export interface Producto {
  id: string;
  sku: string;
  nombre: string;
  descripcion: string;
  categoria_id: string;
  categoria_nombre: string;
  precio_base: number;
  requiere_cocina: boolean;
  activo: boolean;
  disponible_ahora: boolean;
  imagen_url?: string;
  local_id?: string;
  local_codigo?: UnidadNegocioCodigo | string;
  local_nombre?: string;
  unidad_negocio_codigo?: UnidadNegocioCodigo | string;
  unidad_negocio_nombre?: string;
}

export interface ConfiguracionSistema {
  id?: string;
  codigo?: string;
  bank_alias: string;
  bank_cbu: string;
  bank_titular: string;
  whatsapp_operaciones: string;
  tarifa_envio_dentro: number;
  tarifa_envio_fuera: number;
  updated_by: string;
  updated_at?: string;
}

export interface ConfiguracionSistemaUpdatePayload {
  bank_alias: string;
  bank_cbu: string;
  bank_titular: string;
  whatsapp_operaciones: string;
  tarifa_envio_dentro: number;
  tarifa_envio_fuera: number;
  updated_by?: string;
}

export interface HorarioUnidadAdmin {
  local_id: string;
  local_codigo: UnidadNegocioCodigo | string;
  local_nombre: string;
  local_tipo: TipoLocal | string;
  hora_apertura: string;
  hora_cierre: string;
  hora_corte_cocina: string | null;
  activo: boolean;
}

export interface HorarioUnidadAdminUpdatePayload {
  hora_apertura: string;
  hora_cierre: string;
  hora_corte_cocina: string | null;
  activo: boolean;
}

export interface CategoriaAdmin {
  id: string;
  nombre: string;
  orden: number;
  requiere_cocina: boolean;
  activo: boolean;
}

export interface ProductoAdminCreatePayload {
  sku: string;
  nombre: string;
  descripcion: string;
  categoria_id: string;
  local_id: string;
  precio_base: number;
  requiere_cocina: boolean;
  activo?: boolean;
  imagen_url?: string;
}

export interface ProductoAdminUpdatePayload {
  sku?: string;
  nombre?: string;
  descripcion?: string;
  categoria_id?: string;
  local_id?: string;
  precio_base?: number;
  requiere_cocina?: boolean;
  activo?: boolean;
  imagen_url?: string;
}

export interface UnidadNegocioCatalogo {
  codigo: UnidadNegocioCodigo;
  local_id: string;
  nombre: string;
  ubicacion: string;
  horarioTexto: string;
  corteCocinaTexto?: string;
  aperturaHHMM: string;
  cierreHHMM: string;
  corteCocinaHHMM?: string;
  estadoHorario: EstadoHorario;
  productos: Producto[];
  telefonoWhatsapp: string;
}

export interface CartItem {
  producto: Producto;
  unidadCodigo: UnidadNegocioCodigo;
  unidadNombre: string;
  localId: string;
  cantidad: number;
}

export interface GeoCheckRequestInput {
  direccion: string;
  lat?: number;
  lng?: number;
}

export interface GeoCheckResponse {
  es_dentro_perimetro: boolean;
  zona_codigo: string;
  zona_nombre: string;
  costo_envio: number;
  tiempo_estimado_min: number;
  detalle_perimetro: string;
  lat?: number;
  lng?: number;
  direccion_normalizada?: string;
  tarifa_estandar?: number;
  recargo_fuera_perimetro?: number;
  fuente_geocodificacion?: string;
  perimetro_poligono?: Array<[number, number]>;
}

export interface ConfigPago {
  titular: string;
  alias: string;
  cbu: string;
  banco?: string;
  cuit?: string;
  whatsapp_centro_operaciones: string;
  nombre_centro_operaciones?: string;
  instrucciones?: string;
  es_respaldo_local?: boolean;
}

export interface PedidoItem {
  id: string;
  producto_id: string;
  nombre_snapshot: string;
  cantidad_pedida: number;
  cantidad_final: number;
  precio_unitario: number;
  subtotal_item: number;
  estado_item: EstadoItem;
  motivo_ajuste: string;
  local_id?: string;
  local_codigo?: string;
  local_nombre?: string;
  unidad_negocio_codigo?: UnidadNegocioCodigo | string;
}

export interface Pedido {
  id: string;
  numero_pedido: number;
  local_id: string;
  local_codigo?: string;
  unidades_negocio?: string[];
  cliente_nombre: string;
  cliente_whatsapp: string;
  estado: EstadoPedido;
  direccion_entrega: string;
  referencias: string;
  lat: number;
  lng: number;
  es_dentro_perimetro: boolean;
  zona_nombre: string;
  subtotal: number;
  costo_envio: number;
  descuento: number;
  total: number;
  metodo_pago: MetodoPago;
  paga_con?: number | null;
  vuelto: number;
  resumen_whatsapp: string;
  observaciones: string;
  demora_estimada_min?: number;
  comprobante_verificado?: boolean;
  comprobante_nota?: string;
  creado_en?: string;
  items: PedidoItem[];
}

export interface ParadaComanda {
  pedido_id: string;
  numero_pedido: number;
  orden_entrega: number;
  cliente_nombre: string;
  cliente_whatsapp: string;
  direccion_entrega: string;
  referencias: string;
  zona_nombre?: string;
  es_dentro_perimetro?: boolean;
  metodo_pago: string;
  total: number;
  a_cobrar_efectivo: number;
  comprobante_verificado?: boolean;
  estado_entrega: "pendiente" | "entregado" | "no_encontrado";
}

export interface PasoRetiroItem {
  pedido_id?: string;
  numero_pedido?: number;
  producto_id?: string;
  nombre_snapshot: string;
  cantidad_final: number;
  cliente_nombre?: string;
}

export interface PasoRetiroComanda {
  orden: number;
  tipo?: "retiro" | "entrega";
  unidad_codigo?: UnidadNegocioCodigo | string;
  unidad_nombre: string;
  direccion?: string;
  detalle?: string;
  items?: PasoRetiroItem[];
  pedidos_numeros?: number[];
}

export interface ComandaRuta {
  id: string;
  codigo_ruta: string;
  local_origen_id: string;
  repartidor_nombre: string;
  moto_patente: string;
  estado: "armando" | "en_camino" | "finalizada";
  total_a_rendir_efectivo: number;
  paradas: ParadaComanda[];
  pasos_retiro?: PasoRetiroComanda[];
  resumen_whatsapp_moto: string;
}

export interface CierreCaja {
  local_id: string;
  fecha_operativa: string;
  estado: "abierta" | "cerrada";
  cantidad_pedidos: number;
  cantidad_entregados?: number;
  total_ventas_brutas: number;
  total_facturacion_productos?: number;
  total_envios: number;
  total_efectivo_esperado: number;
  total_efectivo_real: number;
  total_transferencias: number;
  total_digital: number;
  transferencias_verificadas?: number;
  transferencias_pendientes?: number;
  cantidad_transferencias_verificadas?: number;
  cantidad_transferencias_pendientes?: number;
  diferencia: number;
  observaciones: string;
}

export type RolOperador = "admin" | "operador" | "supervisor";

export interface OperatorProfile {
  user_id: string;
  email: string;
  role: RolOperador | string;
}

export interface OperadorAutorizado {
  id: string;
  user_id: string | null;
  email: string;
  nombre: string;
  rol: RolOperador;
  activo: boolean;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface OperadorAutorizadoCreatePayload {
  email: string;
  nombre?: string;
  rol: RolOperador;
  activo?: boolean;
  user_id?: string | null;
}

export interface OperadorAutorizadoUpdatePayload {
  nombre?: string;
  rol?: RolOperador;
  activo?: boolean;
  user_id?: string | null;
}
