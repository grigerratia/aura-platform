'use client';

import { useMemo } from 'react';
import { generateQRMatrix } from '@/lib/qrCode';

interface Props {
  value: string;
  size?: number;
  className?: string;
  darkColor?: string;
  lightColor?: string;
}

export default function QRCodeView({
  value,
  size = 160,
  className = '',
  darkColor = '#030812',
  lightColor = '#ffffff',
}: Props) {
  const matrix = useMemo(() => generateQRMatrix(value || 'AURA'), [value]);
  const margenModulos = 2; // Quiet zone requerida por cámaras y lectores QR
  const totalModulos = matrix.length + margenModulos * 2;
  const cellSize = size / totalModulos;

  return (
    <div
      className={`inline-flex items-center justify-center p-2.5 rounded-2xl border border-emerald-500/35 shadow-[0_0_25px_rgba(0,255,178,0.18)] ${className}`}
      style={{ backgroundColor: lightColor }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        shapeRendering="crispEdges"
        role="img"
        aria-label={`Código QR ${value || 'AURA'}`}
      >
        <rect width={size} height={size} fill={lightColor} />
        {matrix.map((row, r) =>
          row.map((filled, c) => {
            if (!filled) return null;
            return (
              <rect
                key={`${r}-${c}`}
                x={(c + margenModulos) * cellSize}
                y={(r + margenModulos) * cellSize}
                width={cellSize + 0.15}
                height={cellSize + 0.15}
                fill={darkColor}
              />
            );
          })
        )}
      </svg>
    </div>
  );
}
