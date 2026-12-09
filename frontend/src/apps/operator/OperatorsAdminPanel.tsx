import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  Mail,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from "lucide-react";
import { api, isAuthError } from "../../lib/api";
import type { OperadorAutorizado, RolOperador } from "../../types/domain";

interface OperatorsAdminPanelProps {
  currentUserEmail?: string | null;
}

type EstadoFiltro = "todos" | "activos" | "inactivos";

const ROLE_OPTIONS: Array<{ value: RolOperador; label: string; badgeClass: string }> = [
  {
    value: "admin",
    label: "Administrador",
    badgeClass: "border-amber-300 bg-amber-100 text-amber-900",
  },
  {
    value: "supervisor",
    label: "Supervisor",
    badgeClass: "border-sky-300 bg-sky-100 text-sky-900",
  },
  {
    value: "operador",
    label: "Operador",
    badgeClass: "border-stone-300 bg-stone-100 text-stone-800",
  },
];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function getRoleBadgeClass(rol: RolOperador): string {
  return (
    ROLE_OPTIONS.find((r) => r.value === rol)?.badgeClass ||
    "border-stone-300 bg-stone-100 text-stone-800"
  );
}

export function OperatorsAdminPanel({ currentUserEmail }: OperatorsAdminPanelProps) {
  const [operators, setOperators] = useState<OperadorAutorizado[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbiddenMsg, setForbiddenMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filtros de tabla
  const [searchText, setSearchText] = useState("");
  const [estadoFiltro, setEstadoFiltro] = useState<EstadoFiltro>("todos");

  // Formulario de alta
  const [emailInput, setEmailInput] = useState("");
  const [nombreInput, setNombreInput] = useState("");
  const [rolInput, setRolInput] = useState<RolOperador>("operador");
  const [activoInput, setActivoInput] = useState(true);
  const [userIdInput, setUserIdInput] = useState("");
  const [creating, setCreating] = useState(false);

  // Acciones por fila
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const normalizedSelfEmail = (currentUserEmail || "").trim().toLowerCase();

  const flashSuccess = useCallback((msg: string) => {
    setSuccessMsg(msg);
    window.setTimeout(() => {
      setSuccessMsg((prev) => (prev === msg ? null : prev));
    }, 4500);
  }, []);

  const fetchOperators = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    setForbiddenMsg(null);
    try {
      const data = await api.listarOperadoresAdmin();
      setOperators(data);
    } catch (err) {
      if (isAuthError(err) && err.status === 403) {
        setForbiddenMsg(
          err.message ||
            "Solo los usuarios con rol Administrador pueden gestionar operadores autorizados."
        );
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "No se pudo cargar el listado de operadores autorizados."
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOperators();
  }, [fetchOperators]);

  const activeAdminsCount = useMemo(
    () => operators.filter((op) => op.activo && op.rol === "admin").length,
    [operators]
  );

  const counts = useMemo(() => {
    const activos = operators.filter((op) => op.activo).length;
    return {
      todos: operators.length,
      activos,
      inactivos: operators.length - activos,
    };
  }, [operators]);

  const filteredOperators = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return operators.filter((op) => {
      if (estadoFiltro === "activos" && !op.activo) return false;
      if (estadoFiltro === "inactivos" && op.activo) return false;
      if (!q) return true;
      return (
        op.email.toLowerCase().includes(q) ||
        op.nombre.toLowerCase().includes(q) ||
        op.rol.toLowerCase().includes(q)
      );
    });
  }, [operators, searchText, estadoFiltro]);

  const isSelfRow = useCallback(
    (op: OperadorAutorizado) =>
      Boolean(normalizedSelfEmail) && op.email.toLowerCase() === normalizedSelfEmail,
    [normalizedSelfEmail]
  );

  const handleCreate = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanEmail = emailInput.trim().toLowerCase();
    const cleanNombre = nombreInput.trim() || "Operador La Vienesa";
    const cleanUserId = userIdInput.trim();

    if (!EMAIL_REGEX.test(cleanEmail)) {
      setErrorMsg("Ingresá un email válido (ej. operador@lavienesaya.com.ar).");
      return;
    }

    if (cleanUserId && !UUID_REGEX.test(cleanUserId)) {
      setErrorMsg(
        "El campo user_id debe ser un UUID válido de Supabase Auth (o dejalo vacío)."
      );
      return;
    }

    setCreating(true);
    try {
      const created = await api.crearOperadorAdmin({
        email: cleanEmail,
        nombre: cleanNombre,
        rol: rolInput,
        activo: activoInput,
        user_id: cleanUserId || null,
      });
      setOperators((prev) => [created, ...prev]);
      setEmailInput("");
      setNombreInput("");
      setRolInput("operador");
      setActivoInput(true);
      setUserIdInput("");
      flashSuccess(`Operador ${created.email} autorizado con rol "${created.rol}".`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "No se pudo registrar el operador autorizado."
      );
    } finally {
      setCreating(false);
    }
  };

  const handleChangeRole = async (op: OperadorAutorizado, nextRol: RolOperador) => {
    if (op.rol === nextRol) return;
    setBusyId(op.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await api.actualizarOperadorAdmin(op.id, { rol: nextRol });
      setOperators((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      flashSuccess(`Rol de ${updated.email} actualizado a "${updated.rol}".`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "No se pudo cambiar el rol del operador."
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (op: OperadorAutorizado) => {
    setBusyId(op.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await api.actualizarOperadorAdmin(op.id, {
        activo: !op.activo,
      });
      setOperators((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      flashSuccess(
        updated.activo
          ? `Acceso reactivado para ${updated.email}.`
          : `Acceso desactivado para ${updated.email}.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "No se pudo actualizar el estado del operador."
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (op: OperadorAutorizado) => {
    setBusyId(op.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await api.eliminarOperadorAdmin(op.id);
      setOperators((prev) => prev.filter((item) => item.id !== op.id));
      setConfirmDeleteId(null);
      flashSuccess(`Acceso revocado y eliminado para ${op.email}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "No se pudo eliminar el operador autorizado."
      );
    } finally {
      setBusyId(null);
    }
  };

  if (forbiddenMsg) {
    return (
      <section className="rounded-2xl border border-amber-300 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h2 className="mt-3 text-base font-extrabold text-stone-900">
          Acceso restringido a Administradores (403)
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-stone-600">
          {forbiddenMsg}
        </p>
        <p className="mt-3 text-[11px] text-stone-500">
          Tu cuenta actual ({currentUserEmail || "operador"}) puede operar pedidos, comandas
          y caja, pero necesitás rol <strong>admin</strong> para administrar accesos.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {/* Encabezado + Nota operativa Supabase Auth vs operadores_autorizados */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-stone-900">
                Gestión de Operadores Autorizados
              </h2>
              <p className="text-xs text-stone-500">
                Administrá quién puede ingresar a <code className="font-mono">/operaciones</code>,
                su rol (<code className="font-mono">admin</code> /{" "}
                <code className="font-mono">supervisor</code> /{" "}
                <code className="font-mono">operador</code>) y su estado activo en{" "}
                <code className="font-mono">public.operadores_autorizados</code>.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-700" />
              {activeAdminsCount}{" "}
              {activeAdminsCount === 1 ? "admin activo" : "admins activos"}
            </span>
            <button
              type="button"
              onClick={() => void fetchOperators()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-bold text-stone-700 transition hover:bg-stone-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Actualizar
            </button>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-3 text-xs text-sky-950">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" />
          <div className="space-y-1 leading-relaxed">
            <p className="font-bold">
              ¿Cómo funciona con Supabase Auth (<code>auth.users</code>)?
            </p>
            <p className="text-sky-900">
              Este panel controla los <strong>permisos de acceso</strong> en{" "}
              <code>public.operadores_autorizados</code> (backend FastAPI + políticas RLS). Para
              que un nuevo operador pueda iniciar sesión con email y contraseña,{" "}
              <strong>su usuario también debe existir en Supabase → Authentication → Users</strong>{" "}
              (creado o invitado allí). Podés dejar <code>user_id</code> vacío: el sistema vincula
              automáticamente por <strong>email</strong> al iniciar sesión.
            </p>
          </div>
        </div>
      </section>

      {/* Alertas */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Formulario de alta / autorización */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-amber-600" />
          <h3 className="text-sm font-extrabold uppercase tracking-wide text-stone-800">
            Autorizar nuevo operador
          </h3>
        </div>

        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-3">
            <label
              htmlFor="op-new-email"
              className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-stone-700"
            >
              Email *
            </label>
            <div className="relative">
              <Mail
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-500"
                aria-hidden="true"
              />
              <input
                id="op-new-email"
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="operador@lavienesaya.com.ar"
                disabled={creating}
                className="w-full rounded-xl border border-stone-300 bg-stone-50 py-2 pl-8 pr-3 text-xs font-medium text-stone-950 placeholder:text-stone-500 transition-colors focus:border-amber-700 focus:bg-white"
              />
            </div>
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="op-new-nombre"
              className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-stone-700"
            >
              Nombre visible
            </label>
            <input
              id="op-new-nombre"
              type="text"
              value={nombreInput}
              onChange={(e) => setNombreInput(e.target.value)}
              placeholder="Ej. Caja Turno Noche"
              disabled={creating}
              className="w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-medium text-stone-950 placeholder:text-stone-500 transition-colors focus:border-amber-700 focus:bg-white"
            />
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="op-new-rol"
              className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-stone-700"
            >
              Rol
            </label>
            <select
              id="op-new-rol"
              value={rolInput}
              onChange={(e) => setRolInput(e.target.value as RolOperador)}
              disabled={creating}
              className="w-full cursor-pointer rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold text-stone-950 transition-colors focus:border-amber-700 focus:bg-white"
            >
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="op-new-userid"
              className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-stone-700"
            >
              user_id (opcional)
            </label>
            <input
              id="op-new-userid"
              type="text"
              value={userIdInput}
              onChange={(e) => setUserIdInput(e.target.value)}
              placeholder="UUID auth.users"
              disabled={creating}
              className="w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 font-mono text-[11px] text-stone-950 placeholder:text-stone-500 transition-colors focus:border-amber-700 focus:bg-white"
            />
          </div>

          <div className="flex items-end gap-2 md:col-span-2">
            <label className="inline-flex h-[34px] cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-2.5 text-xs font-semibold text-stone-800">
              <input
                type="checkbox"
                checked={activoInput}
                onChange={(e) => setActivoInput(e.target.checked)}
                disabled={creating}
                className="cursor-pointer accent-amber-600"
              />
              Activo
            </label>

            <button
              type="submit"
              disabled={creating}
              className="inline-flex h-[34px] flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#141210] px-3 text-xs font-extrabold text-amber-300 shadow-sm transition-colors hover:bg-stone-900 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {creating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Agregar
            </button>
          </div>
        </form>
      </section>

      {/* Listado y filtros */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "todos", label: "Todos", count: counts.todos },
                { id: "activos", label: "Activos", count: counts.activos },
                { id: "inactivos", label: "Inactivos", count: counts.inactivos },
              ] as const
            ).map((f) => {
              const active = estadoFiltro === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setEstadoFiltro(f.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? "border-stone-900 bg-stone-900 text-white"
                      : "border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  <span>{f.label}</span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] ${
                      active ? "bg-amber-500 text-stone-950" : "bg-stone-200 text-stone-700"
                    }`}
                  >
                    {f.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <label htmlFor="op-search" className="sr-only">
              Buscar operador por email, nombre o rol
            </label>
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-500"
              aria-hidden="true"
            />
            <input
              id="op-search"
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Buscar email, nombre o rol..."
              className="w-full rounded-xl border border-stone-300 bg-stone-50 py-1.5 pl-8 pr-3 text-xs text-stone-950 placeholder:text-stone-500 transition-colors focus:border-amber-700 focus:bg-white"
            />
          </div>
        </div>

        {loading && operators.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs font-semibold text-stone-500">
            <Loader2 className="h-4 w-4 animate-spin text-amber-500" />
            Cargando operadores autorizados...
          </div>
        ) : filteredOperators.length === 0 ? (
          <div className="rounded-xl border border-dashed border-stone-300 py-10 text-center text-xs text-stone-500">
            No hay operadores que coincidan con el filtro seleccionado.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-stone-200 text-[11px] uppercase tracking-wider text-stone-500">
                  <th className="py-2.5 pr-3 font-bold">Operador / Email</th>
                  <th className="px-3 py-2.5 font-bold">Vínculo Auth</th>
                  <th className="px-3 py-2.5 font-bold">Rol</th>
                  <th className="px-3 py-2.5 font-bold">Estado</th>
                  <th className="py-2.5 pl-3 text-right font-bold">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredOperators.map((op) => {
                  const self = isSelfRow(op);
                  const isLastActiveAdmin =
                    op.activo && op.rol === "admin" && activeAdminsCount <= 1;
                  const rowBusy = busyId === op.id;
                  const roleLocked = self || isLastActiveAdmin;
                  const disableLocked = self || isLastActiveAdmin;

                  return (
                    <tr
                      key={op.id}
                      className={`transition ${
                        op.activo ? "bg-white hover:bg-stone-50/70" : "bg-stone-50/60 opacity-75"
                      }`}
                    >
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-stone-900">{op.email}</span>
                          {self && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-900">
                              <Shield className="h-2.5 w-2.5" />
                              Tu cuenta
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-stone-500">{op.nombre}</p>
                      </td>

                      <td className="px-3 py-3 font-mono text-[11px] text-stone-600">
                        {op.user_id ? (
                          <span title={op.user_id} className="font-semibold text-emerald-800">
                            {op.user_id.slice(0, 8)}...
                          </span>
                        ) : (
                          <span className="text-stone-600">Por email</span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        <select
                          aria-label={`Rol de ${op.email}`}
                          value={op.rol}
                          disabled={rowBusy || roleLocked}
                          title={
                            self
                              ? "No podés cambiar tu propio rol de administrador"
                              : isLastActiveAdmin
                                ? "Debe quedar al menos un administrador activo"
                                : "Cambiar rol del operador"
                          }
                          onChange={(e) =>
                            void handleChangeRole(op, e.target.value as RolOperador)
                          }
                          className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-65 ${getRoleBadgeClass(
                            op.rol
                          )}`}
                        >
                          {ROLE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            op.activo
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-stone-200 text-stone-600"
                          }`}
                        >
                          {op.activo ? (
                            <UserCheck className="h-3 w-3" />
                          ) : (
                            <UserX className="h-3 w-3" />
                          )}
                          {op.activo ? "Activo" : "Inactivo"}
                        </span>
                      </td>

                      <td className="py-3 pl-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={rowBusy || (op.activo && disableLocked)}
                            title={
                              op.activo && self
                                ? "No podés desactivar tu propia cuenta"
                                : op.activo && isLastActiveAdmin
                                  ? "Debe quedar al menos un administrador activo"
                                  : op.activo
                                    ? "Desactivar acceso temporalmente"
                                    : "Reactivar acceso"
                            }
                            onClick={() => void handleToggleActive(op)}
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                              op.activo
                                ? "border-stone-300 bg-white text-stone-700 hover:bg-stone-100"
                                : "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                            }`}
                          >
                            {op.activo ? "Desactivar" : "Activar"}
                          </button>

                          {confirmDeleteId === op.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={() => void handleDelete(op)}
                                className="cursor-pointer rounded-lg bg-red-700 px-2.5 py-1 text-[11px] font-extrabold text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {rowBusy ? "..." : "Confirmar"}
                              </button>
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px] font-bold text-stone-600 hover:bg-stone-100"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={rowBusy || disableLocked}
                              title={
                                self
                                  ? "No podés eliminar tu propia cuenta"
                                  : isLastActiveAdmin
                                    ? "No se puede eliminar al último administrador activo"
                                    : "Revocar y eliminar operador"
                              }
                              onClick={() => setConfirmDeleteId(op.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Trash2 className="h-3 w-3" />
                              Revocar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
