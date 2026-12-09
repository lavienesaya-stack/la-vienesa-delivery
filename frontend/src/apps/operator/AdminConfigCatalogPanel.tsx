import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Flame,
  Image as ImageIcon,
  PackagePlus,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api, DEFAULT_CONFIG_PAGO, formatARS } from "../../lib/api";
import {
  formatBytesCompact,
  prepareProductImageForUpload,
} from "../../lib/imageCompression";
import type {
  CategoriaAdmin,
  ConfiguracionSistema,
  HorarioUnidadAdmin,
  Local,
  Producto,
  UnidadNegocioCodigo,
} from "../../types/domain";
import { UNIDAD_ORDEN, UNIDADES_OPERATIVAS } from "./orderUtils";

interface Props {
  locales?: Local[];
  onCatalogUpdated?: () => void;
}

const DEFAULT_UNIT_LOCAL_IDS: Record<UnidadNegocioCodigo, string> = {
  SHOP_SHELL: "33333333-3333-3333-3333-333333333333",
  PANADERIA_PASTELERIA: "22222222-2222-2222-2222-222222222222",
  RESTOBAR: "11111111-1111-1111-1111-111111111111",
};

const DEFAULT_HORARIOS_FALLBACK: HorarioUnidadAdmin[] = [
  {
    local_id: DEFAULT_UNIT_LOCAL_IDS.SHOP_SHELL,
    local_codigo: "SHOP_SHELL",
    local_nombre: "Shop Shell",
    local_tipo: "sucursal",
    hora_apertura: "07:00",
    hora_cierre: "23:59",
    hora_corte_cocina: null,
    activo: true,
  },
  {
    local_id: DEFAULT_UNIT_LOCAL_IDS.PANADERIA_PASTELERIA,
    local_codigo: "PANADERIA_PASTELERIA",
    local_nombre: "Panadería y Pastelería",
    local_tipo: "panaderia",
    hora_apertura: "07:00",
    hora_cierre: "22:00",
    hora_corte_cocina: null,
    activo: true,
  },
  {
    local_id: DEFAULT_UNIT_LOCAL_IDS.RESTOBAR,
    local_codigo: "RESTOBAR",
    local_nombre: "Restobar",
    local_tipo: "restobar",
    hora_apertura: "07:00",
    hora_cierre: "23:59",
    hora_corte_cocina: "23:00",
    activo: true,
  },
];

interface ProductDraft {
  nombre: string;
  descripcion: string;
  categoria_id: string;
  precio_base: string;
  requiere_cocina: boolean;
  imagen_url: string;
}

interface NewProductForm {
  sku: string;
  nombre: string;
  descripcion: string;
  categoria_id: string;
  precio_base: string;
  requiere_cocina: boolean;
  imagen_url: string;
}

function toTimeInput(value: string | null | undefined): string {
  if (!value) return "";
  return value.trim().slice(0, 5);
}

function normalizeUnitCode(raw?: string | null): UnidadNegocioCodigo | null {
  if (!raw) return null;
  const upper = raw.toUpperCase();
  if (upper.includes("SHOP_SHELL") || upper.includes("SHELL")) return "SHOP_SHELL";
  if (upper.includes("PANADERIA") || upper.includes("PANADERÍA") || upper.includes("PASTELERIA")) {
    return "PANADERIA_PASTELERIA";
  }
  if (upper.includes("RESTOBAR")) return "RESTOBAR";
  return null;
}

function resolveProductUnit(
  prod: Producto,
  localIdToUnit: Map<string, UnidadNegocioCodigo>
): UnidadNegocioCodigo {
  if (prod.local_id && localIdToUnit.has(prod.local_id)) {
    return localIdToUnit.get(prod.local_id)!;
  }
  const byCode =
    normalizeUnitCode(prod.local_codigo) ||
    normalizeUnitCode(prod.unidad_negocio_codigo) ||
    normalizeUnitCode(prod.local_nombre) ||
    normalizeUnitCode(prod.unidad_negocio_nombre);
  if (byCode) return byCode;

  if (prod.local_id === DEFAULT_UNIT_LOCAL_IDS.SHOP_SHELL) return "SHOP_SHELL";
  if (prod.local_id === DEFAULT_UNIT_LOCAL_IDS.PANADERIA_PASTELERIA) {
    return "PANADERIA_PASTELERIA";
  }
  return "RESTOBAR";
}

function sortHorariosByUnitOrder(items: HorarioUnidadAdmin[]): HorarioUnidadAdmin[] {
  return [...items].sort((a, b) => {
    const codeA = normalizeUnitCode(a.local_codigo) || normalizeUnitCode(a.local_nombre);
    const codeB = normalizeUnitCode(b.local_codigo) || normalizeUnitCode(b.local_nombre);
    const idxA = codeA ? UNIDAD_ORDEN.indexOf(codeA) : 99;
    const idxB = codeB ? UNIDAD_ORDEN.indexOf(codeB) : 99;
    return idxA - idxB;
  });
}

function ProductThumbnail({
  src,
  alt,
  sizeClass = "h-12 w-12",
}: {
  src?: string;
  alt: string;
  sizeClass?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const cleanSrc = src?.trim() || "";
  const showImage = Boolean(cleanSrc) && failedSrc !== cleanSrc;

  return (
    <div
      className={`flex ${sizeClass} shrink-0 items-center justify-center overflow-hidden rounded-lg border border-stone-200 bg-stone-100 text-stone-500`}
    >
      {showImage ? (
        <img
          src={cleanSrc}
          alt={alt}
          loading="lazy"
          onError={() => setFailedSrc(cleanSrc)}
          className="h-full w-full object-cover"
        />
      ) : (
        <ImageIcon className="h-5 w-5" />
      )}
    </div>
  );
}

export function AdminConfigCatalogPanel({ locales = [], onCatalogUpdated }: Props) {
  const [loadingAll, setLoadingAll] = useState(true);
  const [loadWarnings, setLoadWarnings] = useState<string[]>([]);

  // --- Bloque A: Configuración del Sistema ---
  const [configForm, setConfigForm] = useState<ConfiguracionSistema>({
    bank_alias: DEFAULT_CONFIG_PAGO.alias,
    bank_cbu: DEFAULT_CONFIG_PAGO.cbu,
    bank_titular: DEFAULT_CONFIG_PAGO.titular,
    whatsapp_operaciones: DEFAULT_CONFIG_PAGO.whatsapp_centro_operaciones,
    tarifa_envio_dentro: 1500,
    tarifa_envio_fuera: 2500,
    updated_by: "sistema",
  });
  const [configDirty, setConfigDirty] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configSavedOk, setConfigSavedOk] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  // --- Bloque B: Horarios de Atención y Corte de Cocina ---
  const [horarios, setHorarios] = useState<HorarioUnidadAdmin[]>(DEFAULT_HORARIOS_FALLBACK);
  const [dirtyHorarioIds, setDirtyHorarioIds] = useState<Record<string, boolean>>({});
  const [savingHorarioId, setSavingHorarioId] = useState<string | null>(null);
  const [savedHorarioId, setSavedHorarioId] = useState<string | null>(null);
  const [horarioErrors, setHorarioErrors] = useState<Record<string, string>>({});

  // --- Bloque C: Catálogo de Productos ---
  const [categorias, setCategorias] = useState<CategoriaAdmin[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [selectedUnit, setSelectedUnit] = useState<UnidadNegocioCodigo>("SHOP_SHELL");
  const [searchCatalog, setSearchCatalog] = useState("");
  const [onlyActive, setOnlyActive] = useState(false);

  const [newProduct, setNewProduct] = useState<NewProductForm>({
    sku: "",
    nombre: "",
    descripcion: "",
    categoria_id: "",
    precio_base: "",
    requiere_cocina: false,
    imagen_url: "",
  });
  const [uploadingNewImage, setUploadingNewImage] = useState(false);
  const [creatingProduct, setCreatingProduct] = useState(false);
  const [createSuccessMsg, setCreateSuccessMsg] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<Record<string, ProductDraft>>({});
  const [uploadingRowIds, setUploadingRowIds] = useState<Record<string, boolean>>({});
  const [busyProductId, setBusyProductId] = useState<string | null>(null);
  const [savedProductId, setSavedProductId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoadingAll(true);
    const warnings: string[] = [];

    const [cfgRes, horRes, catRes, prodRes] = await Promise.allSettled([
      api.obtenerConfiguracionSistema(),
      api.listarHorariosAdmin(),
      api.listarCategoriasAdmin(),
      api.listarProductosAdmin(),
    ]);

    if (cfgRes.status === "fulfilled") {
      setConfigForm({
        ...cfgRes.value,
        tarifa_envio_dentro: Number(cfgRes.value.tarifa_envio_dentro ?? 1500),
        tarifa_envio_fuera: Number(cfgRes.value.tarifa_envio_fuera ?? 2500),
      });
      setConfigDirty(false);
      setConfigError(null);
    } else {
      warnings.push(`Configuración: ${cfgRes.reason?.message || "no disponible"}`);
    }

    if (horRes.status === "fulfilled" && horRes.value.length > 0) {
      setHorarios(
        sortHorariosByUnitOrder(
          horRes.value.map((h) => ({
            ...h,
            hora_apertura: toTimeInput(h.hora_apertura) || "07:00",
            hora_cierre: toTimeInput(h.hora_cierre) || "23:59",
            hora_corte_cocina: h.hora_corte_cocina ? toTimeInput(h.hora_corte_cocina) : null,
          }))
        )
      );
      setDirtyHorarioIds({});
    } else {
      if (horRes.status === "rejected") {
        warnings.push(`Horarios: ${horRes.reason?.message || "no disponibles"}`);
      }
      if (locales.length > 0) {
        const fromLocales: HorarioUnidadAdmin[] = locales.map((l) => ({
          local_id: l.id,
          local_codigo: l.codigo,
          local_nombre: l.nombre,
          local_tipo: l.tipo,
          hora_apertura: toTimeInput(l.hora_apertura) || "07:00",
          hora_cierre: toTimeInput(l.hora_cierre) || "23:59",
          hora_corte_cocina: l.hora_corte_cocina ? toTimeInput(l.hora_corte_cocina) : null,
          activo: l.activo ?? true,
        }));
        setHorarios(sortHorariosByUnitOrder(fromLocales));
      }
    }

    if (catRes.status === "fulfilled") {
      const sortedCats = [...catRes.value].sort((a, b) => a.orden - b.orden);
      setCategorias(sortedCats);
      setNewProduct((prev) => {
        if (prev.categoria_id || sortedCats.length === 0) return prev;
        return {
          ...prev,
          categoria_id: sortedCats[0].id,
          requiere_cocina: sortedCats[0].requiere_cocina,
        };
      });
    } else {
      warnings.push(`Categorías: ${catRes.reason?.message || "no disponibles"}`);
    }

    if (prodRes.status === "fulfilled") {
      setProductos(prodRes.value);
      setDrafts({});
    } else {
      warnings.push(`Productos admin: ${prodRes.reason?.message || "no disponibles"}`);
    }

    setLoadWarnings(warnings);
    setLoadingAll(false);
  }, [locales]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Mapa local_id -> UnidadNegocioCodigo para resolver pestañas y alta de productos
  const unitLocalIdMap = useMemo(() => {
    const idToUnit = new Map<string, UnidadNegocioCodigo>();
    const unitToId = new Map<UnidadNegocioCodigo, string>();

    for (const unit of UNIDAD_ORDEN) {
      unitToId.set(unit, DEFAULT_UNIT_LOCAL_IDS[unit]);
      idToUnit.set(DEFAULT_UNIT_LOCAL_IDS[unit], unit);
    }

    for (const l of locales) {
      const code = normalizeUnitCode(l.codigo) || normalizeUnitCode(l.nombre);
      if (code) {
        idToUnit.set(l.id, code);
        unitToId.set(code, l.id);
      }
    }

    for (const h of horarios) {
      const code = normalizeUnitCode(h.local_codigo) || normalizeUnitCode(h.local_nombre);
      if (code) {
        idToUnit.set(h.local_id, code);
        unitToId.set(code, h.local_id);
      }
    }

    return { idToUnit, unitToId };
  }, [horarios, locales]);

  // Al cambiar de comercio en Bloque C, sugerir una categoría acorde si no escribió nada aún
  useEffect(() => {
    if (categorias.length === 0) return;
    setNewProduct((prev) => {
      if (prev.nombre.trim() || prev.sku.trim()) return prev;
      const preferKitchen = selectedUnit === "RESTOBAR";
      const suggested =
        categorias.find((c) => c.activo && c.requiere_cocina === preferKitchen) ||
        categorias[0];
      if (!suggested) return prev;
      return {
        ...prev,
        categoria_id: suggested.id,
        requiere_cocina: suggested.requiere_cocina,
      };
    });
  }, [selectedUnit, categorias]);

  // --- Handlers Bloque A ---
  const updateConfigField = <K extends keyof ConfiguracionSistema>(
    field: K,
    value: ConfiguracionSistema[K]
  ) => {
    setConfigForm((prev) => ({ ...prev, [field]: value }));
    setConfigDirty(true);
    setConfigSavedOk(false);
    setConfigError(null);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setConfigError(null);
    setConfigSavedOk(false);

    if (!configForm.bank_alias.trim() || !configForm.bank_cbu.trim() || !configForm.bank_titular.trim()) {
      setConfigError("Alias bancario, CBU y Titular son obligatorios.");
      return;
    }
    if (!configForm.whatsapp_operaciones.trim()) {
      setConfigError("El WhatsApp del Centro de Operaciones es obligatorio.");
      return;
    }
    const dentro = Number(configForm.tarifa_envio_dentro);
    const fuera = Number(configForm.tarifa_envio_fuera);
    if (!Number.isFinite(dentro) || dentro < 0 || !Number.isFinite(fuera) || fuera < 0) {
      setConfigError("Las tarifas de envío deben ser montos válidos mayores o iguales a 0.");
      return;
    }

    setSavingConfig(true);
    try {
      const updated = await api.guardarConfiguracionSistema({
        bank_alias: configForm.bank_alias.trim(),
        bank_cbu: configForm.bank_cbu.trim(),
        bank_titular: configForm.bank_titular.trim(),
        whatsapp_operaciones: configForm.whatsapp_operaciones.trim(),
        tarifa_envio_dentro: dentro,
        tarifa_envio_fuera: fuera,
        updated_by: "operador_pc",
      });
      setConfigForm(updated);
      setConfigDirty(false);
      setConfigSavedOk(true);
      window.setTimeout(() => setConfigSavedOk(false), 3500);
    } catch (err) {
      setConfigError(
        err instanceof Error ? err.message : "No se pudo guardar la configuración."
      );
    } finally {
      setSavingConfig(false);
    }
  };

  // --- Handlers Bloque B ---
  const updateHorarioField = <K extends keyof HorarioUnidadAdmin>(
    localId: string,
    field: K,
    value: HorarioUnidadAdmin[K]
  ) => {
    setHorarios((prev) =>
      prev.map((h) => (h.local_id === localId ? { ...h, [field]: value } : h))
    );
    setDirtyHorarioIds((prev) => ({ ...prev, [localId]: true }));
    setHorarioErrors((prev) => {
      const next = { ...prev };
      delete next[localId];
      return next;
    });
    if (savedHorarioId === localId) setSavedHorarioId(null);
  };

  const handleSaveHorario = async (horario: HorarioUnidadAdmin) => {
    setHorarioErrors((prev) => {
      const next = { ...prev };
      delete next[horario.local_id];
      return next;
    });

    if (!horario.hora_apertura || !horario.hora_cierre) {
      setHorarioErrors((prev) => ({
        ...prev,
        [horario.local_id]: "Definí hora de apertura y cierre.",
      }));
      return;
    }

    setSavingHorarioId(horario.local_id);
    try {
      const saved = await api.guardarHorarioAdmin(horario.local_id, {
        hora_apertura: toTimeInput(horario.hora_apertura),
        hora_cierre: toTimeInput(horario.hora_cierre),
        hora_corte_cocina: horario.hora_corte_cocina?.trim()
          ? toTimeInput(horario.hora_corte_cocina)
          : null,
        activo: horario.activo,
      });
      setHorarios((prev) =>
        sortHorariosByUnitOrder(
          prev.map((h) =>
            h.local_id === horario.local_id
              ? {
                  ...saved,
                  hora_apertura: toTimeInput(saved.hora_apertura),
                  hora_cierre: toTimeInput(saved.hora_cierre),
                  hora_corte_cocina: saved.hora_corte_cocina
                    ? toTimeInput(saved.hora_corte_cocina)
                    : null,
                }
              : h
          )
        )
      );
      setDirtyHorarioIds((prev) => ({ ...prev, [horario.local_id]: false }));
      setSavedHorarioId(horario.local_id);
      window.setTimeout(() => {
        setSavedHorarioId((curr) => (curr === horario.local_id ? null : curr));
      }, 3000);
      onCatalogUpdated?.();
    } catch (err) {
      setHorarioErrors((prev) => ({
        ...prev,
        [horario.local_id]:
          err instanceof Error ? err.message : "Error al guardar horario.",
      }));
    } finally {
      setSavingHorarioId(null);
    }
  };

  // --- Handlers Bloque C ---
  const productosPorUnidad = useMemo(() => {
    const buckets: Record<UnidadNegocioCodigo, Producto[]> = {
      SHOP_SHELL: [],
      PANADERIA_PASTELERIA: [],
      RESTOBAR: [],
    };
    for (const p of productos) {
      const code = resolveProductUnit(p, unitLocalIdMap.idToUnit);
      buckets[code].push(p);
    }
    return buckets;
  }, [productos, unitLocalIdMap]);

  const productosFiltrados = useMemo(() => {
    const base = productosPorUnidad[selectedUnit] || [];
    const q = searchCatalog.trim().toLowerCase();
    return base.filter((p) => {
      if (onlyActive && !p.activo) return false;
      if (!q) return true;
      return (
        p.nombre.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.categoria_nombre || "").toLowerCase().includes(q)
      );
    });
  }, [productosPorUnidad, selectedUnit, searchCatalog, onlyActive]);

  const handleUploadNewImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setCatalogError(null);
    setCreateSuccessMsg(null);
    setUploadingNewImage(true);
    try {
      const prepared = await prepareProductImageForUpload(file);
      const { imagen_url } = await api.subirImagenProductoAdmin(prepared.file);
      setNewProduct((prev) => ({ ...prev, imagen_url }));
      if (prepared.compressed) {
        setCreateSuccessMsg(
          `Foto optimizada (${formatBytesCompact(prepared.originalBytes)} → ${formatBytesCompact(prepared.finalBytes)}) y cargada.`
        );
        window.setTimeout(() => setCreateSuccessMsg(null), 4000);
      }
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : "No se pudo subir la imagen del producto."
      );
    } finally {
      setUploadingNewImage(false);
    }
  };

  const handleUploadRowImage = async (
    prod: Producto,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setCatalogError(null);
    setUploadingRowIds((prev) => ({ ...prev, [prod.id]: true }));
    try {
      const prepared = await prepareProductImageForUpload(file);
      const { imagen_url } = await api.subirImagenProductoAdmin(prepared.file);
      updateProductDraft(prod, { imagen_url });
      if (prepared.compressed) {
        setCreateSuccessMsg(
          `Foto de ${prod.sku} optimizada (${formatBytesCompact(prepared.originalBytes)} → ${formatBytesCompact(prepared.finalBytes)}). Recordá guardar la fila.`
        );
        window.setTimeout(() => setCreateSuccessMsg(null), 4500);
      }
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : `No se pudo subir la foto de ${prod.sku}.`
      );
    } finally {
      setUploadingRowIds((prev) => {
        const next = { ...prev };
        delete next[prod.id];
        return next;
      });
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setCatalogError(null);
    setCreateSuccessMsg(null);

    const sku = newProduct.sku.trim().toUpperCase();
    const nombre = newProduct.nombre.trim();
    const precio = Number(newProduct.precio_base);
    const localId =
      unitLocalIdMap.unitToId.get(selectedUnit) || DEFAULT_UNIT_LOCAL_IDS[selectedUnit];

    if (!sku || !nombre) {
      setCatalogError("SKU y Nombre del producto son obligatorios.");
      return;
    }
    if (!newProduct.categoria_id) {
      setCatalogError("Seleccioná una categoría.");
      return;
    }
    if (!Number.isFinite(precio) || precio < 0) {
      setCatalogError("Ingresá un precio válido (>= 0).");
      return;
    }

    setCreatingProduct(true);
    try {
      const created = await api.crearProductoAdmin({
        sku,
        nombre,
        descripcion: newProduct.descripcion.trim(),
        categoria_id: newProduct.categoria_id,
        local_id: localId,
        precio_base: precio,
        requiere_cocina: newProduct.requiere_cocina,
        activo: true,
        imagen_url: newProduct.imagen_url.trim(),
      });
      setProductos((prev) => [created, ...prev]);
      setNewProduct((prev) => ({
        ...prev,
        sku: "",
        nombre: "",
        descripcion: "",
        precio_base: "",
        imagen_url: "",
      }));
      setCreateSuccessMsg(`Producto "${created.nombre}" agregado.`);
      window.setTimeout(() => setCreateSuccessMsg(null), 3500);
      onCatalogUpdated?.();
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : "No se pudo crear el producto."
      );
    } finally {
      setCreatingProduct(false);
    }
  };

  const getProductDraft = (prod: Producto): ProductDraft =>
    drafts[prod.id] ?? {
      nombre: prod.nombre,
      descripcion: prod.descripcion || "",
      categoria_id: prod.categoria_id,
      precio_base: String(prod.precio_base),
      requiere_cocina: prod.requiere_cocina,
      imagen_url: prod.imagen_url || "",
    };

  const updateProductDraft = (
    prod: Producto,
    patch: Partial<ProductDraft>
  ) => {
    const base = getProductDraft(prod);
    setDrafts((prev) => ({
      ...prev,
      [prod.id]: { ...base, ...patch },
    }));
    setCatalogError(null);
  };

  const isRowDirty = (prod: Producto): boolean => {
    const d = drafts[prod.id];
    if (!d) return false;
    return (
      d.nombre.trim() !== prod.nombre.trim() ||
      d.descripcion.trim() !== (prod.descripcion || "").trim() ||
      d.categoria_id !== prod.categoria_id ||
      Number(d.precio_base) !== Number(prod.precio_base) ||
      d.requiere_cocina !== prod.requiere_cocina ||
      d.imagen_url.trim() !== (prod.imagen_url || "").trim()
    );
  };

  const handleSaveProductRow = async (prod: Producto) => {
    const d = getProductDraft(prod);
    const precio = Number(d.precio_base);
    if (!d.nombre.trim()) {
      setCatalogError(`El nombre del producto ${prod.sku} no puede estar vacío.`);
      return;
    }
    if (!Number.isFinite(precio) || precio < 0) {
      setCatalogError(`El precio de ${prod.sku} debe ser un número válido >= 0.`);
      return;
    }

    setBusyProductId(prod.id);
    setCatalogError(null);
    try {
      const updated = await api.actualizarProductoAdmin(prod.id, {
        nombre: d.nombre.trim(),
        descripcion: d.descripcion.trim(),
        categoria_id: d.categoria_id,
        precio_base: precio,
        requiere_cocina: d.requiere_cocina,
        imagen_url: d.imagen_url.trim(),
      });
      setProductos((prev) => prev.map((p) => (p.id === prod.id ? updated : p)));
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[prod.id];
        return next;
      });
      setSavedProductId(prod.id);
      window.setTimeout(() => {
        setSavedProductId((curr) => (curr === prod.id ? null : curr));
      }, 2500);
      onCatalogUpdated?.();
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : "No se pudo actualizar el producto."
      );
    } finally {
      setBusyProductId(null);
    }
  };

  const handleDiscardRow = (prodId: string) => {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[prodId];
      return next;
    });
  };

  const handleToggleProductActive = async (prod: Producto) => {
    setBusyProductId(prod.id);
    setCatalogError(null);
    try {
      const updated = await api.actualizarProductoAdmin(prod.id, {
        activo: !prod.activo,
      });
      setProductos((prev) => prev.map((p) => (p.id === prod.id ? updated : p)));
      onCatalogUpdated?.();
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : "No se pudo cambiar el estado del producto."
      );
    } finally {
      setBusyProductId(null);
    }
  };

  const handleDeleteProduct = async (prodId: string) => {
    setBusyProductId(prodId);
    setCatalogError(null);
    try {
      await api.eliminarProductoAdmin(prodId);
      setProductos((prev) => prev.filter((p) => p.id !== prodId));
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[prodId];
        return next;
      });
      setConfirmDeleteId(null);
      onCatalogUpdated?.();
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : "No se pudo eliminar el producto."
      );
    } finally {
      setBusyProductId(null);
    }
  };

  const selectedUnitMeta = UNIDADES_OPERATIVAS[selectedUnit];

  return (
    <div className="space-y-5">
      {/* Barra superior del módulo */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200/90 bg-white px-5 py-3.5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#141210] text-amber-400">
            <Settings2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-stone-950">
              Configuración Operativa y Catálogo de Comercios
            </h2>
            <p className="text-xs text-stone-600">
              Administración centralizada de datos bancarios, tarifas de envío, horarios y precios por unidad de negocio.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadAll}
          disabled={loadingAll}
          className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-stone-800 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loadingAll ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          Recargar datos
        </button>
      </div>

      {loadWarnings.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-950">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Algunos datos administrativos no respondieron ({loadWarnings.join(" • ")}).
            </span>
          </div>
          <button
            type="button"
            onClick={loadAll}
            className="rounded-lg bg-amber-200/80 px-2.5 py-1 text-[11px] font-bold text-amber-950 hover:bg-amber-300"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* BLOQUE A: Pagos, WhatsApp y Tarifas de Envío */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-100 text-amber-800">
              <CreditCard className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-stone-900">
                Bloque A • Pagos, WhatsApp y Tarifas de Envío
              </h3>
              <p className="text-xs text-stone-500">
                Impacta en tiempo real en transferencias del cliente, botón WhatsApp y cotizador de Saladillo.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {configDirty && (
              <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                Cambios sin guardar
              </span>
            )}
            {configSavedOk && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Configuración guardada
              </span>
            )}
          </div>
        </div>

        {configError && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
            <span>{configError}</span>
          </div>
        )}

        <form onSubmit={handleSaveConfig} className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
            <div>
              <label
                htmlFor="cfg-bank-alias"
                className="mb-1 block text-xs font-bold text-stone-800"
              >
                Alias Bancario
              </label>
              <input
                id="cfg-bank-alias"
                type="text"
                value={configForm.bank_alias}
                onChange={(e) => updateConfigField("bank_alias", e.target.value)}
                placeholder="LAVIENESA.SALADILLO"
                className="w-full rounded-xl border border-stone-300 bg-stone-50/70 px-3 py-2 font-mono text-sm font-semibold text-stone-950 transition-colors focus:border-amber-700 focus:bg-white"
              />
            </div>

            <div>
              <label
                htmlFor="cfg-bank-cbu"
                className="mb-1 block text-xs font-bold text-stone-800"
              >
                CBU / CVU
              </label>
              <input
                id="cfg-bank-cbu"
                type="text"
                value={configForm.bank_cbu}
                onChange={(e) => updateConfigField("bank_cbu", e.target.value)}
                placeholder="0110444220044400123456"
                className="w-full rounded-xl border border-stone-300 bg-stone-50/70 px-3 py-2 font-mono text-sm font-semibold text-stone-950 transition-colors focus:border-amber-700 focus:bg-white"
              />
            </div>

            <div>
              <label
                htmlFor="cfg-bank-titular"
                className="mb-1 block text-xs font-bold text-stone-800"
              >
                Titular de la Cuenta
              </label>
              <input
                id="cfg-bank-titular"
                type="text"
                value={configForm.bank_titular}
                onChange={(e) => updateConfigField("bank_titular", e.target.value)}
                placeholder="La Vienesa S.R.L."
                className="w-full rounded-xl border border-stone-300 bg-stone-50/70 px-3 py-2 text-sm font-semibold text-stone-950 transition-colors focus:border-amber-700 focus:bg-white"
              />
            </div>

            <div>
              <label
                htmlFor="cfg-whatsapp-ops"
                className="mb-1 block text-xs font-bold text-stone-800"
              >
                WhatsApp Centro de Operaciones
              </label>
              <input
                id="cfg-whatsapp-ops"
                type="text"
                value={configForm.whatsapp_operaciones}
                onChange={(e) =>
                  updateConfigField("whatsapp_operaciones", e.target.value)
                }
                placeholder="5492344400000"
                className="w-full rounded-xl border border-stone-300 bg-stone-50/70 px-3 py-2 font-mono text-sm font-semibold text-stone-950 transition-colors focus:border-amber-700 focus:bg-white"
              />
              <span className="mt-1 block text-[11px] font-medium text-stone-600">
                Solo dígitos con código país (ej: 5492344400000)
              </span>
            </div>

            <div>
              <label
                htmlFor="cfg-tarifa-dentro"
                className="mb-1 block text-xs font-bold text-stone-800"
              >
                Tarifa Dentro del Perímetro ($ ARS)
              </label>
              <input
                id="cfg-tarifa-dentro"
                type="number"
                min={0}
                step={50}
                value={configForm.tarifa_envio_dentro}
                onChange={(e) =>
                  updateConfigField("tarifa_envio_dentro", Number(e.target.value))
                }
                className="w-full rounded-xl border border-stone-300 bg-stone-50/70 px-3 py-2 font-mono text-sm font-bold text-stone-950 tabular-nums transition-colors focus:border-amber-700 focus:bg-white"
              />
              <span className="mt-1 block text-[11px] font-medium text-stone-600 tabular-nums">
                Vigente: {formatARS(Number(configForm.tarifa_envio_dentro) || 0)}
              </span>
            </div>

            <div>
              <label
                htmlFor="cfg-tarifa-fuera"
                className="mb-1 block text-xs font-bold text-stone-800"
              >
                Tarifa Fuera del Perímetro ($ ARS)
              </label>
              <input
                id="cfg-tarifa-fuera"
                type="number"
                min={0}
                step={50}
                value={configForm.tarifa_envio_fuera}
                onChange={(e) =>
                  updateConfigField("tarifa_envio_fuera", Number(e.target.value))
                }
                className="w-full rounded-xl border border-stone-300 bg-stone-50/70 px-3 py-2 font-mono text-sm font-bold text-stone-950 tabular-nums transition-colors focus:border-amber-700 focus:bg-white"
              />
              <span className="mt-1 block text-[11px] font-medium text-stone-600 tabular-nums">
                Vigente: {formatARS(Number(configForm.tarifa_envio_fuera) || 0)}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-3">
            <span className="text-xs text-stone-600">
              Última modificación por:{" "}
              <strong className="font-mono text-stone-900">
                {configForm.updated_by || "sistema"}
              </strong>
            </span>

            <button
              type="submit"
              disabled={savingConfig}
              className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl bg-[#141210] px-4 py-2 text-xs font-extrabold text-white shadow-sm transition-colors hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save className="h-4 w-4 text-amber-400" aria-hidden="true" />
              {savingConfig ? "Guardando..." : "Guardar Configuración"}
            </button>
          </div>
        </form>
      </section>

      {/* BLOQUE B: Horarios de Atención y Corte de Cocina por Comercio */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-stone-900 text-amber-400">
              <Clock className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-stone-900">
                Bloque B • Horarios de Atención y Corte de Cocina por Comercio
              </h3>
              <p className="text-xs text-stone-500">
                Controlá apertura, cierre, corte estricto de cocina (Restobar 23:00 hs) y estado activo de cada unidad.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          {horarios.map((h) => {
            const unitCode =
              normalizeUnitCode(h.local_codigo) ||
              normalizeUnitCode(h.local_nombre) ||
              "RESTOBAR";
            const meta = UNIDADES_OPERATIVAS[unitCode];
            const isDirty = Boolean(dirtyHorarioIds[h.local_id]);
            const isSaving = savingHorarioId === h.local_id;
            const isSaved = savedHorarioId === h.local_id;
            const rowErr = horarioErrors[h.local_id];

            return (
              <div
                key={h.local_id}
                className={`rounded-xl border border-l-4 p-3.5 transition ${meta.borderClass} ${
                  isDirty
                    ? "border-amber-300 bg-amber-50/40"
                    : "border-stone-200 bg-stone-50/50"
                }`}
              >
                <div className="grid grid-cols-1 items-center gap-3 lg:grid-cols-12">
                  {/* Nombre comercio */}
                  <div className="lg:col-span-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${meta.badgeClass}`}
                      >
                        <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                        {h.local_nombre}
                      </span>
                      <span className="font-mono text-[11px] font-semibold uppercase text-stone-600">
                        {h.local_tipo}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] font-medium text-stone-600">{meta.direccion}</p>
                  </div>

                  {/* Apertura */}
                  <div className="lg:col-span-2">
                    <label className="mb-1 block text-[11px] font-bold text-stone-600">
                      Apertura
                    </label>
                    <input
                      type="time"
                      value={toTimeInput(h.hora_apertura)}
                      onChange={(e) =>
                        updateHorarioField(h.local_id, "hora_apertura", e.target.value)
                      }
                      className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-xs font-bold text-stone-900 focus:border-amber-700"
                    />
                  </div>

                  {/* Cierre */}
                  <div className="lg:col-span-2">
                    <label className="mb-1 block text-[11px] font-bold text-stone-600">
                      Cierre
                    </label>
                    <input
                      type="time"
                      value={toTimeInput(h.hora_cierre)}
                      onChange={(e) =>
                        updateHorarioField(h.local_id, "hora_cierre", e.target.value)
                      }
                      className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-xs font-bold text-stone-900 focus:border-amber-700"
                    />
                  </div>

                  {/* Corte de cocina */}
                  <div className="lg:col-span-2">
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-[11px] font-bold text-stone-600">
                        Corte cocina
                      </label>
                      {h.hora_corte_cocina && (
                        <button
                          type="button"
                          onClick={() =>
                            updateHorarioField(h.local_id, "hora_corte_cocina", null)
                          }
                          className="text-[10px] font-bold text-stone-500 underline hover:text-stone-800"
                        >
                          Quitar
                        </button>
                      )}
                    </div>
                    <input
                      type="time"
                      value={toTimeInput(h.hora_corte_cocina)}
                      onChange={(e) =>
                        updateHorarioField(
                          h.local_id,
                          "hora_corte_cocina",
                          e.target.value || null
                        )
                      }
                      className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-xs font-bold text-stone-900 focus:border-amber-700"
                    />
                  </div>

                  {/* Toggle Activo + Guardar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 lg:col-span-3 lg:justify-end">
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-bold text-stone-800">
                      <input
                        type="checkbox"
                        checked={h.activo}
                        onChange={(e) =>
                          updateHorarioField(h.local_id, "activo", e.target.checked)
                        }
                        className="h-4 w-4 accent-emerald-600"
                      />
                      <span className={h.activo ? "text-emerald-700" : "text-red-700"}>
                        {h.activo ? "Activo" : "Pausado"}
                      </span>
                    </label>

                    <button
                      type="button"
                      onClick={() => handleSaveHorario(h)}
                      disabled={isSaving}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold transition disabled:opacity-60 ${
                        isDirty
                          ? "bg-amber-500 text-stone-950 shadow-sm hover:bg-amber-400"
                          : "bg-stone-900 text-white hover:bg-stone-800"
                      }`}
                    >
                      <Save className="h-3.5 w-3.5" />
                      {isSaving ? "Guardando..." : "Guardar"}
                    </button>
                  </div>
                </div>

                {(isSaved || rowErr) && (
                  <div className="mt-2 flex items-center gap-2 text-xs">
                    {isSaved && (
                      <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Horario de {h.local_nombre} actualizado correctamente.
                      </span>
                    )}
                    {rowErr && (
                      <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {rowErr}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* BLOQUE C: Catálogo de Productos y Precios por Comercio */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500 text-stone-950">
              <PackagePlus className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-stone-900">
                Bloque C • Catálogo de Productos y Precios por Comercio
              </h3>
              <p className="text-xs text-stone-500">
                Alta rápida y edición inline de precios, nombres, categorías, cocina y disponibilidad.
              </p>
            </div>
          </div>

          {/* Selector de los 3 comercios */}
          <div className="flex flex-wrap gap-1.5 rounded-xl bg-stone-100 p-1">
            {UNIDAD_ORDEN.map((code) => {
              const meta = UNIDADES_OPERATIVAS[code];
              const count = productosPorUnidad[code]?.length || 0;
              const active = selectedUnit === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    setSelectedUnit(code);
                    setConfirmDeleteId(null);
                  }}
                  className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-extrabold transition ${
                    active
                      ? "bg-stone-950 text-white shadow-sm"
                      : "text-stone-700 hover:bg-stone-200/70"
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                  <span>{meta.nombre}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                      active
                        ? "bg-amber-500 text-stone-950"
                        : "bg-stone-200 text-stone-700"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Formulario rápido para agregar producto al comercio seleccionado */}
        <form
          onSubmit={handleCreateProduct}
          className="mb-4 rounded-xl border border-stone-200 bg-stone-50 p-3.5"
        >
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-stone-800">
              <Plus className="h-3.5 w-3.5 text-amber-600" />
              Alta rápida en{" "}
              <span className="underline decoration-amber-500 decoration-2">
                {selectedUnitMeta.nombre}
              </span>
            </span>
            {createSuccessMsg && (
              <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {createSuccessMsg}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
            <div className="md:col-span-2">
              <label className="mb-1 block text-[11px] font-bold text-stone-600">
                SKU *
              </label>
              <input
                type="text"
                value={newProduct.sku}
                onChange={(e) =>
                  setNewProduct((p) => ({ ...p, sku: e.target.value.toUpperCase() }))
                }
                placeholder="RES-HAM-01"
                className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-xs font-bold uppercase text-stone-900 focus:border-amber-700"
              />
            </div>

            <div className="md:col-span-3">
              <label className="mb-1 block text-[11px] font-bold text-stone-600">
                Nombre del producto *
              </label>
              <input
                type="text"
                value={newProduct.nombre}
                onChange={(e) =>
                  setNewProduct((p) => ({ ...p, nombre: e.target.value }))
                }
                placeholder="Ej: Milanesa Napolitana con Fritas"
                className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-900 focus:border-amber-700"
              />
            </div>

            <div className="md:col-span-3">
              <label className="mb-1 block text-[11px] font-bold text-stone-600">
                Descripción
              </label>
              <input
                type="text"
                value={newProduct.descripcion}
                onChange={(e) =>
                  setNewProduct((p) => ({ ...p, descripcion: e.target.value }))
                }
                placeholder="Detalle breve para el cliente"
                className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 focus:border-amber-700"
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-[11px] font-bold text-stone-600">
                Categoría *
              </label>
              <select
                value={newProduct.categoria_id}
                onChange={(e) => {
                  const catId = e.target.value;
                  const cat = categorias.find((c) => c.id === catId);
                  setNewProduct((p) => ({
                    ...p,
                    categoria_id: catId,
                    requiere_cocina: cat ? cat.requiere_cocina : p.requiere_cocina,
                  }));
                }}
                className="w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs font-semibold text-stone-900 focus:border-amber-700"
              >
                {categorias.length === 0 ? (
                  <option value="">Sin categorías cargadas</option>
                ) : (
                  categorias.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-[11px] font-bold text-stone-600">
                Precio ($ ARS) *
              </label>
              <input
                type="number"
                min={0}
                step={50}
                value={newProduct.precio_base}
                onChange={(e) =>
                  setNewProduct((p) => ({ ...p, precio_base: e.target.value }))
                }
                placeholder="9500"
                className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-xs font-bold text-stone-900 focus:border-amber-700"
              />
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 bg-white p-2.5">
            <ProductThumbnail
              src={newProduct.imagen_url}
              alt={newProduct.nombre || "Vista previa del producto"}
            />

            <div className="flex items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-300 bg-stone-50 px-2.5 py-1.5 text-xs font-bold text-stone-800 transition hover:bg-stone-100">
                <Upload className="h-3.5 w-3.5 text-amber-600" />
                <span>{uploadingNewImage ? "Subiendo..." : "Subir foto"}</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploadingNewImage || creatingProduct}
                  onChange={handleUploadNewImage}
                  className="sr-only"
                />
              </label>
              {uploadingNewImage && (
                <span className="text-[11px] font-bold text-amber-700">
                  Subiendo...
                </span>
              )}
            </div>

            <div className="min-w-[220px] flex-1">
              <label className="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-stone-500">
                URL de imagen (opcional)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="url"
                  value={newProduct.imagen_url}
                  onChange={(e) =>
                    setNewProduct((p) => ({ ...p, imagen_url: e.target.value }))
                  }
                  placeholder="https://... (o subí una imagen desde tu PC)"
                  className="w-full rounded-lg border border-stone-300 bg-stone-50/50 px-2.5 py-1 text-xs text-stone-800 focus:border-amber-700 focus:bg-white"
                />
                {newProduct.imagen_url && (
                  <button
                    type="button"
                    onClick={() => setNewProduct((p) => ({ ...p, imagen_url: "" }))}
                    title="Quitar foto"
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-bold text-stone-600 hover:bg-stone-100"
                  >
                    <X className="h-3 w-3" />
                    Quitar
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-stone-700">
              <input
                type="checkbox"
                checked={newProduct.requiere_cocina}
                onChange={(e) =>
                  setNewProduct((p) => ({
                    ...p,
                    requiere_cocina: e.target.checked,
                  }))
                }
                className="h-4 w-4 accent-amber-600"
              />
              <Flame className="h-3.5 w-3.5 text-amber-600" />
              Requiere cocina (se bloquea después del corte horario)
            </label>

            <button
              type="submit"
              disabled={creatingProduct || uploadingNewImage || categorias.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-extrabold text-stone-950 shadow-sm transition hover:bg-amber-400 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {creatingProduct ? "Agregando..." : "Agregar producto"}
            </button>
          </div>
        </form>

        {catalogError && (
          <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-900">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
              <span>{catalogError}</span>
            </div>
            <button
              type="button"
              onClick={() => setCatalogError(null)}
              className="rounded p-0.5 text-red-700 hover:bg-red-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Barra de búsqueda y filtro de tabla */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] flex-1 max-w-md">
            <label htmlFor="catalog-search-input" className="sr-only">
              Buscar productos por nombre, SKU o categoría
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-500"
              aria-hidden="true"
            />
            <input
              id="catalog-search-input"
              type="text"
              value={searchCatalog}
              onChange={(e) => setSearchCatalog(e.target.value)}
              placeholder={`Buscar en ${selectedUnitMeta.nombre} por nombre, SKU o categoría...`}
              className="w-full rounded-xl border border-stone-300 bg-white py-1.5 pl-8 pr-3 text-xs text-stone-900 placeholder:text-stone-500 transition-colors focus:border-amber-700"
            />
          </div>

          <div className="flex items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-stone-600">
              <input
                type="checkbox"
                checked={onlyActive}
                onChange={(e) => setOnlyActive(e.target.checked)}
                className="accent-stone-900"
              />
              Solo activos
            </label>
            <span className="text-xs font-semibold text-stone-500">
              Mostrando{" "}
              <strong className="font-mono text-stone-900">
                {productosFiltrados.length}
              </strong>{" "}
              productos
            </span>
          </div>
        </div>

        {/* Tabla editable inline */}
        <div className="overflow-x-auto rounded-xl border border-stone-200">
          <table className="w-full min-w-[920px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-100 text-[11px] font-extrabold uppercase tracking-wider text-stone-600">
                <th className="px-3 py-2.5 w-28">SKU</th>
                <th className="px-3 py-2.5">Nombre y Descripción</th>
                <th className="px-3 py-2.5 w-52">Categoría</th>
                <th className="px-3 py-2.5 w-32">Precio ($)</th>
                <th className="px-3 py-2.5 w-24 text-center">Cocina</th>
                <th className="px-3 py-2.5 w-28 text-center">Estado</th>
                <th className="px-3 py-2.5 w-44 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 bg-white">
              {productosFiltrados.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-8 text-center text-xs font-semibold text-stone-600"
                  >
                    No hay productos cargados para {selectedUnitMeta.nombre} con el filtro actual.
                  </td>
                </tr>
              ) : (
                productosFiltrados.map((prod) => {
                  const d = getProductDraft(prod);
                  const dirty = isRowDirty(prod);
                  const busy = busyProductId === prod.id;
                  const uploadingRow = Boolean(uploadingRowIds[prod.id]);
                  const justSaved = savedProductId === prod.id;
                  const confirmingDelete = confirmDeleteId === prod.id;

                  return (
                    <tr
                      key={prod.id}
                      className={`transition ${
                        dirty
                          ? "bg-amber-50/70"
                          : !prod.activo
                            ? "bg-stone-50/80 opacity-75"
                            : "hover:bg-stone-50/70"
                      }`}
                    >
                      {/* SKU */}
                      <td className="px-3 py-2 align-top">
                        <span className="inline-block rounded-md border border-stone-200 bg-stone-100 px-2 py-1 font-mono text-[11px] font-bold text-stone-800">
                          {prod.sku}
                        </span>
                      </td>

                      {/* Miniatura + Nombre + Descripción + Foto inline */}
                      <td className="px-3 py-2 align-top">
                        <div className="flex items-start gap-2.5">
                          <ProductThumbnail
                            src={d.imagen_url}
                            alt={d.nombre || prod.nombre}
                          />

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="relative flex items-center">
                              <input
                                type="text"
                                value={d.nombre}
                                onChange={(e) =>
                                  updateProductDraft(prod, { nombre: e.target.value })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && dirty) {
                                    e.preventDefault();
                                    handleSaveProductRow(prod);
                                  }
                                }}
                                aria-label={`Nombre de ${prod.sku}`}
                                className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-bold text-stone-900 focus:border-amber-700"
                              />
                            </div>
                            <input
                              type="text"
                              value={d.descripcion}
                              onChange={(e) =>
                                updateProductDraft(prod, { descripcion: e.target.value })
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && dirty) {
                                  e.preventDefault();
                                  handleSaveProductRow(prod);
                                }
                              }}
                              placeholder="Sin descripción"
                              aria-label={`Descripción de ${prod.sku}`}
                              className="w-full rounded-lg border border-transparent bg-transparent px-2 py-0.5 text-[11px] text-stone-500 hover:border-stone-200 focus:border-amber-700 focus:bg-white focus:text-stone-900"
                            />

                            {/* Controles de foto en modo edición inline */}
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] font-bold text-stone-700 transition hover:bg-stone-100">
                                <Upload className="h-3 w-3 text-amber-600" />
                                <span>
                                  {uploadingRow
                                    ? "Subiendo..."
                                    : d.imagen_url.trim()
                                      ? "Cambiar foto"
                                      : "Subir foto"}
                                </span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  disabled={busy || uploadingRow}
                                  onChange={(e) => handleUploadRowImage(prod, e)}
                                  className="sr-only"
                                />
                              </label>

                              <input
                                type="url"
                                value={d.imagen_url}
                                onChange={(e) =>
                                  updateProductDraft(prod, { imagen_url: e.target.value })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && dirty) {
                                    e.preventDefault();
                                    handleSaveProductRow(prod);
                                  }
                                }}
                                placeholder="Pegar URL de foto..."
                                aria-label={`URL de foto de ${prod.sku}`}
                                className="min-w-[140px] flex-1 rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[11px] text-stone-600 focus:border-amber-700 focus:text-stone-900"
                              />

                              {d.imagen_url.trim() && (
                                <button
                                  type="button"
                                  disabled={busy || uploadingRow}
                                  onClick={() =>
                                    updateProductDraft(prod, { imagen_url: "" })
                                  }
                                  title="Quitar foto"
                                  className="inline-flex items-center gap-0.5 rounded-md border border-stone-200 bg-white px-1.5 py-0.5 text-[10px] font-bold text-stone-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                                >
                                  <X className="h-3 w-3" />
                                  Quitar
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Categoría inline */}
                      <td className="px-3 py-2 align-top">
                        <select
                          value={d.categoria_id}
                          onChange={(e) =>
                            updateProductDraft(prod, { categoria_id: e.target.value })
                          }
                          aria-label={`Categoría de ${prod.sku}`}
                          className="w-full rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs font-semibold text-stone-800 focus:border-amber-700"
                        >
                          {!categorias.some((c) => c.id === d.categoria_id) && (
                            <option value={d.categoria_id}>
                              {prod.categoria_nombre || d.categoria_id}
                            </option>
                          )}
                          {categorias.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nombre}
                            </option>
                          ))}
                        </select>
                      </td>

                      {/* Precio inline */}
                      <td className="px-3 py-2 align-top">
                        <input
                          type="number"
                          min={0}
                          step={50}
                          value={d.precio_base}
                          onChange={(e) =>
                            updateProductDraft(prod, { precio_base: e.target.value })
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && dirty) {
                              e.preventDefault();
                              handleSaveProductRow(prod);
                            }
                          }}
                          aria-label={`Precio de ${prod.sku}`}
                          className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1 font-mono text-xs font-extrabold text-stone-900 focus:border-amber-700"
                        />
                      </td>

                      {/* Requiere Cocina */}
                      <td className="px-3 py-2 text-center align-top">
                        <label className="mt-1 inline-flex cursor-pointer items-center justify-center gap-1">
                          <input
                            type="checkbox"
                            checked={d.requiere_cocina}
                            onChange={(e) =>
                              updateProductDraft(prod, {
                                requiere_cocina: e.target.checked,
                              })
                            }
                            aria-label={`Requiere cocina ${prod.sku}`}
                            className="h-4 w-4 accent-amber-600"
                          />
                          {d.requiere_cocina && (
                            <Flame className="h-3.5 w-3.5 text-amber-600" />
                          )}
                        </label>
                      </td>

                      {/* Estado Activo / Inactivo */}
                      <td className="px-3 py-2 text-center align-top">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleProductActive(prod)}
                          className={`mt-0.5 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold transition ${
                            prod.activo
                              ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                              : "border-stone-300 bg-stone-100 text-stone-600 hover:bg-stone-200"
                          }`}
                        >
                          {prod.activo ? "Activo" : "Inactivo"}
                        </button>
                      </td>

                      {/* Acciones */}
                      <td className="px-3 py-2 text-right align-top">
                        <div className="flex items-center justify-end gap-1.5">
                          {dirty ? (
                            <>
                              <button
                                type="button"
                                disabled={busy || uploadingRow}
                                onClick={() => handleSaveProductRow(prod)}
                                title="Guardar cambios"
                                className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-extrabold text-stone-950 shadow-sm hover:bg-amber-400 disabled:opacity-60"
                              >
                                <Save className="h-3 w-3" />
                                Guardar
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDiscardRow(prod.id)}
                                title="Descartar cambios"
                                className="rounded-lg border border-stone-300 bg-white p-1 text-stone-600 hover:bg-stone-100"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </>
                          ) : justSaved ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                              <Check className="h-3.5 w-3.5" />
                              Guardado
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-600">
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                              Editable
                            </span>
                          )}

                          {confirmingDelete ? (
                            <div className="ml-1 inline-flex items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-1.5 py-0.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDeleteProduct(prod.id)}
                                className="cursor-pointer rounded bg-red-700 px-1.5 py-0.5 text-[10px] font-extrabold text-white transition-colors hover:bg-red-800"
                              >
                                Sí
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteId(null)}
                                className="cursor-pointer rounded px-1 py-0.5 text-[10px] font-bold text-stone-700 transition-colors hover:bg-stone-200"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`Eliminar producto ${prod.nombre}`}
                              onClick={() => setConfirmDeleteId(prod.id)}
                              title="Eliminar producto"
                              className="ml-1 cursor-pointer rounded-lg border border-stone-300 p-1 text-stone-600 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-800 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
