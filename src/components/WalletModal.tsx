'use client';

import { createPortal } from 'react-dom';
import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { getProfileWalletCredit } from '@/lib/monetization';
import WalletWidget, { WalletActivityItem } from './WalletWidget';
import { X, Wallet, HelpCircle } from 'lucide-react';
import { useGameSound } from '@/hooks/useGameSound';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export default function WalletModal({ isOpen, onClose }: Props) {
  const { playTap } = useGameSound();
  const [credit, setCredit] = useState(0);
  const [trustScore, setTrustScore] = useState(0);
  const [showHelp, setShowHelp] = useState(false);
  const [activities, setActivities] = useState<WalletActivityItem[]>([]);
  const [loadingActivities, setLoadingActivities] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    const loadData = async () => {
      setLoadingActivities(true);
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user || !active) return;

        const [info, walletRes, pointsRes] = await Promise.all([
          getProfileWalletCredit(user.id),
          supabase
            .from('wallet_transactions')
            .select('*')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(5),
          supabase
            .from('aura_point_events')
            .select('*')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(5),
        ]);

        if (!active) return;
        setCredit(info.credit);
        setTrustScore(info.trustScore);

        const merged: WalletActivityItem[] = [];

        if (Array.isArray(walletRes.data)) {
          for (const tx of walletRes.data as Record<string, any>[]) {
            const rawAmt = Number(tx.amount_usd ?? tx.amount ?? 0);
            const isDebit =
              rawAmt < 0 ||
              String(tx.type || '').toLowerCase().includes('debit') ||
              String(tx.type || '').toLowerCase().includes('spend') ||
              String(tx.type || '').toLowerCase().includes('payment');
            const absAmt = Math.abs(rawAmt);
            merged.push({
              id: `w-${tx.id || tx.created_at}`,
              kind: 'wallet',
              label:
                tx.description ||
                tx.reason ||
                tx.concept ||
                (isDebit ? 'Saldo aplicado en compra' : 'Abono a billetera'),
              amountText: `${isDebit ? '-' : '+'}$${absAmt.toFixed(2)}`,
              positive: !isDebit,
              createdAt: tx.created_at || new Date().toISOString(),
            });
          }
        }

        if (Array.isArray(pointsRes.data)) {
          for (const ev of pointsRes.data as Record<string, any>[]) {
            const delta = Number(ev.delta ?? ev.points_delta ?? ev.points ?? 0);
            if (!delta) continue;
            merged.push({
              id: `p-${ev.id || ev.created_at}`,
              kind: 'points',
              label: ev.reason || ev.description || 'Puntos por actividad',
              amountText: `${delta > 0 ? '+' : ''}${delta} pts`,
              positive: delta > 0,
              createdAt: ev.created_at || new Date().toISOString(),
            });
          }
        }

        merged.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
        setActivities(merged.slice(0, 5));
      } catch {
        // Silencioso si no hay historial aún
      } finally {
        if (active) setLoadingActivities(false);
      }
    };

    loadData();
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div className="ui-modal-backdrop" onClick={onClose}>
      <div
        className="ui-modal-panel"
        style={{ maxWidth: 480 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ui-modal-head">
          <div className="ui-mhead-left">
            <span className="ui-mhead-icon ui-mhead-icon--aurora">
              <Wallet size={17} />
            </span>
            <div>
              <h2 className="ui-modal-title">Mi billetera</h2>
              <span className="aura-wallet__sub">Saldo a favor y reputación</span>
            </div>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              aria-label="Cómo funciona"
              onClick={() => {
                playTap();
                setShowHelp((v) => !v);
              }}
              className="ui-icon-btn"
            >
              <HelpCircle size={16} />
            </button>
            <button
              type="button"
              aria-label="Cerrar"
              onClick={() => {
                playTap();
                onClose();
              }}
              className="ui-icon-btn"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="ui-modal-body ui-mstack">
          <WalletWidget
            walletCreditUSD={credit}
            trustScore={trustScore}
            hideHeader={true}
            showHelpInfo={showHelp}
            activities={activities}
            loadingActivities={loadingActivities}
          />
          <button
            type="button"
            onClick={() => {
              playTap();
              onClose();
            }}
            className="ui-btn ui-btn--soft"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
