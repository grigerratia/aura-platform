'use client';

import { useState } from 'react';
import { Wallet, ShieldCheck, HelpCircle } from 'lucide-react';
import { useGameSound } from '@/hooks/useGameSound';
import { resolveAuraLevel } from '@/lib/auraPoints';

interface Props {
  walletCreditUSD?: number;
  trustScore?: number;
  isVip?: boolean;
  vipExpiresAt?: string | null;
  onRefresh?: () => void;
}

export default function WalletWidget({
  walletCreditUSD = 0.0,
  trustScore = 0,
}: Props) {
  const { playTap } = useGameSound();
  const [showInfo, setShowInfo] = useState(false);
  const levelInfo = resolveAuraLevel(trustScore);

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
            <span>{levelInfo.points}</span>
            <span className="aura-wallet__unit">pts</span>
          </div>
          <span className="aura-wallet__note">Nivel {levelInfo.name}</span>
        </div>
      </div>
    </div>
  );
}
