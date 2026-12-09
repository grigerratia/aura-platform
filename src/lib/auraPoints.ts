export type AuraLevelKey = 'bronce' | 'plata' | 'oro' | 'platino';

export interface AuraLevelSpec {
  key: AuraLevelKey;
  name: string;
  minPoints: number;
  maxPoints: number | null;
  maxActive3hReservations: number;
  maxEncargoPerDay: number;
  summary: string;
}

export const AURA_LEVELS: AuraLevelSpec[] = [
  {
    key: 'bronce',
    name: 'Bronce',
    minPoints: 0,
    maxPoints: 99,
    maxActive3hReservations: 1,
    maxEncargoPerDay: 2,
    summary: '1 reserva activa (3h) · 2 búsquedas diarias en Encargo',
  },
  {
    key: 'plata',
    name: 'Plata',
    minPoints: 100,
    maxPoints: 299,
    maxActive3hReservations: 2,
    maxEncargoPerDay: 4,
    summary: '2 reservas activas · 4 Encargos/día · insignia verificada',
  },
  {
    key: 'oro',
    name: 'Oro',
    minPoints: 300,
    maxPoints: 699,
    maxActive3hReservations: 3,
    maxEncargoPerDay: 6,
    summary: '3 reservas activas · prioridad en Fila de Espera y Encargo',
  },
  {
    key: 'platino',
    name: 'Platino',
    minPoints: 700,
    maxPoints: null,
    maxActive3hReservations: 5,
    maxEncargoPerDay: 10,
    summary: 'Beneficios completos · prioridad máxima en Aura',
  },
];

export const AURA_POINT_RULES = {
  PURCHASE_3H: 25,
  PURCHASE_SPIDI: 40,
  PURCHASE_CIRCULO: 30,
  PROFILE_COMPLETE: 10,
  NO_SHOW_PENALTY: -20,
} as const;

export function getReservationPointsDelta(res?: {
  aura_fee_mode?: string | null;
  spidi_split_status?: string | null;
  spidi_store_status?: string | null;
  payment_type?: string | null;
} | null): number {
  if (!res) return AURA_POINT_RULES.PURCHASE_3H;
  if (res.aura_fee_mode === 'circulos') return AURA_POINT_RULES.PURCHASE_CIRCULO;
  const isSpidiPaid =
    res.spidi_split_status === 'paid' ||
    res.spidi_split_status === 'accredited' ||
    res.spidi_store_status === 'paid' ||
    res.spidi_store_status === 'accredited' ||
    res.payment_type === 'apartado_7d' ||
    res.payment_type === 'apartado_15d';
  return isSpidiPaid ? AURA_POINT_RULES.PURCHASE_SPIDI : AURA_POINT_RULES.PURCHASE_3H;
}

export interface ResolvedAuraLevel extends AuraLevelSpec {
  points: number;
  nextLevelName: string | null;
  nextMinPoints: number | null;
  pointsToNext: number;
  progressPct: number;
}

export function resolveAuraLevel(rawPoints?: number | null): ResolvedAuraLevel {
  const points = Math.max(0, Math.floor(Number(rawPoints || 0)));

  let currentIndex = 0;
  for (let i = AURA_LEVELS.length - 1; i >= 0; i--) {
    if (points >= AURA_LEVELS[i].minPoints) {
      currentIndex = i;
      break;
    }
  }

  const current = AURA_LEVELS[currentIndex];
  const next = AURA_LEVELS[currentIndex + 1] || null;

  if (!next) {
    return {
      ...current,
      points,
      nextLevelName: null,
      nextMinPoints: null,
      pointsToNext: 0,
      progressPct: 100,
    };
  }

  const span = Math.max(1, next.minPoints - current.minPoints);
  const progressPct = Math.min(
    100,
    Math.max(0, Math.round(((points - current.minPoints) / span) * 100))
  );

  return {
    ...current,
    points,
    nextLevelName: next.name,
    nextMinPoints: next.minPoints,
    pointsToNext: Math.max(0, next.minPoints - points),
    progressPct,
  };
}
