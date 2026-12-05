import { FeedbackProvider } from '@/components/ui/FeedbackProvider';
import type { Metadata } from "next";
import "./globals.css";
import "@/styles/tokens.css";
import "@/styles/primitives.css";

export const metadata: Metadata = {
  title: "Aura",
  description: "Tu Centro Comercial online",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      suppressHydrationWarning
      className="h-full antialiased"
    >
      <body suppressHydrationWarning className="min-h-full flex flex-col">
        <FeedbackProvider>{children}</FeedbackProvider>
      </body>
    </html>
  );
}

