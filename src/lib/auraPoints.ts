export type AuraLevelKey = 'bronce' | 'plata' | 'oro' | 'platino';

export interface AuraLevelSpec {
  key: AuraLevelKey;
  name: string;
  minPoints: number;
  maxPoints: number | null;
  maxActive3hPasses: number;
  maxMegaphonePerDay: number;
  summary: string;
}

export const AURA_LEVELS: AuraLevelSpec[] = [
  {
    key: 'bronce',
    name: 'Bronce',
    minPoints: 0,
    maxPoints: 99,
    maxActive3hPasses: 1,
    maxMegaphonePerDay: 2,
    summary: '1 pase activo (3h) · 2 búsquedas diarias en Megáfono',
  },
  {
    key: 'plata',
    name: 'Plata',
    minPoints: 100,
    maxPoints: 299,
    maxActive3hPasses: 2,
    maxMegaphonePerDay: 4,
    summary: '2 pases activos · 4 Megáfonos/día · insignia verificada',
  },
  {
    key: 'oro',
    name: 'Oro',
    minPoints: 300,
    maxPoints: 699,
    maxActive3hPasses: 3,
    maxMegaphonePerDay: 6,
    summary: '3 pases activos · prioridad en Fila de Espera y Megáfono',
  },
  {
    key: 'platino',
    name: 'Platino',
    minPoints: 700,
    maxPoints: null,
    maxActive3hPasses: 5,
    maxMegaphonePerDay: 10,
    summary: 'Beneficios completos · prioridad máxima en Aura',
  },
];

export const AURA_POINT_RULES = {
  PURCHASE_3H: 25,
  PURCHASE_SPIDI: 40,
  PURCHASE_MANADA: 30,
  PROFILE_COMPLETE: 10,
  NO_SHOW_PENALTY: -20,
} as const;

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
