'use client';

import React from 'react';
import {
  Sparkles,
  Store as StoreIcon,
  CheckCircle2,
  Copy,
  Loader2,
  RefreshCw,
  ExternalLink,
  Smartphone,
  ArrowRight,
  X,
} from 'lucide-react';
import { useFeedback } from '@/components/ui/FeedbackProvider';

export interface LayawayPhaseSession {
  sessionId: string;
  paymentUrl: string;
  paymentQr?: string;
  amountUsd: number;
  createdAt: number;
}

interface Props {
  storeName: string;
  storePhoneClean: string;
  layawaySubStep: 1 | 2;
  setLayawaySubStep: (step: 1 | 2) => void;
  onBackToOptions: () => void;
  auraUnlockFeeUSD: number;
  auraUnlockFeeVES: number;
  deposit30USD: number;
  storeFullUSD: number;
  storeAmountUSD: number;
  storeAmountVES: number;
  storeMode: 'deposit_30' | 'full_95';
  setStoreMode: (mode: 'deposit_30' | 'full_95') => void;
  spidiLoading: boolean;
  spidiSession: LayawayPhaseSession | null;
  spidiPaid: boolean;
  spidiBankRef: string;
  showManualAuraPay: boolean;
  setShowManualAuraPay: (v: boolean) => void;
  pagoMovilAuraRef: string;
  setPagoMovilAuraRef: (v: string) => void;
  copiedAuraBankData: boolean;
  onCopyAuraBankData: () => void;
  payAuraWithWallet: boolean;
  setPayAuraWithWallet: (v: boolean) => void;
  userWalletCredit: number;
  onCreateSpidiPayment: () => void;
  onCheckSpidiStatusManual: () => void;
  spidiStoreLoading: boolean;
  spidiStoreSession: LayawayPhaseSession | null;
  spidiStorePaid: boolean;
  spidiStoreBankRef: string;
  showManualStorePay: boolean;
  setShowManualStorePay: (v: boolean) => void;
  pagoMovilRef: string;
  setPagoMovilRef: (v: string) => void;
  copiedBankData: boolean;
  onCopyBankData: () => void;
  onCreateSpidiStorePayment: () => void;
  onCheckSpidiStoreStatusManual: () => void;
  onConfirmApartado: (e: React.FormEvent) => void;
  onCancelOrder: () => void;
  isSubmitting: boolean;
  isAuraFeePaidInRes: boolean;
  playTap: () => void;
}

function BankDataGrid({
  title,
  phone,
  rif,
  amountVes,
  copied,
  onCopy,
  accent,
}: {
  title: string;
  phone: string;
  rif: string;
  amountVes: number;
  copied: boolean;
  onCopy: () => void;
  accent: 'emerald' | 'indigo';
}) {
  return (
    <div className="aura-bank-grid">
      <div className="aura-bank-grid__top">
        <span>{title}</span>
        <button
          type="button"
          onClick={onCopy}
          className={`aura-copy-btn ${accent === 'indigo' ? 'aura-copy-btn--indigo' : ''}`}
        >
          <Copy size={12} />
          <span>{copied ? 'Copiado' : 'Copiar'}</span>
        </button>
      </div>
      <div className="aura-bank-fields">
        <div>
          <span className="aura-bank-field__label">Banco</span>
          <span className="aura-bank-field__val">0102 BDV</span>
        </div>
        <div>
          <span className="aura-bank-field__label">Teléfono</span>
          <span className="aura-bank-field__val">{phone}</span>
        </div>
        <div>
          <span className="aura-bank-field__label">RIF</span>
          <span className="aura-bank-field__val">{rif}</span>
        </div>
        <div>
          <span className="aura-bank-field__label">Monto</span>
          <span
            className={`aura-bank-field__val ${
              accent === 'indigo' ? 'aura-bank-field__val--indigo' : 'aura-bank-field__val--accent'
            }`}
          >
            Bs. {amountVes.toLocaleString('es-VE')}
          </span>
        </div>
      </div>
    </div>
  );
}

export default function StepLayawayPayment({
  storeName,
  storePhoneClean,
  layawaySubStep,
  setLayawaySubStep,
  onBackToOptions,
  auraUnlockFeeUSD,
  auraUnlockFeeVES,
  deposit30USD,
  storeFullUSD,
  storeAmountUSD,
  storeAmountVES,
  storeMode,
  setStoreMode,
  spidiLoading,
  spidiSession,
  spidiPaid,
  spidiBankRef,
  showManualAuraPay,
  setShowManualAuraPay,
  pagoMovilAuraRef,
  setPagoMovilAuraRef,
  copiedAuraBankData,
  onCopyAuraBankData,
  payAuraWithWallet,
  setPayAuraWithWallet,
  userWalletCredit,
  onCreateSpidiPayment,
  onCheckSpidiStatusManual,
  spidiStoreLoading,
  spidiStoreSession,
  spidiStorePaid,
  spidiStoreBankRef,
  showManualStorePay,
  setShowManualStorePay,
  pagoMovilRef,
  setPagoMovilRef,
  copiedBankData,
  onCopyBankData,
  onCreateSpidiStorePayment,
  onCheckSpidiStoreStatusManual,
  onConfirmApartado,
  onCancelOrder,
  isSubmitting,
  isAuraFeePaidInRes,
  playTap,
}: Props) {
  const { toast } = useFeedback();

  const canAdvanceStep2 = spidiPaid || payAuraWithWallet || Boolean(pagoMovilAuraRef.trim());
  const canConfirmStore = spidiStorePaid || Boolean(pagoMovilRef.trim());

  return (
    <div className="aura-step">
      {/* Encabezado compacto */}
      <div className="aura-layaway-head">
        <div>
          <span className="aura-layaway-head__eyebrow">Apartado · 7 días</span>
          <h3 className="aura-layaway-head__title">Completar apartado</h3>
        </div>
        <button
          type="button"
          onClick={() => {
            if (layawaySubStep === 2) setLayawaySubStep(1);
            else onBackToOptions();
          }}
          className="aura-link-btn"
        >
          {layawaySubStep === 2 ? '← Paso 1' : '← Opciones'}
        </button>
      </div>

      {/* Stepper 2 pasos */}
      <div className="aura-stepper">
        <button
          type="button"
          onClick={() => setLayawaySubStep(1)}
          className={`aura-stepper__tab ${
            layawaySubStep === 1 ? 'aura-stepper__tab--active' : ''
          }`}
        >
          <span className="aura-stepper__num aura-stepper__num--emerald">
            Paso 1 {spidiPaid ? '✓' : ''}
          </span>
          <span className="aura-stepper__label">Desbloqueo Aura</span>
          <span className="aura-stepper__amount">${auraUnlockFeeUSD.toFixed(2)} USD</span>
        </button>

        <button
          type="button"
          disabled={!canAdvanceStep2}
          onClick={() => {
            if (canAdvanceStep2) setLayawaySubStep(2);
          }}
          className={`aura-stepper__tab ${
            layawaySubStep === 2 ? 'aura-stepper__tab--active' : ''
          }`}
        >
          <span className="aura-stepper__num aura-stepper__num--indigo">
            Paso 2 {spidiStorePaid ? '✓' : ''}
          </span>
          <span className="aura-stepper__label">Pago a tienda</span>
          <span className="aura-stepper__amount">${storeAmountUSD.toFixed(2)} USD</span>
        </button>
      </div>

      {/* ================= SUB-PASO 1: 5% DESBLOQUEO AURA ================= */}
      {layawaySubStep === 1 && (
        <div className="aura-step">
          <div className="aura-pay-card">
            <div className="aura-pay-card__head">
              <span className="aura-pay-card__title">
                <Sparkles size={15} className="aura-receipt__val--emerald" />
                Desbloqueo Aura (5%)
              </span>
              <div className="aura-pay-card__amount">
                <span className="aura-pay-card__usd">${auraUnlockFeeUSD.toFixed(2)} USD</span>
                <span className="aura-pay-card__ves">
                  Bs. {auraUnlockFeeVES.toLocaleString('es-VE')}
                </span>
              </div>
            </div>

            {spidiPaid ? (
              <div className="aura-receipt">
                <div className="aura-receipt__row">
                  <span className="aura-paid-chip__left aura-receipt__val--emerald">
                    <CheckCircle2 size={15} />
                    Aprobado por SPIDI
                  </span>
                  <span className="aura-paid-chip__ref">#{spidiBankRef}</span>
                </div>
                <div className="aura-receipt__row">
                  <span className="aura-receipt__label">Monto</span>
                  <span className="aura-receipt__val">
                    Bs. {auraUnlockFeeVES.toLocaleString('es-VE')}
                  </span>
                </div>
              </div>
            ) : spidiSession ? (
              <div className="aura-spidi-box">
                {spidiSession.paymentQr && (
                  <div className="aura-spidi-qr-wrap">
                    <div className="aura-spidi-qr-frame">
                      <img
                        src={spidiSession.paymentQr}
                        alt="QR SPIDI"
                        className="aura-spidi-qr-img"
                      />
                    </div>
                    <span className="aura-spidi-qr-hint">Escanea desde tu app bancaria</span>
                  </div>
                )}

                <BankDataGrid
                  title="Pago Móvil Aura"
                  phone="04140857379"
                  rif="J-50348291-0"
                  amountVes={auraUnlockFeeVES}
                  copied={copiedAuraBankData}
                  onCopy={onCopyAuraBankData}
                  accent="emerald"
                />

                <div className="aura-spidi-wait">
                  <Loader2 size={13} className="aura-spin" />
                  <span>Esperando confirmación bancaria...</span>
                </div>

                <div className="aura-sheet-actions">
                  <button
                    type="button"
                    onClick={onCheckSpidiStatusManual}
                    disabled={spidiLoading}
                    className="aura-sheet-btn aura-sheet-btn--secondary"
                  >
                    <RefreshCw size={13} className={spidiLoading ? 'aura-spin' : ''} />
                    <span>Comprobar pago</span>
                  </button>

                  {spidiSession.paymentUrl && (
                    <a
                      href={spidiSession.paymentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="aura-sheet-btn aura-sheet-btn--secondary"
                    >
                      <ExternalLink size={13} />
                      <span>Abrir pasarela SPIDI</span>
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={onCreateSpidiPayment}
                disabled={spidiLoading}
                className="aura-sheet-btn aura-sheet-btn--primary"
              >
                {spidiLoading ? <Loader2 size={15} className="aura-spin" /> : <Smartphone size={15} />}
                <span>{spidiLoading ? 'Conectando SPIDI...' : 'Pagar con SPIDI'}</span>
              </button>
            )}

            {!spidiPaid && userWalletCredit >= auraUnlockFeeUSD && (
              <label className="aura-wallet-check">
                <input
                  type="checkbox"
                  checked={payAuraWithWallet}
                  onChange={(e) => setPayAuraWithWallet(e.target.checked)}
                />
                <span>Usar Billetera Aura (${userWalletCredit.toFixed(2)} disp.)</span>
              </label>
            )}

            {!spidiPaid && !payAuraWithWallet && (
              <div className="aura-manual-wrap">
                <button
                  type="button"
                  onClick={() => setShowManualAuraPay(!showManualAuraPay)}
                  className="aura-manual-toggle"
                >
                  {showManualAuraPay ? 'Ocultar pago manual' : 'Transferencia manual'}
                </button>

                {showManualAuraPay && (
                  <div className="aura-manual-panel">
                    <BankDataGrid
                      title="Pago Móvil Aura"
                      phone="04140857379"
                      rif="J-50348291-0"
                      amountVes={auraUnlockFeeVES}
                      copied={copiedAuraBankData}
                      onCopy={onCopyAuraBankData}
                      accent="emerald"
                    />
                    <input
                      type="text"
                      placeholder="Nº de referencia (últimos 4-6 dígitos)"
                      value={pagoMovilAuraRef}
                      onChange={(e) => setPagoMovilAuraRef(e.target.value)}
                      className="aura-input"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {(canAdvanceStep2 || showManualAuraPay || !spidiSession) && (
            <button
              type="button"
              disabled={!canAdvanceStep2}
              onClick={() => {
                if (!canAdvanceStep2) {
                  toast.info('Completa el arancel con SPIDI, tu Billetera o referencia.');
                  return;
                }
                playTap();
                setLayawaySubStep(2);
              }}
              className="aura-sheet-btn aura-sheet-btn--primary"
            >
              <span>Continuar al Paso 2</span>
              <ArrowRight size={15} />
            </button>
          )}
        </div>
      )}

      {/* ================= SUB-PASO 2: ABONO A LA TIENDA ================= */}
      {layawaySubStep === 2 && (
        <form onSubmit={onConfirmApartado} className="aura-step">
          {canAdvanceStep2 && (
            <div className="aura-paid-chip">
              <span className="aura-paid-chip__left">
                <CheckCircle2 size={14} />
                Paso 1 listo
              </span>
              <span className="aura-paid-chip__ref">
                {spidiBankRef
                  ? `Ref #${spidiBankRef}`
                  : payAuraWithWallet
                  ? 'Billetera'
                  : `Ref #${pagoMovilAuraRef}`}
              </span>
            </div>
          )}

          <div className="aura-pay-card aura-pay-card--indigo">
            <div className="aura-pay-card__head">
              <span className="aura-pay-card__title">
                <StoreIcon size={15} className="aura-receipt__val--indigo" />
                {storeName}
              </span>
              <div className="aura-pay-card__amount">
                <span className="aura-pay-card__usd">${storeAmountUSD.toFixed(2)} USD</span>
                <span className="aura-pay-card__ves">
                  Bs. {storeAmountVES.toLocaleString('es-VE')}
                </span>
              </div>
            </div>

            {!spidiStorePaid && !spidiStoreSession && (
              <div className="aura-mode-switch">
                <button
                  type="button"
                  onClick={() => setStoreMode('deposit_30')}
                  className={`aura-mode-switch__btn ${
                    storeMode === 'deposit_30' ? 'aura-mode-switch__btn--active' : ''
                  }`}
                >
                  <span className="aura-mode-switch__title">Inicial (30%)</span>
                  <span className="aura-mode-switch__sub">${deposit30USD.toFixed(2)} USD</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStoreMode('full_95')}
                  className={`aura-mode-switch__btn ${
                    storeMode === 'full_95' ? 'aura-mode-switch__btn--active' : ''
                  }`}
                >
                  <span className="aura-mode-switch__title">Total (95%)</span>
                  <span className="aura-mode-switch__sub">${storeFullUSD.toFixed(2)} USD</span>
                </button>
              </div>
            )}

            <p className="aura-pay-card__desc">
              {storeMode === 'full_95'
                ? 'Pagas el saldo completo ahora y solo retiras dentro de 7 días.'
                : 'Pagas el inicial para apartar y el resto en caja al retirar (7 días).'}
            </p>

            {spidiStorePaid ? (
              <div className="aura-receipt">
                <div className="aura-receipt__row">
                  <span className="aura-paid-chip__left aura-receipt__val--indigo">
                    <CheckCircle2 size={15} />
                    Abono confirmado
                  </span>
                  <span className="aura-paid-chip__ref">#{spidiStoreBankRef}</span>
                </div>
              </div>
            ) : spidiStoreSession ? (
              <div className="aura-spidi-box">
                {spidiStoreSession.paymentQr && (
                  <div className="aura-spidi-qr-wrap">
                    <div className="aura-spidi-qr-frame">
                      <img
                        src={spidiStoreSession.paymentQr}
                        alt="QR SPIDI Tienda"
                        className="aura-spidi-qr-img"
                      />
                    </div>
                    <span className="aura-spidi-qr-hint">Escanea desde tu app bancaria</span>
                  </div>
                )}

                <BankDataGrid
                  title={`Pago Móvil · ${storeName}`}
                  phone={storePhoneClean}
                  rif="J-40812345-0"
                  amountVes={storeAmountVES}
                  copied={copiedBankData}
                  onCopy={onCopyBankData}
                  accent="indigo"
                />

                <div className="aura-spidi-wait aura-spidi-wait--indigo">
                  <Loader2 size={13} className="aura-spin" />
                  <span>Esperando confirmación bancaria...</span>
                </div>

                <div className="aura-sheet-actions">
                  <button
                    type="button"
                    onClick={onCheckSpidiStoreStatusManual}
                    disabled={spidiStoreLoading}
                    className="aura-sheet-btn aura-sheet-btn--secondary"
                  >
                    <RefreshCw size={13} className={spidiStoreLoading ? 'aura-spin' : ''} />
                    <span>Comprobar abono</span>
                  </button>

                  {spidiStoreSession.paymentUrl && (
                    <a
                      href={spidiStoreSession.paymentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="aura-sheet-btn aura-sheet-btn--secondary"
                    >
                      <ExternalLink size={13} />
                      <span>Abrir pasarela SPIDI</span>
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={onCreateSpidiStorePayment}
                disabled={spidiStoreLoading}
                className="aura-sheet-btn aura-sheet-btn--indigo"
              >
                {spidiStoreLoading ? (
                  <Loader2 size={15} className="aura-spin" />
                ) : (
                  <Smartphone size={15} />
                )}
                <span>{spidiStoreLoading ? 'Conectando SPIDI...' : 'Pagar con SPIDI'}</span>
              </button>
            )}

            {!spidiStorePaid && (
              <div className="aura-manual-wrap">
                <button
                  type="button"
                  onClick={() => setShowManualStorePay(!showManualStorePay)}
                  className="aura-manual-toggle"
                >
                  {showManualStorePay ? 'Ocultar pago manual' : 'Transferencia manual'}
                </button>

                {showManualStorePay && (
                  <div className="aura-manual-panel">
                    <BankDataGrid
                      title={`Pago Móvil · ${storeName}`}
                      phone={storePhoneClean}
                      rif="J-40812345-0"
                      amountVes={storeAmountVES}
                      copied={copiedBankData}
                      onCopy={onCopyBankData}
                      accent="indigo"
                    />
                    <input
                      type="text"
                      placeholder="Nº de referencia (últimos 4-6 dígitos)"
                      value={pagoMovilRef}
                      onChange={(e) => setPagoMovilRef(e.target.value)}
                      className="aura-input aura-input--indigo"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={!canConfirmStore || isSubmitting}
            className="aura-sheet-btn aura-sheet-btn--indigo"
          >
            {isSubmitting ? 'Confirmando...' : 'Confirmar apartado'}
          </button>
        </form>
      )}

      {/* Cancelación */}
      <div className="aura-layaway-footer">
        <button
          type="button"
          onClick={onCancelOrder}
          disabled={isSubmitting}
          className="aura-sheet-btn aura-sheet-btn--danger"
        >
          <X size={14} />
          <span>
            {spidiPaid || isAuraFeePaidInRes
              ? `Cancelar (reembolsa $${auraUnlockFeeUSD.toFixed(2)} a Billetera)`
              : 'Cancelar apartado'}
          </span>
        </button>
      </div>
    </div>
  );
}
