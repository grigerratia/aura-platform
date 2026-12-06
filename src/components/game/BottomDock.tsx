'use client';

import { useGameSound } from '@/hooks/useGameSound';
import { Compass, Zap, Users, Ticket } from 'lucide-react';
import { motion } from 'framer-motion';

export type GameMode = 'portal' | 'radar' | 'relampago' | 'manadas' | 'pases';

interface Props {
  activeMode: GameMode;
  onChangeMode: (mode: GameMode) => void;
  hasActiveTicket?: boolean;
}

export default function BottomDock({
  activeMode,
  onChangeMode,
  hasActiveTicket = false,
}: Props) {
  const { playSweep } = useGameSound();

  const MODES: { id: GameMode; label: string; icon: any }[] = [
    { id: 'radar', label: 'Radar', icon: Compass },
    { id: 'relampago', label: 'Relámpago', icon: Zap },
    { id: 'manadas', label: 'Manadas', icon: Users },
    { id: 'pases', label: 'Mis Pases', icon: Ticket },
  ];

  return (
    <nav className="aura-dock" aria-label="Navegación principal">
      <div className="aura-dock__inner">
        {MODES.map((mode) => {
          const Icon = mode.icon;
          const isActive = activeMode === mode.id;

          return (
            <button
              key={mode.id}
              type="button"
              onClick={() => {
                if (!isActive) {
                  playSweep();
                  onChangeMode(mode.id);
                }
              }}
              className={`aura-dock__btn aura-dock__btn--${mode.id} ${
                isActive ? 'aura-dock__btn--active' : ''
              }`}
            >
              <span className="aura-dock__icon-wrap">
                <Icon size={20} strokeWidth={isActive ? 2.2 : 1.85} className="aura-dock__icon" />
                {mode.id === 'pases' && hasActiveTicket && (
                  <span className="aura-dock__dot" aria-hidden="true" />
                )}
              </span>

              <span className="aura-dock__label">{mode.label}</span>

              {isActive && (
                <motion.div
                  layoutId="activeDockIndicator"
                  className="aura-dock__indicator"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
