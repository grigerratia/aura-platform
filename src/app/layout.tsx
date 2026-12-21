import { FeedbackProvider } from '@/components/ui/FeedbackProvider';
import PwaRegistrar from '@/components/pwa/PwaRegistrar';
import type { Metadata, Viewport } from 'next';
import './globals.css';
import '@/styles/tokens.css';
import '@/styles/primitives.css';
import '@/styles/shell.css';
import '@/styles/catalog.css';
import '@/styles/modals.css';
import '@/styles/pages.css';
import '@/styles/merchant.css';

export const viewport: Viewport = {
  themeColor: '#f7f6f2',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || 'https://aura.grigerdev.com').replace(
  /\/+$/,
  ''
);

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: 'Aura — Tu Centro Comercial Local',
  description:
    'Descubre productos reales en vitrinas locales, aparta en 1 clic con precio claro y retira en tienda o paga protegido con SPIDI.',
  applicationName: 'Aura',
  openGraph: {
    type: 'website',
    locale: 'es_VE',
    url: APP_URL,
    siteName: 'Aura',
    title: 'Aura — Tu Centro Comercial Local',
    description:
      'Vitrinas físicas verificadas en Venezuela. Aparta productos reales con precio claro y retira en tienda o paga protegido con SPIDI.',
    images: [
      {
        url: '/logo-h-512.png',
        width: 512,
        height: 512,
        alt: 'Aura — Tu Centro Comercial Local',
      },
    ],
  },
  twitter: {
    card: 'summary',
    title: 'Aura — Tu Centro Comercial Local',
    description:
      'Descubre productos reales en vitrinas locales verificadas y aparta en segundos.',
    images: ['/logo-h-512.png'],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Aura',
  },
  icons: {
    icon: [
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
    ],
    shortcut: ['/favicon-32x32.png'],
    apple: [{ url: '/apple-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" suppressHydrationWarning className="h-full antialiased">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body suppressHydrationWarning className="min-h-full flex flex-col">
        <FeedbackProvider>
          {children}
          <PwaRegistrar />
        </FeedbackProvider>
      </body>
    </html>
  );
}
