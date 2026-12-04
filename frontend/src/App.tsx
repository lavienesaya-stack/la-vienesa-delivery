import { useState } from "react";
import { Smartphone, Monitor } from "lucide-react";
import { CustomerApp } from "./apps/customer/CustomerApp";
import { OperatorDashboard } from "./apps/operator/OperatorDashboard";

export function App() {
  const [mode, setMode] = useState<"customer" | "operator">("customer");

  return (
    <div className="min-h-screen bg-stone-50">
      <nav className="sticky top-0 z-40 border-b border-stone-200 bg-white/90 px-4 py-2 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <span className="text-sm font-bold text-stone-900">
            La VienesaYa • Saladillo
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setMode("customer")}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                mode === "customer"
                  ? "bg-amber-600 text-white"
                  : "bg-stone-100 text-stone-700"
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              Cliente (Móvil)
            </button>
            <button
              type="button"
              onClick={() => setMode("operator")}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                mode === "operator"
                  ? "bg-stone-900 text-white"
                  : "bg-stone-100 text-stone-700"
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              Operador (PC Windows)
            </button>
          </div>
        </div>
      </nav>

      {mode === "customer" ? <CustomerApp /> : <OperatorDashboard />}
    </div>
  );
}

export default App;
