'use client';

import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useState, useEffect } from 'react';
import { Product, Store } from '@/types';
import { joinProductWaitlist } from '@/lib/reservations';
import { supabase } from '@/lib/supabase';
import { X, Users, Clock, CheckCircle2, Loader2, UserPlus, LogIn } from 'lucide-react';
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
  const [authLoading, setAuthLoading] = useState(true);
  const optionList =
    product.variants?.[0]?.options && product.variants[0].options.length > 0
      ? product.variants[0].options
      : product.sizes && product.sizes.length > 0
      ? product.sizes
      : [];
  const optionLabel = product.variants?.[0]?.label || 'Talla';
  const [selectedSize, setSelectedSize] = useState(optionList[0] || 'Única');
  const [loading, setLoading] = useState(false);
  const [successPosition, setSuccessPosition] = useState<number | null>(null);

  useEffect(() => {
    setSelectedSize(optionList[0] || 'Única');
  }, [product.id, optionList[0]]);

  useEffect(() => {
    if (!isOpen) {
      setSuccessPosition(null);
      return;
    }

    let mounted = true;
    const cargarDatos = async () => {
      setAuthLoading(true);
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!mounted) return;
        if (user) {
          setUserId(user.id);
          const { data: prof } = await supabase
            .from('profiles')
            .select('full_name, phone')
            .eq('id', user.id)
            .maybeSingle();
          if (!mounted) return;
          setCustomerName(
            prof?.full_name || user.user_metadata?.full_name || user.email?.split('@')[0] || ''
          );
          setCustomerPhone(prof?.phone || user.phone || user.user_metadata?.phone || '');
        } else {
          setUserId(null);
        }
      } catch {
        if (mounted) setUserId(null);
      } finally {
        if (mounted) setAuthLoading(false);
      }
    };

    cargarDatos();
    return () => {
      mounted = false;
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  const precioCongelado = Number(product.aura_price_usd || product.price || 0);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) {
      toast.info('Inicia sesión para anotarte en la fila de espera.');
      return;
    }
    if (!customerName.trim() || !customerPhone.trim()) {
      toast.info('Ingresa tu nombre y WhatsApp.');
      return;
    }

    setLoading(true);
    try {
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
          ) : !userId && !authLoading ? (
            <div className="ui-mstack">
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

              <p style={{ margin: 0, fontSize: '0.9rem', color: '#475569' }}>
                Inicia sesión para apartar tu turno en la fila y recibir aviso cuando el producto vuelva a estar disponible.
              </p>

              <div style={{ display: 'flex', gap: 10 }}>
                <Link
                  href="/registro"
                  onClick={onClose}
                  className="ui-btn ui-btn--celestial"
                  style={{ flex: 1, textDecoration: 'none' }}
                >
                  <UserPlus size={15} />
                  <span>Crear cuenta</span>
                </Link>
                <Link
                  href="/login"
                  onClick={onClose}
                  className="ui-btn ui-btn--soft"
                  style={{ flex: 1, textDecoration: 'none' }}
                >
                  <LogIn size={15} />
                  <span>Entrar</span>
                </Link>
              </div>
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

              {optionList.length > 0 && (
                <div>
                  <label className="ui-mlabel">{optionLabel}</label>
                  <div className="ui-mopts">
                    {optionList.map((sz) => (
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

              <button type="submit" disabled={loading || authLoading} className="ui-btn ui-btn--sun">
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
