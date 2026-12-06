'use client';

import { Product } from '@/types';
import { calculateSplitPayment } from '@/lib/monetization';
import { ShieldCheck, Sparkles, CheckCircle2, ArrowRight, Lock } from 'lucide-react';

interface Props {
  product: Product;
  tasa: number;
}

export default function SplitPaymentBreakdownCard({ product, tasa }: Props) {
  const split = calculateSplitPayment(product);

  if (!split.hasSplitPayment) {
    // Si no requiere split payment (reserva simple sin fee)
    return (
      <div className="bg-white border border-[#2f3740]/10 rounded-2xl p-4 text-xs space-y-2 text-[#2f3740]">
        <div className="flex items-center justify-between">
          <span className="font-bold text-[#6c7682] uppercase tracking-wider text-[10px]">
            Modalidad de Pago
          </span>
          <span className="text-[10px] font-black uppercase text-[#1b7369] bg-emerald-950/60 px-2.5 py-0.5 rounded-xl border border-emerald-800/40">
            Reserva 100% Gratuita
          </span>
        </div>
        <div className="flex items-baseline justify-between pt-1">
          <span className="text-[#6c7682] text-xs">Total a pagar en caja física:</span>
          <div className="text-right">
            <span className="text-lg font-black text-[#2f3740]">${split.auraPriceUSD.toFixed(2)} USD</span>
            <span className="block text-[11px] font-bold text-[#1b7369]">
              ≈ Bs. {(split.auraPriceUSD * tasa).toLocaleString('es-VE', { minimumFractionDigits: 2 })}
            </span>
          </div>
        </div>
      </div>
    );
  }

  const feeVES = (split.unlockFeeUSD * tasa).toLocaleString('es-VE', { minimumFractionDigits: 2 });
  const balanceVES = (split.storePayBalanceUSD * tasa).toLocaleString('es-VE', { minimumFractionDigits: 2 });

  return (
    <div className="bg-white text-[#2f3740] rounded-3xl p-5 border border-[#2f3740]/10 shadow-sm relative overflow-hidden space-y-4">
      {/* Glow de fondo */}
      <div className="absolute top-0 right-0 w-36 h-36 hidden pointer-events-none" />

      {/* Cabecera de la Ecuación */}
      <div className="flex items-center justify-between border-b border-[#2f3740]/10 pb-3">
        <div>
          <span className="text-[10px] font-black uppercase tracking-widest text-[#1b7369] block mb-0.5">
            Ecuación de Ahorro Aura
          </span>
          <div className="flex items-center gap-2">
            {split.regularPriceUSD > split.auraPriceUSD && (
              <span className="text-xs text-slate-500 line-through">
                ${split.regularPriceUSD.toFixed(2)}
              </span>
            )}
            <span className="text-2xl font-black text-[#2f3740]">
              ${split.auraPriceUSD.toFixed(2)} <span className="text-xs text-[#6c7682] font-bold">USD</span>
            </span>
            {split.discountPercentage > 0 && (
              <span className="text-[10px] font-black bg-rose-600 text-[#2f3740] px-2 py-0.5 rounded-xl uppercase">
                {split.discountPercentage}% OFF
              </span>
            )}
          </div>
        </div>

        <span className="text-[11px] font-bold text-[#1b7369] bg-emerald-950/60 px-2.5 py-1 rounded-xl border border-emerald-800/40 flex items-center gap-1">
          <Sparkles size={12} /> Split 5% - 95%
        </span>
      </div>

      {/* LOS DOS PASOS TRANSPARENTES */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        
        {/* PASO 1: DESBLOQUEO HOY EN AURA */}
        <div className="bg-[#f7f6f2] p-3.5 rounded-2xl border border-[#2f3740]/10 space-y-1">
          <div className="flex items-center justify-between text-[#1b7369] font-black text-[11px] uppercase tracking-wider">
            <span>Paso 1: Desbloqueo Hoy</span>
            <Lock size={12} />
          </div>
          <div className="text-xl font-black text-[#2f3740]">
            ${split.unlockFeeUSD.toFixed(2)} USD
          </div>
          <span className="text-[10px] text-[#1b7369] block font-bold">
            Bs. {feeVES} (Pago Móvil / Saldo)
          </span>
          <p className="text-[10px] text-[#6c7682] pt-1 leading-snug">
            Protegido con <strong>Garantía de Billetera Aura</strong>: si vas a la tienda y no te sirve, se reembolsa a tu saldo.
          </p>
        </div>

        {/* PASO 2: A PAGAR EN LA TIENDA FÍSICA */}
        <div className="bg-[#f7f6f2] p-3.5 rounded-2xl border border-[#2f3740]/10 space-y-1">
          <div className="flex items-center justify-between text-[#4c5662] font-black text-[11px] uppercase tracking-wider">
            <span>Paso 2: Al Retirar en Tienda</span>
            <ArrowRight size={12} />
          </div>
          <div className="text-xl font-black text-[#2f3740]">
            ${split.storePayBalanceUSD.toFixed(2)} USD
          </div>
          <span className="text-[10px] text-[#6c7682] block font-bold">
            Bs. {balanceVES} (En caja física)
          </span>
          <p className="text-[10px] text-[#6c7682] pt-1 leading-snug">
            Pagas directo en el local con Punto de Venta, Efectivo, Pago Móvil o Cashea.
          </p>
        </div>

      </div>

      {/* PIE CON GARANTÍA DE BILLETERA */}
      <div className="pt-1 flex items-center gap-2 text-[11px] text-[#6c7682]">
        <ShieldCheck size={16} className="text-[#1b7369] shrink-0" />
        <span>Sin riesgo: Tu anticipo está respaldado al 100% por Aura Cumaná.</span>
      </div>
    </div>
  );
}
