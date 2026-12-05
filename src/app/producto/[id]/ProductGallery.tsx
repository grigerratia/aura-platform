'use client';

import { useState } from 'react';
import { Sparkles } from 'lucide-react';

interface Props {
  images: string[];
  productName: string;
  clearanceBadge?: string;
}

export default function ProductGallery({ images, productName, clearanceBadge }: Props) {
  const validImages = images.filter((src) => Boolean(src && src.trim()));
  const [activeIndex, setActiveIndex] = useState(0);
  const currentSrc = validImages[activeIndex] || validImages[0] || '';

  return (
    <div className="pdp-gallery">
      <div className="pdp-gallery__stage">
        {clearanceBadge && (
          <span className="pdp-gallery__badge">
            <Sparkles size={12} />
            {clearanceBadge}
          </span>
        )}

        {currentSrc ? (
          <img src={currentSrc} alt={productName} className="pdp-gallery__img" />
        ) : (
          <span className="pdp-gallery__placeholder">Sin foto disponible</span>
        )}

        {validImages.length > 1 && (
          <span className="pdp-gallery__count">
            {activeIndex + 1} / {validImages.length}
          </span>
        )}
      </div>

      {validImages.length > 1 && (
        <div className="pdp-gallery__thumbs">
          {validImages.map((src, idx) => (
            <button
              key={`${src}-${idx}`}
              type="button"
              onClick={() => setActiveIndex(idx)}
              className={`pdp-gallery__thumb ${
                idx === activeIndex ? 'pdp-gallery__thumb--active' : ''
              }`}
              aria-label={`Ver foto ${idx + 1}`}
            >
              <img src={src} alt={`${productName} - foto ${idx + 1}`} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
