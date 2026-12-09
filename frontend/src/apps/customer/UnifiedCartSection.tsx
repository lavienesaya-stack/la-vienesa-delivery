import { Layers, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import type { CartItem, UnidadNegocioCodigo } from "../../types/domain";
import { formatARS } from "../../lib/api";

interface Props {
  items: CartItem[];
  onUpdateQty: (productoId: string, unidadCodigo: UnidadNegocioCodigo, delta: number) => void;
  onRemoveItem: (productoId: string, unidadCodigo: UnidadNegocioCodigo) => void;
  onClearCart: () => void;
}

const UNIT_STYLES: Record<
  UnidadNegocioCodigo,
  { badge: string; borderLeft: string }
> = {
  SHOP_SHELL: {
    badge: "bg-red-100 text-red-900 border-red-200",
    borderLeft: "border-l-red-600",
  },
  PANADERIA_PASTELERIA: {
    badge: "bg-amber-100 text-amber-950 border-amber-300",
    borderLeft: "border-l-amber-600",
  },
  RESTOBAR: {
    badge: "bg-stone-900 text-amber-300 border-stone-800",
    borderLeft: "border-l-stone-900",
  },
};

export function UnifiedCartSection({
  items,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
}: Props) {
  if (items.length === 0) {
    return (
      <section className="rounded-3xl border border-dashed border-stone-300 bg-white/90 p-6 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-stone-100 text-stone-600">
          <ShoppingBag className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="mt-3 font-display text-base font-bold text-stone-900">
          Tu carrito unificado está vacío
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-stone-600">
          Podés combinar productos de Shop Shell, Panadería y Restobar en un solo envío.
        </p>
      </section>
    );
  }

  const grouped = items.reduce<
    Record<
      UnidadNegocioCodigo,
      { unidadNombre: string; items: CartItem[]; subtotalUnidad: number }
    >
  >(
    (acc, item) => {
      if (!acc[item.unidadCodigo]) {
        acc[item.unidadCodigo] = {
          unidadNombre: item.unidadNombre,
          items: [],
          subtotalUnidad: 0,
        };
      }
      acc[item.unidadCodigo].items.push(item);
      acc[item.unidadCodigo].subtotalUnidad += item.producto.precio_base * item.cantidad;
      return acc;
    },
    {} as Record<
      UnidadNegocioCodigo,
      { unidadNombre: string; items: CartItem[]; subtotalUnidad: number }
    >
  );

  const unitEntries = Object.entries(grouped) as Array<
    [
      UnidadNegocioCodigo,
      { unidadNombre: string; items: CartItem[]; subtotalUnidad: number },
    ]
  >;

  const totalUnitsCombined = unitEntries.length;
  const totalQty = items.reduce((acc, it) => acc + it.cantidad, 0);

  return (
    <section className="rounded-3xl border border-stone-200/90 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-900">
            <Layers className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-stone-900">
              1. Pedido Unificado ({totalQty} {totalQty === 1 ? "ítem" : "ítems"})
            </h2>
            <p className="text-xs font-medium text-stone-600">
              {totalUnitsCombined > 1
                ? `Combinando ${totalUnitsCombined} unidades en 1 solo envío`
                : "Podés sumar ítems de las otras unidades cuando quieras"}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClearCart}
          className="shrink-0 cursor-pointer rounded-xl border border-stone-200 px-2.5 py-1.5 text-xs font-bold text-stone-700 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-800"
        >
          Vaciar
        </button>
      </div>

      <div className="space-y-3">
        {unitEntries.map(([unitCode, group]) => {
          const style = UNIT_STYLES[unitCode];
          return (
            <div
              key={unitCode}
              className={`overflow-hidden rounded-2xl border border-stone-200 border-l-4 bg-stone-50/70 ${style.borderLeft}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-white px-3 py-2">
                <span
                  className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${style.badge}`}
                >
                  {group.unidadNombre}
                </span>
                <span className="font-mono text-xs font-bold text-stone-800 tabular-nums">
                  Subtotal: {formatARS(group.subtotalUnidad)}
                </span>
              </div>

              <div className="divide-y divide-stone-200/80">
                {group.items.map((item) => (
                  <div
                    key={`${unitCode}-${item.producto.id}`}
                    className="flex items-center justify-between gap-2 px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-stone-900">
                        {item.producto.nombre}
                      </p>
                      <p className="font-mono text-xs text-stone-600 tabular-nums">
                        {formatARS(item.producto.precio_base)} c/u ·{" "}
                        <strong className="text-stone-950">
                          {formatARS(item.producto.precio_base * item.cantidad)}
                        </strong>
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={`Restar ${item.producto.nombre}`}
                        onClick={() => onUpdateQty(item.producto.id, unitCode, -1)}
                        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-stone-300 bg-white text-stone-800 transition-colors hover:bg-stone-100 active:scale-95"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <span className="w-5 text-center font-mono text-sm font-extrabold text-stone-950 tabular-nums">
                        {item.cantidad}
                      </span>
                      <button
                        type="button"
                        aria-label={`Sumar ${item.producto.nombre}`}
                        onClick={() => onUpdateQty(item.producto.id, unitCode, 1)}
                        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl bg-stone-900 text-white transition-colors hover:bg-stone-800 active:scale-95"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Eliminar ${item.producto.nombre}`}
                        onClick={() => onRemoveItem(item.producto.id, unitCode)}
                        className="ml-0.5 flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl text-stone-600 transition-colors hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
