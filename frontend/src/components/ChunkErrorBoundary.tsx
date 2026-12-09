import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

interface ChunkErrorBoundaryProps {
  children: ReactNode;
  /** Etiqueta del área protegida (ej. "Centro de Operaciones" o "módulo operativo"). */
  contextLabel?: string;
  /** Cuando cambia este valor (ej. pestaña activa), resetea automáticamente el estado de error. */
  resetKey?: string | number;
  /** Modo compacto para módulos internos dentro del dashboard (por defecto pantalla completa). */
  compact?: boolean;
}

interface ChunkErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
  errorMessage: string;
}

function looksLikeChunkLoadError(error: Error): boolean {
  const msg = `${error.name || ""} ${error.message || ""}`.toLowerCase();
  return (
    msg.includes("chunkloaderror") ||
    msg.includes("loading chunk") ||
    msg.includes("failed to fetch dynamically imported module") ||
    msg.includes("importing a module script failed") ||
    msg.includes("error loading dynamically imported module")
  );
}

/**
 * ErrorBoundary orientado a módulos cargados con React.lazy / Suspense.
 * Captura fallos de carga de chunks (por ejemplo tras un nuevo deploy en Vercel
 * que invalida hashes anteriores) y ofrece recargar la página limpiamente.
 */
export class ChunkErrorBoundary extends Component<
  ChunkErrorBoundaryProps,
  ChunkErrorBoundaryState
> {
  constructor(props: ChunkErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      isChunkError: false,
      errorMessage: "",
    };
  }

  static getDerivedStateFromError(error: Error): ChunkErrorBoundaryState {
    return {
      hasError: true,
      isChunkError: looksLikeChunkLoadError(error),
      errorMessage: error.message || "Error inesperado al cargar la vista.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[ChunkErrorBoundary]", error, info.componentStack);
  }

  componentDidUpdate(prevProps: ChunkErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({
        hasError: false,
        isChunkError: false,
        errorMessage: "",
      });
    }
  }

  handleRetry = (): void => {
    this.setState({
      hasError: false,
      isChunkError: false,
      errorMessage: "",
    });
  };

  handleReload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { contextLabel = "la vista solicitada", compact = false } = this.props;
    const { isChunkError, errorMessage } = this.state;

    const title = isChunkError
      ? "Hay una actualización disponible"
      : `No se pudo cargar ${contextLabel}`;
    const description = isChunkError
      ? "Se desplegó una nueva versión de La VienesaYa mientras tu pestaña estaba abierta. Recargá la página para cargar los archivos actualizados."
      : errorMessage;

    const card = (
      <div
        role="alert"
        className="w-full max-w-md rounded-2xl border border-amber-300 bg-white p-6 text-center shadow-sm"
      >
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <h2 className="mt-3 text-base font-extrabold text-stone-900">{title}</h2>
        <p className="mt-1.5 text-xs leading-relaxed text-stone-600">{description}</p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={this.handleReload}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#141210] px-4 py-2 text-xs font-extrabold text-amber-300 shadow-sm transition-colors hover:bg-stone-800"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Recargar página
          </button>
          {!isChunkError && (
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-stone-800 transition-colors hover:bg-stone-100"
            >
              Reintentar
            </button>
          )}
        </div>
      </div>
    );

    if (compact) {
      return (
        <div className="flex items-center justify-center rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-10">
          {card}
        </div>
      );
    }

    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-stone-100 px-4">
        {card}
      </div>
    );
  }
}
