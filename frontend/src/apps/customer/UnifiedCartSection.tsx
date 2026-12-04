import { Layers, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import type { CartItem, UnidadNegocioCodigo } from "../../types/domain";
import { formatARS } from "../../lib/api";

interface Props {
  items: CartItem[];
  onUpdateQty: (productoId: string, unidadCodigo: UnidadNegocioCodigo, delta: number) => void;
  onRemoveItem: (productoId: string, unidadCodigo: UnidadNegocioCodigo) => void;
  onClearCart: () => void;
}

const UNIT_BADGE_STYLES: Record<UnidadNegocioCodigo, string> = {
  SHOP_SHELL: "bg-amber-100 text-red-800 border-amber-300",
  PANADERIA_PASTELERIA: "bg-orange-100 text-orange-900 border-orange-300",
  RESTOBAR: "bg-stone-900 text-amber-300 border-stone-800",
};

export function UnifiedCartSection({
  items,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
}: Props) {
  if (items.length === 0) {
    return (
      <section className="rounded-3xl border border-dashed border-stone-300 bg-white/80 p-6 text-center">
        <ShoppingBag className="mx-auto h-8 w-8 text-stone-400" />
        <h3 className="mt-2 font-display text-base font-bold text-stone-900">
          Tu carrito unificado está vacío
        </h3>
        <p className="mt-1 text-xs text-stone-500">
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
    <section className="rounded-3xl border border-stone-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
            <Layers className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-stone-900">
              Pedido Unificado ({totalQty} {totalQty === 1 ? "ítem" : "ítems"})
            </h2>
            <p className="text-[11px] font-medium text-stone-500">
              {totalUnitsCombined > 1
                ? `Combinando ${totalUnitsCombined} unidades en 1 solo envío`
                : "Podés sumar ítems de las otras unidades cuando quieras"}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClearCart}
          className="rounded-lg px-2 py-1 text-xs font-semibold text-stone-500 transition hover:bg-red-50 hover:text-red-700"
        >
          Vaciar
        </button>
      </div>

      <div className="space-y-3">
        {unitEntries.map(([unitCode, group]) => (
          <div
            key={unitCode}
            className="overflow-hidden rounded-2xl border border-stone-200 bg-stone-50/70"
          >
            <div className="flex items-center justify-between border-b border-stone-200 bg-white px-3 py-2">
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                  UNIT_BADGE_STYLES[unitCode]
                }`}
              >
                {group.unidadNombre}
              </span>
              <span className="font-mono text-xs font-semibold text-stone-700">
                Subtotal: {formatARS(group.subtotalUnidad)}
              </span>
            </div>

            <div className="divide-y divide-stone-200/70">
              {group.items.map((item) => (
                <div
                  key={`${unitCode}-${item.producto.id}`}
                  className="flex items-center justify-between gap-2 px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-stone-900">
                      {item.producto.nombre}
                    </p>
                    <p className="font-mono text-xs text-stone-500">
                      {formatARS(item.producto.precio_base)} c/u •{" "}
                      <strong className="text-stone-800">
                        {formatARS(item.producto.precio_base * item.cantidad)}
                      </strong>
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={`Restar ${item.producto.nombre}`}
                      onClick={() => onUpdateQty(item.producto.id, unitCode, -1)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-300 bg-white text-stone-700 active:scale-95"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-5 text-center font-mono text-sm font-bold">
                      {item.cantidad}
                    </span>
                    <button
                      type="button"
                      aria-label={`Sumar ${item.producto.nombre}`}
                      onClick={() => onUpdateQty(item.producto.id, unitCode, 1)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-stone-900 text-white active:scale-95"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Eliminar ${item.producto.nombre}`}
                      onClick={() => onRemoveItem(item.producto.id, unitCode)}
                      className="ml-0.5 flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
