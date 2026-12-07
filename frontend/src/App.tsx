import { useCallback, useEffect, useState } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { Loader2 } from "lucide-react";
import { CustomerApp } from "./apps/customer/CustomerApp";
import { OperatorDashboard } from "./apps/operator/OperatorDashboard";
import { OperatorLogin } from "./apps/operator/OperatorLogin";
import { supabase } from "./lib/supabaseClient";

function OperatorAuthGuard() {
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
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-stone-100 px-4">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-stone-200 bg-white px-8 py-6 shadow-sm">
          <Loader2 className="h-7 w-7 animate-spin text-amber-500" />
          <p className="text-xs font-bold uppercase tracking-wider text-stone-600">
            Verificando sesión de operador...
          </p>
        </div>
      </div>
    );
  }

  if (!session) {
    return <OperatorLogin authNotice={authNotice} />;
  }

  return (
    <OperatorDashboard
      userEmail={session.user.email}
      onSignOut={handleSignOut}
      onAuthError={handleAuthError}
    />
  );
}

export function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen bg-stone-50">
        <Routes>
          <Route path="/operaciones/*" element={<OperatorAuthGuard />} />
          <Route path="/operaciones" element={<OperatorAuthGuard />} />
          <Route path="/" element={<CustomerApp />} />
          <Route path="*" element={<CustomerApp />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}

export default App;
