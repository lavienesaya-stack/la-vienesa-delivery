import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Loader2 } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { ChunkErrorBoundary } from "../../components/ChunkErrorBoundary";

const OperatorLogin = lazy(() =>
  import("./OperatorLogin").then((m) => ({ default: m.OperatorLogin }))
);

const OperatorDashboard = lazy(() =>
  import("./OperatorDashboard").then((m) => ({ default: m.OperatorDashboard }))
);

function AuthGuardFallback({ label }: { label: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F3F1ED] px-4">
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-stone-200 bg-white px-8 py-6 shadow-sm">
        <Loader2 className="h-7 w-7 animate-spin text-amber-600" aria-hidden="true" />
        <p className="text-xs font-bold uppercase tracking-wider text-stone-700">
          {label}
        </p>
      </div>
    </div>
  );
}

export function OperatorAuthGuard() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(supabase));
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        setSession(data.session ?? null);
        setLoading(false);
      })
      .catch(() => {
        if (!mounted) return;
        setSession(null);
        setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession ?? null);
      if (nextSession) {
        setAuthNotice(null);
      }
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthNotice(null);
    if (supabase) {
      await supabase.auth.signOut();
    }
    setSession(null);
  }, []);

  const handleAuthError = useCallback(async (status: number, message: string) => {
    if (status === 401) {
      setAuthNotice(
        message || "Tu sesión expiró. Iniciá sesión nuevamente para continuar."
      );
      if (supabase) {
        await supabase.auth.signOut();
      }
      setSession(null);
    }
  }, []);

  if (loading) {
    return <AuthGuardFallback label="Verificando sesión de operador..." />;
  }

  if (!session) {
    return (
      <ChunkErrorBoundary contextLabel="el acceso de operadores">
        <Suspense fallback={<AuthGuardFallback label="Cargando acceso de operadores..." />}>
          <OperatorLogin authNotice={authNotice} />
        </Suspense>
      </ChunkErrorBoundary>
    );
  }

  return (
    <ChunkErrorBoundary contextLabel="el Centro de Operaciones">
      <Suspense fallback={<AuthGuardFallback label="Cargando Centro de Operaciones..." />}>
        <OperatorDashboard
          userEmail={session.user.email}
          onSignOut={handleSignOut}
          onAuthError={handleAuthError}
        />
      </Suspense>
    </ChunkErrorBoundary>
  );
}
