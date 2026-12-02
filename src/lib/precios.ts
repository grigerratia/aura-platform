// Cálculo unificado de precios y descuentos (evita aplicar doble descuento sobre store_products.price)
import { Product } from '@/types';

export interface ResumenPrecioProducto {
  precioActualUsd: number;
  precioOriginalUsd: number;
  porcentajeDescuento: number;
  tieneDescuento: boolean;
}

export function calcularPrecioProducto(producto: Product): ResumenPrecioProducto {
  const precioBase = Number(producto.price || 0);
  const precioRegular = Number(producto.regular_price_usd || precioBase);
  const precioAura =
    producto.aura_price_usd !== null && producto.aura_price_usd !== undefined
      ? Number(producto.aura_price_usd)
      : null;
  const precioOferta =
    typeof producto.sale_price === 'number' && producto.sale_price > 0
      ? producto.sale_price
      : null;
  const porcentajeBd = Number(producto.discount_percent ?? producto.discount_percentage ?? 0);

  let precioActualUsd = precioBase;
  let precioOriginalUsd = precioRegular;

  if (precioAura !== null && precioAura > 0 && precioAura < precioRegular) {
    // Ya trae el precio final rebajado en aura_price_usd
    precioActualUsd = precioAura;
    precioOriginalUsd = precioRegular;
  } else if (precioOferta !== null && precioOferta < precioRegular) {
    precioActualUsd = precioOferta;
    precioOriginalUsd = precioRegular;
  } else if (precioBase > 0 && precioBase < precioRegular) {
    // store_products.price ya fue guardado con el descuento aplicado
    precioActualUsd = precioBase;
    precioOriginalUsd = precioRegular;
  } else if (porcentajeBd > 0 && precioBase > 0) {
    // Compatibilidad con registros antiguos donde price aún era el precio sin descontar
    precioActualUsd = Number((precioBase * (1 - porcentajeBd / 100)).toFixed(2));
    precioOriginalUsd = precioBase;
  } else if (precioAura !== null && precioAura > 0) {
    precioActualUsd = precioAura;
  }

  const tieneDescuento =
    precioOriginalUsd > precioActualUsd ||
    porcentajeBd > 0 ||
    Boolean(producto.is_clearance);

  const porcentajeDescuento =
    porcentajeBd > 0
      ? Math.round(porcentajeBd)
      : precioOriginalUsd > precioActualUsd
      ? Math.round(((precioOriginalUsd - precioActualUsd) / precioOriginalUsd) * 100)
      : 0;

  return {
    precioActualUsd,
    precioOriginalUsd,
    porcentajeDescuento,
    tieneDescuento,
  };
}
