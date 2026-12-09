'use client';
import { formatVes } from '@/lib/currency';

import React from 'react';
import {
  ShieldCheck,
  Loader2,
  RefreshCw,
  ExternalLink,
  ArrowLeft,
  X,
  Wallet,
} from 'lucide-react';

export interface LayawayPhaseSession {
  sessionId: string;
  paymentUrl: string;
  paymentQr?: string;
  amountUsd: number;
  createdAt: number;
}

interface Props {
  storeName: string;
  productName: string;
  fullTotalUSD: number;
  splitMode: 'deposit_35' | 'full_100';
  setSplitMode: (mode: 'deposit_35' | 'full_100') => void;
  depositTotalUSD: number;
  depositRemainingUSD: number;
  storeSubtotalUSD: number;
  auraFeeUSD: number;
  payNowUSD: number;
  payNowVES: number;
  remainingBalanceUSD: number;
  remainingBalanceVES: number;
  userWalletCredit: number;
  useWallet: boolean;
  setUseWallet: (use: boolean) => void;
  walletDiscountUSD: number;
  spidiLoading: boolean;
  spidiSession: LayawayPhaseSession | null;
  onCreateSpidiSplitPayment: () => void;
  onCheckSpidiStatusManual: () => void;
  onBackToOptions: () => void;
  onCancelOrder: () => void;
  isSubmitting: boolean;
  playTap: () => void;
}

export default function StepLayawayPayment({
  storeName,
  productName,
  fullTotalUSD,
  splitMode,
  setSplitMode,
  depositTotalUSD,
  depositRemainingUSD,
  storeSubtotalUSD,
  auraFeeUSD,
  payNowUSD,
  payNowVES,
  remainingBalanceUSD,
  remainingBalanceVES,
  userWalletCredit,
  useWallet,
  setUseWallet,
  walletDiscountUSD,
  spidiLoading,
  spidiSession,
  onCreateSpidiSplitPayment,
  onCheckSpidiStatusManual,
  onBackToOptions,
  onCancelOrder,
  isSubmitting,
  playTap,
}: Props) {
  const walletRemainingAfter = Math.max(0, Number((userWalletCredit - walletDiscountUSD).toFixed(2)));
  const sessionAmountMismatch = Boolean(
    spidiSession && Math.abs(Number(spidiSession.amountUsd || 0) - payNowUSD) >= 0.01
  );

  return (
    <div className="aura-step">
      <div className="aura-step__heading">
        <div className="aura-step__kicker">
          <ShieldCheck size={13} />
          <span>Pago único seguro · SPIDI</span>
        </div>
        <h3 className="aura-step__title">
          {splitMode === 'full_100' ? 'Compra total' : 'Apartado por 7 días'}
        </h3>
        <p className="aura-step__subtitle">
          {productName} · {storeName}
        </p>
      </div>

      {/* Selector de modalidad: Apartado vs Pago total */}
      <div className="aura-sheet-actions aura-sheet-actions--row">
        <button
          type="button"
          disabled={spidiLoading}
          onClick={() => {
            playTap();
            setSplitMode('deposit_35');
          }}
          className={`aura-option-card ${
            splitMode === 'deposit_35' ? 'aura-option-card--selected' : ''
          }`}
          style={{ flex: 1, padding: '12px' }}
        >
          <span className="aura-option-card__title" style={{ fontSize: '0.88rem' }}>
            Apartado 7 días
          </span>
          <span className="aura-option-card__price-main" style={{ fontSize: '1rem', marginTop: 4 }}>
            ${depositTotalUSD.toFixed(2)}
          </span>
          <span className="aura-option-card__price-sub">
            Restan ${depositRemainingUSD.toFixed(2)} al retirar
          </span>
        </button>

        <button
          type="button"
          disabled={spidiLoading}
          onClick={() => {
            playTap();
            setSplitMode('full_100');
          }}
          className={`aura-option-card ${
            splitMode === 'full_100' ? 'aura-option-card--selected' : ''
          }`}
          style={{ flex: 1, padding: '12px' }}
        >
          <span className="aura-option-card__title" style={{ fontSize: '0.88rem' }}>
            Pago total
          </span>
          <span className="aura-option-card__price-main" style={{ fontSize: '1rem', marginTop: 4 }}>
            ${fullTotalUSD.toFixed(2)}
          </span>
          <span className="aura-option-card__price-sub">$0 al retirar en tienda</span>
        </button>
      </div>

      {/* Billetera Aura disponible */}
      {userWalletCredit > 0 && (
        <div
          className="aura-box"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            padding: '10px 12px',
          }}
        >
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              cursor: 'pointer',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.84rem' }}>
              <input
                type="checkbox"
                checked={useWallet}
                disabled={spidiLoading}
                onChange={(e) => {
                  playTap();
                  setUseWallet(e.target.checked);
                }}
              />
              <Wallet size={15} />
              <span>
                Usar Billetera Aura (<strong>${userWalletCredit.toFixed(2)}</strong> disponible)
              </span>
            </span>
            {useWallet && walletDiscountUSD > 0 && (
              <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#059669' }}>
                -${walletDiscountUSD.toFixed(2)}
              </span>
            )}
          </label>

          {useWallet && walletDiscountUSD > 0 && (
            <span style={{ fontSize: '0.75rem', opacity: 0.78 }}>
              Se aplican ${walletDiscountUSD.toFixed(2)} USD sobre la tarifa de servicio
              {walletRemainingAfter > 0
                ? `; conservas $${walletRemainingAfter.toFixed(2)} USD en tu billetera.`
                : '.'}
            </span>
          )}
        </div>
      )}

      {/* Resumen transparente con desglose de tienda + tarifa Aura */}
      <div className="aura-receipt">
        <div className="aura-receipt__row">
          <span className="aura-receipt__label">
            {splitMode === 'full_100' ? 'Producto (100% tienda)' : 'Abono a tienda (apartado)'}
          </span>
          <span className="aura-receipt__val">${storeSubtotalUSD.toFixed(2)} USD</span>
        </div>

        {auraFeeUSD > 0 && (
          <div className="aura-receipt__row">
            <span className="aura-receipt__label">Servicio de apartado seguro Aura</span>
            <span className="aura-receipt__val">${auraFeeUSD.toFixed(2)} USD</span>
          </div>
        )}

        {useWallet && walletDiscountUSD > 0 && (
          <div className="aura-receipt__row">
            <span className="aura-receipt__label">Descuento Billetera Aura</span>
            <span className="aura-receipt__val aura-receipt__val--emerald">
              -${walletDiscountUSD.toFixed(2)} USD
            </span>
          </div>
        )}

        <div className="aura-receipt__row">
          <span className="aura-receipt__label">Total a pagar ahora</span>
          <span className="aura-receipt__val aura-receipt__val--indigo">
            ${payNowUSD.toFixed(2)} USD ({formatVes(payNowVES)})
          </span>
        </div>

        <div className="aura-receipt__row aura-receipt__row--total">
          <span>Saldo al retirar (7 días)</span>
          <span>
            {remainingBalanceUSD > 0
              ? `${remainingBalanceUSD.toFixed(2)} USD (${formatVes(remainingBalanceVES)})`
              : '$0.00 (Pagado completo)'}
          </span>
        </div>
      </div>

      {/* Botón único SPIDI o enlace/QR activo */}
      {!spidiSession || sessionAmountMismatch ? (
        <button
          type="button"
          disabled={spidiLoading}
          onClick={onCreateSpidiSplitPayment}
          className="aura-sheet-btn aura-sheet-btn--primary"
        >
          {spidiLoading ? (
            <>
              <Loader2 size={16} className="ui-spin" />
              <span>Generando pago seguro...</span>
            </>
          ) : (
            <>
              <ShieldCheck size={16} />
              <span>
                {sessionAmountMismatch
                  ? `Actualizar pago SPIDI ($${payNowUSD.toFixed(2)} USD)`
                  : `Pagar $${payNowUSD.toFixed(2)} USD con SPIDI`}
              </span>
            </>
          )}
        </button>
      ) : (
        <div
          className="aura-box"
          style={{ display: 'flex', flexDirection: 'column', gap: '12px', alignItems: 'center' }}
        >
          {spidiSession.paymentQr && (
            <img
              src={spidiSession.paymentQr}
              alt="Código QR de pago SPIDI"
              style={{ width: 168, height: 168, borderRadius: 10, background: '#fff', padding: 6 }}
            />
          )}

          <p className="aura-step__subtitle" style={{ textAlign: 'center', margin: 0 }}>
            Completa tu pago en SPIDI (Pago Móvil, Débito Inmediato o Cripto). Tu reserva se activará automáticamente al confirmar.
          </p>

          <a
            href={spidiSession.paymentUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => playTap()}
            className="aura-sheet-btn aura-sheet-btn--primary"
            style={{ width: '100%', textDecoration: 'none' }}
          >
            <ExternalLink size={15} />
            <span>
              Abrir pasarela SPIDI (${Number(spidiSession.amountUsd || payNowUSD).toFixed(2)})
            </span>
          </a>

          <button
            type="button"
            disabled={spidiLoading}
            onClick={onCheckSpidiStatusManual}
            className="aura-sheet-btn aura-sheet-btn--secondary"
            style={{ width: '100%' }}
          >
            {spidiLoading ? <Loader2 size={14} className="ui-spin" /> : <RefreshCw size={14} />}
            <span>Ya pagué · Verificar confirmación</span>
          </button>
        </div>
      )}

      <div className="aura-sheet-actions aura-sheet-actions--row">
        <button
          type="button"
          onClick={() => {
            playTap();
            onBackToOptions();
          }}
          className="aura-sheet-btn aura-sheet-btn--secondary"
        >
          <ArrowLeft size={14} />
          <span>Cambiar opción</span>
        </button>
        <button
          type="button"
          disabled={isSubmitting}
          onClick={onCancelOrder}
          className="aura-sheet-btn aura-sheet-btn--danger"
        >
          <X size={14} />
          <span>Cancelar</span>
        </button>
      </div>
    </div>
  );
}
