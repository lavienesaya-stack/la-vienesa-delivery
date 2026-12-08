import { useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { getSupabaseAccessToken, supabase } from "../../lib/supabaseClient";

export type RealtimeConnectionStatus =
  | "paused"
  | "connecting"
  | "live"
  | "fallback";

export type OrderRealtimeEventType = "INSERT" | "UPDATE" | "DELETE" | "RESYNC";

interface UseOrdersRealtimeOptions {
  /** Activo solo cuando el operador tiene sesión y Auto-actualizar habilitado. */
  enabled: boolean;
  /** Callback debounced que dispara una recarga deduplicada de pedidos desde la API. */
  onOrdersEvent: (eventType: OrderRealtimeEventType) => void;
  /** Ventana de debounce (ms) para colapsar INSERT + UPDATE inmediato + pedido_items. */
  debounceMs?: number;
}

const DEFAULT_DEBOUNCE_MS = 450;
const RECONNECT_DELAY_MS = 30_000;

/**
 * Suscripción resiliente a Supabase Realtime (Postgres Changes sobre public.pedidos).
 * - Solo se conecta si hay cliente Supabase y sesión autenticada de operador.
 * - Colapsa eventos consecutivos (ej. INSERT + UPDATE resumen_whatsapp) con debounce.
 * - Remueve el canal limpiamente al desmontar, pausar o cerrar sesión.
 * - Ante CHANNEL_ERROR / TIMED_OUT pasa a estado 'fallback' y reintenta reconectar.
 */
export function useOrdersRealtime({
  enabled,
  onOrdersEvent,
  debounceMs = DEFAULT_DEBOUNCE_MS,
}: UseOrdersRealtimeOptions): RealtimeConnectionStatus {
  const [status, setStatus] = useState<RealtimeConnectionStatus>(() =>
    enabled ? (supabase ? "connecting" : "fallback") : "paused"
  );
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const onOrdersEventRef = useRef(onOrdersEvent);
  onOrdersEventRef.current = onOrdersEvent;

  useEffect(() => {
    if (!enabled) {
      setStatus("paused");
      return;
    }

    if (!supabase) {
      setStatus("fallback");
      return;
    }

    let cancelled = false;
    let activeChannel: RealtimeChannel | null = null;
    let debounceTimer: number | null = null;
    let reconnectTimer: number | null = null;
    let pendingPriorityEvent: OrderRealtimeEventType = "UPDATE";

    const clearDebounce = () => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
        debounceTimer = null;
      }
    };

    const clearReconnect = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const scheduleRefresh = (eventType: OrderRealtimeEventType) => {
      // Priorizar INSERT si llegan INSERT + UPDATE dentro de la misma ventana
      if (eventType === "INSERT" || pendingPriorityEvent !== "INSERT") {
        pendingPriorityEvent = eventType;
      }
      clearDebounce();
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        if (cancelled) return;
        const firedEvent = pendingPriorityEvent;
        pendingPriorityEvent = "UPDATE";
        onOrdersEventRef.current(firedEvent);
      }, debounceMs);
    };

    const scheduleReconnect = () => {
      if (cancelled || reconnectTimer !== null) return;
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        if (!cancelled) {
          setReconnectAttempt((prev) => prev + 1);
        }
      }, RECONNECT_DELAY_MS);
    };

    setStatus("connecting");

    const subscribe = async () => {
      const sb = supabase;
      if (!sb) {
        if (!cancelled) setStatus("fallback");
        return;
      }

      const token = await getSupabaseAccessToken();
      if (cancelled) return;

      if (!token) {
        setStatus("fallback");
        scheduleReconnect();
        return;
      }

      sb.realtime.setAuth(token);

      const channelName = `operator-pedidos-live-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 7)}`;

      const channel = sb
        .channel(channelName)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "pedidos",
          },
          (payload) => {
            if (cancelled) return;
            const ev = payload.eventType;
            if (ev === "INSERT" || ev === "UPDATE" || ev === "DELETE") {
              scheduleRefresh(ev);
            } else {
              scheduleRefresh("UPDATE");
            }
          }
        )
        .subscribe((channelStatus) => {
          if (cancelled) return;
          if (channelStatus === "SUBSCRIBED") {
            clearReconnect();
            setStatus("live");
          } else if (
            channelStatus === "CHANNEL_ERROR" ||
            channelStatus === "TIMED_OUT" ||
            channelStatus === "CLOSED"
          ) {
            setStatus("fallback");
            scheduleReconnect();
          }
        });

      activeChannel = channel;
    };

    subscribe().catch(() => {
      if (!cancelled) {
        setStatus("fallback");
        scheduleReconnect();
      }
    });

    const handleVisibilityChange = () => {
      if (!cancelled && document.visibilityState === "visible") {
        scheduleRefresh("RESYNC");
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      cancelled = true;
      clearDebounce();
      clearReconnect();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (activeChannel && supabase) {
        supabase.removeChannel(activeChannel).catch(() => {});
      }
    };
  }, [enabled, debounceMs, reconnectAttempt]);

  return status;
}
