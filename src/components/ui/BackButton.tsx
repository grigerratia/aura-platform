'use client';

import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

export default function BackButton() {
  const router = useRouter();

  return (
    <button
      type="button"
      onClick={() => router.back()}
      aria-label="Volver"
      className="ui-icon-btn aura-back-btn"
    >
      <ArrowLeft size={17} />
    </button>
  );
}
