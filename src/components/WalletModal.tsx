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
  const [trustScore, setTrustScore] = useState(100);
  const [isVip, setIsVip] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const loadData = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const info = await getProfileWalletCredit(user.id);
        setCredit(info.credit);
        setTrustScore(info.trustScore);
        setIsVip(info.isVip);
      }
    };
    loadData();
  }, [isOpen]);

  if (!isOpen) return null;

  return typeof document !== 'undefined' ? createPortal((
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg max-h-[calc(100dvh-2rem)] flex flex-col bg-[#030910] rounded-3xl shadow-2xl overflow-hidden border border-emerald-950/80 animate-in zoom-in-95 duration-200 text-white">
        
        {/* Cabecera del Modal */}
        <div className="shrink-0 flex justify-between items-center p-5 sm:p-6 border-b border-emerald-950/70">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-950/60 border border-emerald-800/40 flex items-center justify-center text-[#00ffb2]">
              <Wallet size={16} />
            </div>
            <h2 className="font-black text-white text-lg tracking-tight">Mi Perfil y Billetera Aura</h2>
          </div>
          <button
            onClick={() => {
              playTap();
              onClose();
            }}
            className="cursor-pointer p-2 bg-slate-900/80 hover:bg-slate-800 text-slate-400 hover:text-white rounded-xl transition"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto min-h-0 flex-1">
          <WalletWidget
            walletCreditUSD={credit}
            trustScore={trustScore}
            isVip={isVip}
          />

          <button
            type="button"
            onClick={() => {
              playTap();
              onClose();
            }}
            className="w-full mt-2 bg-emerald-950/60 hover:bg-emerald-900/60 text-[#00ffb2] font-black py-3 rounded-xl text-xs border border-emerald-800/40 transition cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  ), document.body) : null;
}
