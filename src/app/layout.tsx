import { FeedbackProvider } from '@/components/ui/FeedbackProvider';
import type { Metadata } from 'next';
import './globals.css';
import '@/styles/tokens.css';
import '@/styles/primitives.css';
import '@/styles/shell.css';
import '@/styles/catalog.css';
import '@/styles/modals.css';
import '@/styles/pages.css';
import '@/styles/merchant.css';

export const metadata: Metadata = {
  title: 'Aura',
  description: 'Tu Centro Comercial online',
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
        <FeedbackProvider>{children}</FeedbackProvider>
      </body>
    </html>
  );
}
