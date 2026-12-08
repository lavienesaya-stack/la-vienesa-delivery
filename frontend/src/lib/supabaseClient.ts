import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const rawUrl = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();

const isPlaceholderKey =
  !rawAnonKey || rawAnonKey === "REEMPLAZAR_CON_ANON_KEY_PUBLICA";
const isValidUrl = rawUrl.startsWith("http://") || rawUrl.startsWith("https://");

export const isSupabaseConfigured = Boolean(isValidUrl && !isPlaceholderKey);

export const supabaseConfigError: string | null = isSupabaseConfigured
  ? null
  : "Faltan configurar VITE_SUPABASE_URL o VITE_SUPABASE_ANON_KEY en el entorno del frontend.";

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

let cachedAccessToken: string | null = null;

if (supabase) {
  supabase.auth.onAuthStateChange((_event, session) => {
    cachedAccessToken = session?.access_token ?? null;
    if (cachedAccessToken) {
      supabase.realtime.setAuth(cachedAccessToken);
    }
  });
}

/**
 * Obtiene el access_token vigente de la sesión actual de Supabase Auth.
 * Devuelve null si no hay sesión o si Supabase no está configurado.
 */
export async function getSupabaseAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  if (cachedAccessToken) return cachedAccessToken;
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) return null;
    cachedAccessToken = data.session?.access_token ?? null;
    if (cachedAccessToken) {
      supabase.realtime.setAuth(cachedAccessToken);
    }
    return cachedAccessToken;
  } catch {
    return null;
  }
}
