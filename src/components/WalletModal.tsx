'use client';

import { createPortal } from 'react-dom';
import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { getProfileWalletCredit } from '@/lib/monetization';
import WalletWidget from './WalletWidget';
import { X, Wallet } from 'lucide-react';
import { useGameSound } from '@/hooks/useGameSound';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export default function WalletModal({ isOpen, onClose }: Props) {
  const { playTap } = useGameSound();
  const [credit, setCredit] = useState(0);
  const [trustScore, setTrustScore] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const loadData = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user && active) {
        const info = await getProfileWalletCredit(user.id);
        if (!active) return;
        setCredit(info.credit);
        setTrustScore(info.trustScore);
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
            <h2 className="ui-modal-title">Mi billetera</h2>
          </div>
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

        <div className="ui-modal-body ui-mstack">
          <WalletWidget walletCreditUSD={credit} trustScore={trustScore} />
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
