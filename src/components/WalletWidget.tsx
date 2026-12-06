'use client';

import { useState } from 'react';
import { Wallet, ShieldCheck, Crown, HelpCircle } from 'lucide-react';
import { useGameSound } from '@/hooks/useGameSound';

interface Props {
  walletCreditUSD?: number;
  trustScore?: number;
  isVip?: boolean;
  vipExpiresAt?: string | null;
  onRefresh?: () => void;
}

export default function WalletWidget({
  walletCreditUSD = 0.0,
  trustScore = 100,
  isVip = false,
}: Props) {
  const { playTap } = useGameSound();
  const [showInfo, setShowInfo] = useState(false);

  return (
    <div className="aura-wallet">
      <div className="aura-wallet__head">
        <div className="ui-mhead-left">
          <span className="ui-mhead-icon ui-mhead-icon--aurora">
            <Wallet size={17} />
          </span>
          <div>
            <h3 className="aura-wallet__title">Billetera Aura</h3>
            <span className="aura-wallet__sub">Saldo a favor y reputación</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            playTap();
            setShowInfo((v) => !v);
          }}
          className="ui-icon-btn"
          aria-label="Información"
        >
          <HelpCircle size={16} />
        </button>
      </div>

      {showInfo && (
        <div className="aura-wallet__info">
          Si liberas una reserva en tienda, el saldo se abona aquí para usarlo en tu próxima compra.
        </div>
      )}

      <div className="aura-wallet__grid">
        <div className="aura-wallet__metric">
          <span className="aura-wallet__k">Saldo</span>
          <div className="aura-wallet__val aura-wallet__val--aurora">
            <span>${walletCreditUSD.toFixed(2)}</span>
            <span className="aura-wallet__unit">USD</span>
          </div>
          <span className="aura-wallet__note">
            {walletCreditUSD > 0 ? 'Disponible' : 'Sin saldo'}
          </span>
        </div>

        <div className="aura-wallet__metric">
          <span className="aura-wallet__k">Reputación</span>
          <div className="aura-wallet__val">
            <ShieldCheck size={17} style={{ color: 'var(--aura-sky)' }} />
            <span>{trustScore}</span>
          </div>
          <span className="aura-wallet__note">
            {trustScore >= 95 ? 'Oro' : trustScore >= 80 ? 'Plata' : 'Bronce'}
          </span>
        </div>

        <div className={`aura-wallet__metric ${isVip ? 'aura-wallet__metric--vip' : ''}`}>
          <span className="aura-wallet__k">Plan</span>
          <div className="aura-wallet__val">
            <Crown
              size={17}
              style={{ color: isVip ? 'var(--aura-sun)' : 'var(--aura-ink-muted)' }}
            />
            <span>{isVip ? 'VIP' : 'Estándar'}</span>
          </div>
          <span className="aura-wallet__note">{isVip ? 'Activo' : 'Gratis'}</span>
        </div>
      </div>
    </div>
  );
}
