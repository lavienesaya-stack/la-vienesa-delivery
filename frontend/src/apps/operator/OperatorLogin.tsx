import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Monitor,
  ShieldAlert,
} from "lucide-react";
import {
  isSupabaseConfigured,
  supabase,
  supabaseConfigError,
} from "../../lib/supabaseClient";

interface OperatorLoginProps {
  authNotice?: string | null;
}

function mapSupabaseAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (
    lower.includes("invalid login credentials") ||
    lower.includes("invalid_credentials")
  ) {
    return "Email o contraseña incorrectos. Verificá los datos e intentá nuevamente.";
  }
  if (lower.includes("email not confirmed")) {
    return "Tu correo todavía no fue confirmado. Revisá tu casilla o consultá al administrador.";
  }
  if (lower.includes("too many requests") || lower.includes("rate limit")) {
    return "Demasiados intentos fallidos. Esperá unos instantes antes de volver a intentar.";
  }
  if (
    lower.includes("not authorized") ||
    lower.includes("permission") ||
    lower.includes("forbidden")
  ) {
    return "Tu usuario no cuenta con permisos de operador para el Centro de Operaciones.";
  }
  return message || "No se pudo iniciar sesión en el Centro de Operaciones.";
}

export function OperatorLogin({ authNotice }: OperatorLoginProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isSupabaseConfigured || !supabase) {
      setErrorMsg(
        supabaseConfigError ||
          "Supabase Auth no está configurado en este entorno."
      );
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setErrorMsg("Ingresá tu email de operador y tu contraseña.");
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error) {
        setErrorMsg(mapSupabaseAuthError(error.message));
        return;
      }

      if (!data.session) {
        setErrorMsg(
          "No se pudo establecer la sesión de operador. Verificá los permisos de la cuenta."
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? mapSupabaseAuthError(err.message)
          : "Error inesperado al iniciar sesión."
      );
    } finally {
      setLoading(false);
    }
  };

  const activeError = errorMsg || authNotice || null;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F3F1ED] px-4 py-10">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-stone-300/80 bg-white shadow-xl">
        {/* Cabecera oscura de escritorio PC Windows */}
        <div className="lv-dark-surface bg-[#141210] px-7 py-6 text-white">
          <div className="flex items-center justify-between gap-3">
            <img
              src="/logo-lavienesa.png"
              alt="La Vienesa YA!"
              className="h-10 w-auto object-contain"
            />
            <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-stone-700 bg-stone-900 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-300">
              <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
              PC Windows
            </span>
          </div>

          <h1 className="mt-4 text-xl font-extrabold tracking-tight text-white">
            Centro de Operaciones
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-stone-300">
            Saladillo · Acceso exclusivo para operadores autorizados (Shop Shell,
            Panadería y Restobar)
          </p>
        </div>

        {/* Formulario */}
        <form onSubmit={handleSubmit} className="space-y-4 px-7 py-6">
          {!isSupabaseConfigured && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-950"
            >
              <ShieldAlert
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-800"
                aria-hidden="true"
              />
              <div>
                <p className="font-bold">Configuración de entorno incompleta</p>
                <p className="mt-0.5 text-amber-900">{supabaseConfigError}</p>
              </div>
            </div>
          )}

          {activeError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-900"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-700"
                aria-hidden="true"
              />
              <span>{activeError}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="operator-email"
              className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-stone-800"
            >
              Email de operador
            </label>
            <div className="relative">
              <Mail
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500"
                aria-hidden="true"
              />
              <input
                id="operator-email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operador@lavienesaya.com.ar"
                disabled={loading}
                className="w-full rounded-xl border border-stone-300 bg-stone-50 py-2.5 pl-10 pr-3.5 text-sm font-medium text-stone-950 placeholder:text-stone-500 transition-colors focus:border-amber-700 focus:bg-white disabled:cursor-not-allowed disabled:opacity-60"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="operator-password"
              className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-stone-800"
            >
              Contraseña
            </label>
            <div className="relative">
              <Lock
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500"
                aria-hidden="true"
              />
              <input
                id="operator-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Ingresá tu contraseña"
                disabled={loading}
                className="w-full rounded-xl border border-stone-300 bg-stone-50 py-2.5 pl-10 pr-11 text-sm font-medium text-stone-950 placeholder:text-stone-500 transition-colors focus:border-amber-700 focus:bg-white disabled:cursor-not-allowed disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={
                  showPassword ? "Ocultar contraseña" : "Mostrar contraseña"
                }
                className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-stone-600 transition-colors hover:bg-stone-200/80 hover:text-stone-950"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || !isSupabaseConfigured}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#141210] px-4 py-3 text-sm font-extrabold text-amber-300 shadow-sm transition-colors hover:bg-stone-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Verificando credenciales...
              </>
            ) : (
              "Ingresar al Centro de Operaciones"
            )}
          </button>

          <div className="border-t border-stone-200 pt-4 text-center">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-stone-700 transition-colors hover:text-stone-950"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Volver a la tienda para clientes
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
