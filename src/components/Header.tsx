'use client';

import { useEffect, useState } from 'react';
import { Store } from '@/types';
import TopHUD from './game/TopHUD';
import WalletModal from './WalletModal';

interface Props {
  stores?: Store[];
  initialTasa?: number;
}

/**
 * Header unificado de la plataforma Aura (TopHUD + WalletModal).
 * Reemplaza el header antiguo y unifica la experiencia visual en todas las vistas.
 */
export default function Header({ initialTasa }: Props) {
  const [isWalletOpen, setIsWalletOpen] = useState(false);
  const [tasa, setTasa] = useState<number>(initialTasa ?? 0);

  useEffect(() => {
    if (initialTasa && initialTasa > 0) {
      setTasa(initialTasa);
      return;
    }
    let mounted = true;
    fetch('/api/tasa')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (mounted && d?.tasa > 0) setTasa(Number(d.tasa));
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [initialTasa]);

  return (
    <>
      <TopHUD
        onOpenWallet={() => setIsWalletOpen(true)}
        tasa={tasa > 0 ? tasa : undefined}
      />
      <WalletModal
        isOpen={isWalletOpen}
        onClose={() => setIsWalletOpen(false)}
      />
    </>
  );
}
