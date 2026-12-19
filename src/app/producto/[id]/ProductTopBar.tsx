'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import AuraLogo from '@/components/ui/AuraLogo';

interface Props {
  tasa: number;
}

export default function ProductTopBar({ tasa }: Props) {
  const router = useRouter();

  return (
    <header className="pdp-bar">
      <div className="pdp-bar__inner">
        <div className="pdp-bar__left">
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined' && window.history.length > 1) {
                router.back();
              } else {
                router.push('/');
              }
            }}
            aria-label="Volver"
            className="ui-icon-btn"
          >
            <ArrowLeft size={17} />
          </button>

          <Link href="/" className="pdp-bar__brand" aria-label="Aura">
            <AuraLogo variant="horizontal" height={22} />
          </Link>
        </div>

        <span className="pdp-bar__bcv">BCV Bs. {tasa.toFixed(2)}</span>
      </div>
    </header>
  );
}
