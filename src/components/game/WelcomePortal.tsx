'use client';

import { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Compass, Zap, Users, Ticket } from 'lucide-react';
import { useGameSound } from '@/hooks/useGameSound';
import { GameMode } from './BottomDock';

interface Props {
  onSelectMode: (mode: GameMode) => void;
}

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const PORTAL_OPTIONS: { id: GameMode; title: string; icon: any }[] = [
  { id: 'explorar', title: 'Explorar', icon: Compass },
  { id: 'rebajas', title: 'Rebajas', icon: Zap },
  { id: 'circulos', title: 'Circulos', icon: Users },
  { id: 'reservas', title: 'Reservas', icon: Ticket },
];

export default function WelcomePortal({ onSelectMode }: Props) {
  const { playDustSnap, playTap } = useGameSound();
  const [selectedId, setSelectedId] = useState<GameMode | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleSelect = (mode: GameMode) => {
    if (isLeaving) return;
    playTap();
    playDustSnap('fast');
    setSelectedId(mode);
    setIsLeaving(true);
    timerRef.current = setTimeout(() => {
      onSelectMode(mode);
    }, 260);
  };

  return (
    <section className="aura-portal">
      <div className="aura-portal__inner">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={isLeaving ? { opacity: 0, y: -8 } : { opacity: 1, y: 0 }}
          transition={{ duration: isLeaving ? 0.2 : 0.45, ease: EASE }}
          className="aura-portal__head"
        >
          <span className="aura-portal__mark">A</span>
          <h1 className="aura-portal__title">
            <span className="aura-portal__brand">Aura</span>
          </h1>
        </motion.div>

        <div className="aura-portal__grid">
          {PORTAL_OPTIONS.map((opt, idx) => {
            const Icon = opt.icon;
            const isTarget = selectedId === opt.id;

            return (
              <motion.button
                key={opt.id}
                type="button"
                onClick={() => handleSelect(opt.id)}
                initial={{ opacity: 0, y: 14 }}
                animate={
                  isLeaving
                    ? isTarget
                      ? { opacity: 0, scale: 0.96 }
                      : { opacity: 0, y: 8 }
                    : { opacity: 1, y: 0 }
                }
                transition={{
                  duration: isLeaving ? 0.22 : 0.4,
                  delay: isLeaving ? 0 : idx * 0.05,
                  ease: EASE,
                }}
                className={`aura-portal__card aura-portal__card--${opt.id}`}
              >
                <span className="aura-portal__icon">
                  <Icon size={24} strokeWidth={1.9} />
                </span>
                <span className="aura-portal__name">{opt.title}</span>
              </motion.button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
