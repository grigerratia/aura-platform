'use client';

import { getReservationPointsDelta } from '@/lib/auraPoints';

import {
  Check,
  Clock,
  CheckCircle2,
  MessageCircle,
  AlertCircle,
  Users,
  ExternalLink,
} from 'lucide-react';
import { Product, Store, Reservation } from '@/types';
import QRCodeView from '@/components/QRCodeView';
import { joinProductWaitlist } from '@/lib/reservations';
import { useFeedback } from '@/components/ui/FeedbackProvider';

export function StepOptionATicket({
  storeName,
  generatedPin,
  timeLeft,
  auraPrice,
  totalVES,
  onClose,
}: {
  storeName: string;
  generatedPin: string;
  timeLeft: { hours: number; minutes: number; seconds: number };
  auraPrice: number;
  totalVES: number;
  onClose: () => void;
}) {
  return (
    <div className="aura-step aura-step--center">
      <span className="aura-badge-pill">
        <Check size={12} />
        Ticket activo
      </span>

      <div className="aura-step__heading">
        <h3 className="aura-step__title">Producto apartado</h3>
        <p className="aura-step__subtitle">
          Muestra este QR o PIN en caja de {storeName}.
        </p>
      </div>

      <div className="aura-qr-card">
        <QRCodeView value={generatedPin} size={144} />
        <div>
          <span className="aura-qr-pin-label">PIN de caja</span>
          <span className="aura-qr-pin">#{generatedPin}</span>
        </div>
        <div className="aura-timer-pill">
          <Clock size={12} />
          <span>
            {String(timeLeft.hours).padStart(2, '0')}:
            {String(timeLeft.minutes).padStart(2, '0')}:
            {String(timeLeft.seconds).padStart(2, '0')}
          </span>
        </div>
      </div>

      <div className="aura-summary-grid">
        <div className="aura-summary-cell">
          <span className="aura-summary-cell__label">Total en caja</span>
          <span className="aura-summary-cell__value">${auraPrice.toFixed(2)} USD</span>
        </div>
        <div className="aura-summary-cell">
          <span className="aura-summary-cell__label">Tasa BCV</span>
          <span className="aura-summary-cell__value aura-summary-cell__value--emerald">
            Bs. {totalVES.toLocaleString('es-VE')}
          </span>
        </div>
      </div>

      <button type="button" onClick={onClose} className="aura-sheet-btn aura-sheet-btn--primary">
        Listo · Ver en Mis Pases
      </button>
    </div>
  );
}

export function StepOptionBConfirmed({
  product,
  storeName,
  generatedPin,
  splitMode,
  paidTotalUSD,
  paidTotalVES,
  pagoMovilRef,
  spidiTransactionUrl,
  storeBalanceUSD,
  storeBalanceVES,
  selectedVariant,
  storePhoneRaw,
  onSuccessUnlock,
  onClose,
  playTap,
}: {
  product: Product;
  storeName: string;
  generatedPin: string;
  splitMode: 'deposit_35' | 'full_100';
  paidTotalUSD: number;
  paidTotalVES: number;
  pagoMovilRef: string;
  spidiTransactionUrl?: string;
  storeBalanceUSD: number;
  storeBalanceVES: number;
  selectedVariant: string;
  storePhoneRaw: string;
  onSuccessUnlock: () => void;
  onClose: () => void;
  playTap: () => void;
}) {
  const handleWhatsApp = () => {
    playTap();
    const waText = encodeURIComponent(
      `Hola ${storeName}, ya confirmé mi ${splitMode === 'full_100' ? 'compra' : 'apartado'} en Aura para "${product.name}" (${selectedVariant}).\n` +
        `PIN de retiro: #${generatedPin}\n` +
        (pagoMovilRef ? `Referencia SPIDI: ${pagoMovilRef.trim()}\n` : '') +
        `Pagado: ${paidTotalUSD.toFixed(2)} USD (Bs. ${paidTotalVES.toLocaleString('es-VE')}).\n` +
        (storeBalanceUSD > 0
          ? `Saldo al retirar: ${storeBalanceUSD.toFixed(2)} USD (Válido por 7 días).`
          : `Pagado al 100% — listo para retirar (Válido por 7 días).`)
    );
    const phone = storePhoneRaw.startsWith('58') ? storePhoneRaw : `58${storePhoneRaw}`;
    window.open(`https://wa.me/${phone}?text=${waText}`, '_blank');
  };

  return (
    <div className="aura-step aura-step--center">
      <span className="aura-badge-pill">
        <CheckCircle2 size={12} />
        {splitMode === 'full_100' ? 'Compra confirmada · 7 días' : 'Apartado activo · 7 días'}
      </span>

      <div className="aura-step__heading">
        <h3 className="aura-step__title">
          {splitMode === 'full_100' ? 'Listo para retirar' : 'Apartado guardado'}
        </h3>
        <p className="aura-step__subtitle">
          {product.name} está resguardado en {storeName}.
        </p>
      </div>

      <div className="aura-qr-card">
        <QRCodeView value={generatedPin} size={130} />
        <div>
          <span className="aura-qr-pin-label">PIN de retiro</span>
          <span className="aura-qr-pin">#{generatedPin}</span>
        </div>
      </div>

      <div className="aura-receipt">
        <div className="aura-receipt__row">
          <span className="aura-receipt__label">Pagado vía SPIDI</span>
          <span className="aura-receipt__val aura-receipt__val--emerald">
            ${paidTotalUSD.toFixed(2)} USD {pagoMovilRef ? `(Ref #${pagoMovilRef})` : ''}
          </span>
        </div>
        <div className="aura-receipt__row aura-receipt__row--total">
          <span>Saldo al retirar</span>
          <span>
            {storeBalanceUSD > 0
              ? `${storeBalanceUSD.toFixed(2)} USD (Bs. ${storeBalanceVES.toLocaleString('es-VE')})`
              : '$0.00 (Pagado completo)'}
          </span>
        </div>
      </div>

      <div className="aura-sheet-actions">
        {spidiTransactionUrl && (
          <a
            href={spidiTransactionUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => playTap()}
            className="aura-sheet-btn aura-sheet-btn--secondary"
            style={{ textDecoration: 'none' }}
          >
            <ExternalLink size={15} />
            <span>Ver comprobante SPIDI</span>
          </a>
        )}

        <button
          type="button"
          onClick={handleWhatsApp}
          className="aura-sheet-btn aura-sheet-btn--whatsapp"
        >
          <MessageCircle size={15} />
          <span>Coordinar retiro por WhatsApp</span>
        </button>

        <button
          type="button"
          onClick={() => {
            playTap();
            onSuccessUnlock();
            onClose();
          }}
          className="aura-sheet-btn aura-sheet-btn--primary"
        >
          Listo · Ver en Mis Pases
        </button>
      </div>
    </div>
  );
}

export function StepPurchaseCompleted({
  product,
  storeName,
  generatedPin,
  activeRes,
  onClose,
}: {
  product: Product;
  storeName: string;
  generatedPin: string;
  activeRes: Reservation | null;
  onClose: () => void;
}) {
  return (
    <div className="aura-step aura-step--center">
      <div className="aura-status-icon aura-status-icon--success">
        <CheckCircle2 size={28} />
      </div>

      <div className="aura-step__heading">
        <h3 className="aura-step__title">Retiro completado</h3>
        <p className="aura-step__subtitle">
          {storeName} confirmó tu entrega. Sumaste +{getReservationPointsDelta(activeRes)} Puntos Aura.
        </p>
      </div>

      <div className="aura-receipt">
        <div className="aura-receipt__row">
          <span className="aura-receipt__label">Producto</span>
          <span className="aura-receipt__val">{product.name}</span>
        </div>
        <div className="aura-receipt__row">
          <span className="aura-receipt__label">Boleto</span>
          <span className="aura-receipt__val aura-receipt__val--emerald">
            #{generatedPin || activeRes?.pin || 'OK'}
          </span>
        </div>
      </div>

      <button type="button" onClick={onClose} className="aura-sheet-btn aura-sheet-btn--primary">
        Continuar
      </button>
    </div>
  );
}

export function StepOutOfStock({
  product,
  store,
  storeName,
  currentUserId,
  customerName,
  customerPhone,
  selectedVariant,
  auraPrice,
  isSubmitting,
  setIsSubmitting,
  onClose,
  playTap,
}: {
  product: Product;
  store?: Store;
  storeName: string;
  currentUserId: string | null;
  customerName: string;
  customerPhone: string;
  selectedVariant: string;
  auraPrice: number;
  isSubmitting: boolean;
  setIsSubmitting: (v: boolean) => void;
  onClose: () => void;
  playTap: () => void;
}) {
  const { toast } = useFeedback();

  const handleJoin = async () => {
    playTap();
    setIsSubmitting(true);
    try {
      const item = await joinProductWaitlist({
        productId: product.id,
        productName: product.name,
        storeId: store?.id || product.store_id || product.storeId || '',
        storeProductId: product.store_product_id || null,
        storeName,
        userId: currentUserId,
        customerName: customerName || 'Cliente Aura',
        customerPhone: customerPhone || 'Sin teléfono',
        selectedSize: selectedVariant || 'Estándar',
        frozenPriceUsd: auraPrice,
      });
      toast.success(`En lista de espera (#${item.position}). Te avisaremos cuando haya stock.`);
      onClose();
    } catch {
      toast.error('No se pudo registrar en la lista de espera.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="aura-step aura-step--center">
      <div className="aura-status-icon aura-status-icon--danger">
        <AlertCircle size={28} />
      </div>

      <div className="aura-step__heading">
        <h3 className="aura-step__title">Agotado en mostrador</h3>
        <p className="aura-step__subtitle">
          Anotándote en la fila congelas este precio y te avisamos al instante al reponer stock.
        </p>
      </div>

      <div className="aura-sheet-actions">
        <button
          type="button"
          disabled={isSubmitting}
          onClick={handleJoin}
          className="aura-sheet-btn aura-sheet-btn--amber"
        >
          <Users size={15} />
          <span>Anotarme en lista de espera</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          className="aura-sheet-btn aura-sheet-btn--secondary"
        >
          Seguir explorando
        </button>
      </div>
    </div>
  );
}
