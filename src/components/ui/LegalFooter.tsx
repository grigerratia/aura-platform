import Link from 'next/link';

export default function LegalFooter({ withBottomDock = false }: { withBottomDock?: boolean }) {
  const supportEmail =
    process.env.NEXT_PUBLIC_AURA_SUPPORT_EMAIL || 'soporte@aura.grigerdev.com';

  return (
    <footer
      style={{
        width: '100%',
        maxWidth: 1120,
        margin: '2.5rem auto 0',
        padding: withBottomDock
          ? '1.25rem 1rem 6rem'
          : '1.25rem 1rem 2rem',
        borderTop: '1px solid rgba(47, 55, 64, 0.08)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '0.45rem',
        textAlign: 'center',
        fontSize: '0.75rem',
        color: '#8f98a3',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexWrap: 'wrap',
          gap: '0.5rem 0.9rem',
        }}
      >
        <span style={{ fontWeight: 700, color: '#6c7682' }}>Aura · Venezuela</span>
        <Link href="/terminos" style={{ color: '#4c5662', textDecoration: 'none', fontWeight: 600 }}>
          Términos y Condiciones
        </Link>
        <Link href="/privacidad" style={{ color: '#4c5662', textDecoration: 'none', fontWeight: 600 }}>
          Política de Privacidad
        </Link>
        <a
          href={`mailto:${supportEmail}`}
          style={{ color: '#4c5662', textDecoration: 'none', fontWeight: 600 }}
        >
          {supportEmail}
        </a>
      </div>
      <p style={{ margin: 0, fontSize: '0.7rem', color: '#8f98a3', maxWidth: 620 }}>
        Aura es una vitrina tecnológica intermediaria; cada comercio físico es responsable de sus
        productos, garantías y facturación. Los montos en bolívares se calculan a tasa oficial BCV.
      </p>
    </footer>
  );
}
