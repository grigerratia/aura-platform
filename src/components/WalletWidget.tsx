'use client';

import { useState } from 'react';
import { Wallet, ShieldCheck, HelpCircle, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { useGameSound } from '@/hooks/useGameSound';
import { resolveAuraLevel } from '@/lib/auraPoints';

export interface WalletActivityItem {
  id: string;
  kind: 'wallet' | 'points';
  label: string;
  amountText: string;
  positive: boolean;
  createdAt: string;
}

interface Props {
  walletCreditUSD?: number;
  trustScore?: number;
  isVip?: boolean;
  vipExpiresAt?: string | null;
  onRefresh?: () => void;
  hideHeader?: boolean;
  showHelpInfo?: boolean;
  activities?: WalletActivityItem[];
  loadingActivities?: boolean;
}

export default function WalletWidget({
  walletCreditUSD = 0.0,
  trustScore = 0,
  hideHeader = false,
  showHelpInfo = false,
  activities = [],
  loadingActivities = false,
}: Props) {
  const { playTap } = useGameSound();
  const [internalShowInfo, setInternalShowInfo] = useState(false);
  const levelInfo = resolveAuraLevel(trustScore);
  const isHelpVisible = hideHeader ? showHelpInfo : internalShowInfo;

  return (
    <div className="aura-wallet">
      {!hideHeader && (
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
              setInternalShowInfo((v) => !v);
            }}
            className="ui-icon-btn"
            aria-label="Información"
          >
            <HelpCircle size={16} />
          </button>
        </div>
      )}

      {isHelpVisible && (
        <div className="aura-wallet__info">
          Si liberas una reserva o recibes un reembolso, el saldo se abona aquí para aplicarlo en tu próxima compra. Los puntos suben tu nivel al concretar retiros en tienda.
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
            {walletCreditUSD > 0 ? 'Disponible para usar' : 'Sin saldo'}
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

      {/* Progreso real de nivel */}
      <div className="aura-wallet__level">
        <div className="aura-wallet__level-row">
          <span className="aura-wallet__level-title">
            {levelInfo.nextLevelName
              ? `Faltan ${levelInfo.pointsToNext} pts para ${levelInfo.nextLevelName}`
              : 'Nivel máximo alcanzado'}
          </span>
          <span className="aura-wallet__level-pct">{Math.round(levelInfo.progressPct)}%</span>
        </div>
        <div className="aura-wallet__bar" aria-hidden="true">
          <div
            className="aura-wallet__bar-fill"
            style={{ width: `${Math.min(100, Math.max(4, levelInfo.progressPct))}%` }}
          />
        </div>
        <span className="aura-wallet__level-sub">{levelInfo.summary}</span>
      </div>

      {/* Últimos movimientos */}
      {(loadingActivities || activities.length > 0) && (
        <div className="aura-wallet__history">
          <span className="aura-wallet__k">Últimos movimientos</span>
          {loadingActivities ? (
            <span className="aura-wallet__empty">Cargando movimientos...</span>
          ) : (
            <ul className="aura-wallet__list">
              {activities.map((item) => (
                <li key={item.id} className="aura-wallet__item">
                  <span
                    className={`aura-wallet__item-ic ${
                      item.positive ? 'aura-wallet__item-ic--pos' : 'aura-wallet__item-ic--neg'
                    }`}
                  >
                    {item.positive ? <ArrowDownLeft size={12} /> : <ArrowUpRight size={12} />}
                  </span>
                  <div className="aura-wallet__item-body">
                    <span className="aura-wallet__item-label">{item.label}</span>
                    <span className="aura-wallet__item-date">
                      {new Date(item.createdAt).toLocaleDateString('es-VE', {
                        day: '2-digit',
                        month: 'short',
                      })}
                    </span>
                  </div>
                  <span
                    className={`aura-wallet__item-amt ${
                      item.positive ? 'aura-wallet__item-amt--pos' : 'aura-wallet__item-amt--neg'
                    }`}
                  >
                    {item.amountText}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
