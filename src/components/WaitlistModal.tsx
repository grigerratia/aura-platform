'use client';

import { createPortal } from 'react-dom';
import { useState, useEffect } from 'react';
import { Product, Store } from '@/types';
import { joinProductWaitlist } from '@/lib/reservations';
import { supabase } from '@/lib/supabase';
import { X, Users, Clock, CheckCircle2, Loader2 } from 'lucide-react';
import { useFeedback } from '@/components/ui/FeedbackProvider';

interface Props {
  product: Product;
  store?: Store;
  isOpen: boolean;
  onClose: () => void;
}

export default function WaitlistModal({ product, store, isOpen, onClose }: Props) {
  const { toast } = useFeedback();
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [userId, setUserId] = useState<string | null>(null);
  const [selectedSize, setSelectedSize] = useState(product.sizes?.[0] || 'Única');
  const [loading, setLoading] = useState(false);
  const [successPosition, setSuccessPosition] = useState<number | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setSuccessPosition(null);
      return;
    }

    const cargarDatos = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const user = session?.user;
        if (user) {
          setUserId(user.id);
          const { data: prof } = await supabase
            .from('profiles')
            .select('full_name, phone')
            .eq('id', user.id)
            .maybeSingle();
          if (prof?.full_name) setCustomerName(prof.full_name);
          if (prof?.phone) setCustomerPhone(prof.phone);
        } else if (typeof window !== 'undefined') {
          const nombre = localStorage.getItem('aura_customer_name') || '';
          const tel = localStorage.getItem('aura_customer_phone') || '';
          if (nombre) setCustomerName(nombre);
          if (tel) setCustomerPhone(tel);
        }
      } catch {}
    };

    cargarDatos();
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const precioCongelado = Number(product.aura_price_usd || product.price || 0);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !customerPhone.trim()) {
      toast.info('Ingresa tu nombre y WhatsApp.');
      return;
    }

    setLoading(true);
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem('aura_customer_phone', customerPhone.trim());
      }

      const item = await joinProductWaitlist({
        productId: product.id,
        productName: product.name,
        storeId: product.store_id || store?.id || '',
        storeProductId: product.store_product_id || null,
        storeName: store?.name || 'Tienda',
        userId,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        selectedSize,
        frozenPriceUsd: precioCongelado,
      });

      setSuccessPosition(item.position);
    } catch {
      toast.error('No se pudo registrar. Intenta de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  return createPortal(
    <div className="ui-modal-backdrop" onClick={onClose}>
      <div className="ui-modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="ui-modal-head">
          <div className="ui-mhead-left">
            <span className="ui-mhead-icon ui-mhead-icon--sun">
              <Users size={17} />
            </span>
            <h2 className="ui-modal-title">Fila de espera</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="ui-icon-btn">
            <X size={16} />
          </button>
        </div>

        <div className="ui-modal-body">
          {successPosition !== null ? (
            <div className="ui-mstack ui-mstack--center">
              <span className="aura-celebrate__hero">
                <CheckCircle2 size={28} />
              </span>
              <h3 className="aura-celebrate__title">Turno #{successPosition}</h3>
              <p className="aura-celebrate__sub">
                {product.name} · {selectedSize}
              </p>
              <button type="button" onClick={onClose} className="ui-btn ui-btn--sky">
                Listo
              </button>
            </div>
          ) : (
            <form onSubmit={handleJoin} className="ui-mstack">
              <div className="ui-mprod">
                <img
                  src={product.imageUrl || product.image_url || '/placeholder.png'}
                  alt={product.name}
                  className="ui-mprod__img"
                />
                <div className="ui-mprod__info">
                  <p className="ui-mprod__name">{product.name}</p>
                  <div className="ui-mprod__sub">
                    <Clock size={12} style={{ color: 'var(--aura-sun)' }} />
                    <span className="aura-num">${precioCongelado.toFixed(2)} USD</span>
                  </div>
                </div>
              </div>

              {product.sizes && product.sizes.length > 0 && (
                <div>
                  <label className="ui-mlabel">Talla</label>
                  <div className="ui-mopts">
                    {product.sizes.map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setSelectedSize(sz)}
                        className={`ui-mopt ui-mopt--sun ${
                          selectedSize === sz ? 'ui-mopt--active' : ''
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="ui-mlabel">Nombre</label>
                <input
                  type="text"
                  required
                  placeholder="Tu nombre"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="ui-input"
                />
              </div>

              <div>
                <label className="ui-mlabel">WhatsApp</label>
                <input
                  type="tel"
                  required
                  placeholder="04128765432"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="ui-input"
                />
              </div>

              <button type="submit" disabled={loading} className="ui-btn ui-btn--sun">
                {loading ? (
                  <Loader2 size={16} className="ui-spin" />
                ) : (
                  <>
                    <Users size={16} />
                    <span>Anotarme</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
