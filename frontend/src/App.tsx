import { Suspense, lazy } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { CustomerApp } from "./apps/customer/CustomerApp";
import { ChunkErrorBoundary } from "./components/ChunkErrorBoundary";

const OperatorAuthGuard = lazy(() =>
  import("./apps/operator/OperatorAuthGuard").then((m) => ({
    default: m.OperatorAuthGuard,
  }))
);

function OperatorRouteFallback() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-stone-100 px-4">
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-stone-200 bg-white px-8 py-6 shadow-sm">
        <Loader2 className="h-7 w-7 animate-spin text-amber-500" />
        <p className="text-xs font-bold uppercase tracking-wider text-stone-600">
          Cargando Centro de Operaciones...
        </p>
      </div>
    </div>
  );
}

export function App() {
  const operatorRouteElement = (
    <ChunkErrorBoundary contextLabel="el Centro de Operaciones">
      <Suspense fallback={<OperatorRouteFallback />}>
        <OperatorAuthGuard />
      </Suspense>
    </ChunkErrorBoundary>
  );

  return (
    <BrowserRouter>
      <div className="min-h-screen bg-stone-50">
        <Routes>
          <Route path="/operaciones/*" element={operatorRouteElement} />
          <Route path="/operaciones" element={operatorRouteElement} />
          <Route path="/" element={<CustomerApp />} />
          <Route path="*" element={<CustomerApp />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}

export default App;
