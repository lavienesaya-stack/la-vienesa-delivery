import { useState } from "react";
import { Smartphone, Monitor } from "lucide-react";
import { CustomerApp } from "./apps/customer/CustomerApp";
import { OperatorDashboard } from "./apps/operator/OperatorDashboard";

export function App() {
  const [mode, setMode] = useState<"customer" | "operator">("customer");

  return (
    <div className="min-h-screen bg-stone-50">
      <nav className="sticky top-0 z-40 border-b border-stone-800 bg-stone-950 px-4 py-2 text-white backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo-lavienesa.png"
              alt="La Vienesa YA!"
              className="h-7 w-auto object-contain"
            />
            <span className="hidden text-xs font-medium text-stone-400 sm:inline">
              • Saladillo
            </span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setMode("customer")}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                mode === "customer"
                  ? "bg-amber-500 text-stone-950"
                  : "bg-stone-800 text-stone-300 hover:bg-stone-700"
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
                  ? "bg-white text-stone-950"
                  : "bg-stone-800 text-stone-300 hover:bg-stone-700"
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
