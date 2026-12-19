import React from 'react';

export type AuraLogoVariant =
  | 'horizontal'
  | 'mark'
  | 'vertical'
  | 'vertical-dark'
  | 'vertical-white';

const LOGO_SRC: Record<AuraLogoVariant, string> = {
  horizontal: '/brand/logo-h.png',
  mark: '/brand/logo-mark.png',
  vertical: '/brand/logo-n.png',
  'vertical-dark': '/brand/logo-d.png',
  'vertical-white': '/brand/logo-b.png',
};

interface AuraLogoProps {
  variant?: AuraLogoVariant;
  height?: number;
  className?: string;
  alt?: string;
  style?: React.CSSProperties;
}

export default function AuraLogo({
  variant = 'horizontal',
  height = 26,
  className,
  alt = 'Aura',
  style,
}: AuraLogoProps) {
  return (
    <img
      src={LOGO_SRC[variant]}
      alt={alt}
      className={className}
      decoding="async"
      style={{
        height,
        width: 'auto',
        display: 'block',
        objectFit: 'contain',
        flexShrink: 0,
        ...style,
      }}
    />
  );
}
