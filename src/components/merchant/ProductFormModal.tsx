'use client';

import React from 'react';
import {
  X,
  Camera,
  Upload,
  Loader2,
  Zap,
  Users,
  Compass,
  Flame,
  Sparkles,
} from 'lucide-react';
import { CategoryArchetype } from '@/types';
import { AURA_OFFICIAL_CATEGORIES } from '@/lib/categories';
import { FLASH_DURATION_OPTIONS, FlashDurationKey, isFlashOfferExpired } from '@/lib/flashDeals';
import './ProductFormModal.css';

export interface DashboardProductFormData {
  product_id: string;
  name: string;
  description: string;
  brand: string;
  imageUrl: string;
  gallery?: string[];
  category: string;
  subcategory: string;
  category_archetype: CategoryArchetype;
  price: string;
  regular_price: string;
  sale_price: string;
  stock: number;
  variant_label: string;
  variant_options: string;
  spec_1_label: string;
  spec_1_val: string;
  spec_2_label: string;
  spec_2_val: string;
  auto_confirm_stock: boolean;
  stock_quota: number;
  stock_status: 'available' | 'last_units' | 'sold_out';
  is_clearance: boolean;
  is_sponsored: boolean;
  is_active: boolean;
  has_discount: boolean;
  discount_duration: FlashDurationKey;
  discount_ends_at?: string | null;
  is_wholesale: boolean;
  wholesale_min_units: number;
  wholesale_price: string;
}

interface Props {
  isOpen: boolean;
  editingStoreProductId: string | null;
  formData: DashboardProductFormData;
  setFormData: React.Dispatch<React.SetStateAction<DashboardProductFormData>>;
  setSearchTerm: (val: string) => void;
  uploadingImage: boolean;
  loading: boolean;
  onImageUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export default function ProductFormModal({
  isOpen,
  editingStoreProductId,
  formData,
  setFormData,
  setSearchTerm,
  uploadingImage,
  loading,
  onImageUpload,
  onSubmit,
  onClose,
}: Props) {
  const [urlExtra, setUrlExtra] = React.useState('');
  if (!isOpen) return null;

  const fotosActuales = Array.from(
    new Set([formData.imageUrl, ...(formData.gallery || [])].filter((u): u is string => Boolean(u && u.trim())))
  ).slice(0, 5);

  const aplicarFotos = (lista: string[]) => {
    const limpia = lista.filter((u) => Boolean(u && u.trim())).slice(0, 5);
    setFormData((prev) => ({
      ...prev,
      imageUrl: limpia[0] || '',
      gallery: limpia,
    }));
  };

  const agregarUrlManual = () => {
    const u = urlExtra.trim();
    if (!u || fotosActuales.length >= 5) return;
    aplicarFotos([...fotosActuales, u]);
    setUrlExtra('');
  };

  const currentCatDef =
    AURA_OFFICIAL_CATEGORIES.find(
      (c) => c.name.toLowerCase() === formData.category.toLowerCase()
    ) || AURA_OFFICIAL_CATEGORIES[0];

  return (
    <div className="aura-pform-backdrop" onClick={onClose}>
      <div className="aura-pform" onClick={(e) => e.stopPropagation()}>
        <div className="aura-pform__head">
          <h3 className="aura-pform__title">
            {editingStoreProductId ? 'Editar producto' : 'Nuevo producto'}
          </h3>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            className="aura-pform__close"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={onSubmit} className="aura-pform__body">
          {/* Fotos (hasta 5) */}
          <div className="aura-pform__group">
            <div className="aura-pform__group-head">
              <span className="aura-pform__group-title">
                <Camera size={13} className="aura-text-emerald" />
                Fotos ({fotosActuales.length}/5)
              </span>
              {fotosActuales.length > 0 && (
                <button
                  type="button"
                  onClick={() => aplicarFotos([])}
                  className="aura-pform__link-danger"
                >
                  Quitar todas
                </button>
              )}
            </div>

            {fotosActuales.length > 0 && (
              <div className="aura-pform__gallery">
                {fotosActuales.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    className={`aura-pform__thumb ${idx === 0 ? 'aura-pform__thumb--main' : ''}`}
                  >
                    <img
                      src={url}
                      alt={`Foto ${idx + 1}`}
                      title={idx === 0 ? 'Portada principal' : 'Clic para usar como portada'}
                      onClick={() => {
                        if (idx === 0) return;
                        const reordenada = [url, ...fotosActuales.filter((_, i) => i !== idx)];
                        aplicarFotos(reordenada);
                      }}
                    />
                    {idx === 0 && <span className="aura-pform__thumb-tag">Portada</span>}
                    <button
                      type="button"
                      aria-label="Eliminar foto"
                      onClick={() => aplicarFotos(fotosActuales.filter((_, i) => i !== idx))}
                      className="aura-pform__thumb-del"
                    >
                      <X size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {fotosActuales.length < 5 && (
              <>
                <label className="aura-pform__upload">
                  {uploadingImage ? (
                    <>
                      <Loader2 size={15} className="aura-pform__spin" />
                      <span>Subiendo imágenes...</span>
                    </>
                  ) : (
                    <>
                      <Upload size={15} className="aura-text-emerald" />
                      <span>
                        {fotosActuales.length === 0
                          ? 'Subir fotos desde dispositivo (hasta 5)'
                          : `Agregar más fotos (${5 - fotosActuales.length} disponibles)`}
                      </span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={uploadingImage}
                    onChange={onImageUpload}
                    className="aura-pform__file-hidden"
                  />
                </label>

                <div className="aura-pform__url-row">
                  <input
                    type="url"
                    placeholder="O pega enlace de imagen (https://...)"
                    value={urlExtra}
                    onChange={(e) => setUrlExtra(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        agregarUrlManual();
                      }
                    }}
                    className="aura-pform__input"
                  />
                  <button
                    type="button"
                    onClick={agregarUrlManual}
                    className="aura-pform__url-add"
                  >
                    Añadir
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Categoría */}
          <div className="aura-pform__grid-2">
            <div className="aura-pform__field">
              <label className="aura-pform__label">Categoría</label>
              <select
                value={formData.category}
                onChange={(e) => {
                  const selectedName = e.target.value;
                  const catDef =
                    AURA_OFFICIAL_CATEGORIES.find(
                      (c) => c.name.toLowerCase() === selectedName.toLowerCase()
                    ) || AURA_OFFICIAL_CATEGORIES[0];
                  setFormData({
                    ...formData,
                    category: catDef.name,
                    category_archetype: catDef.archetype,
                    subcategory: catDef.subcategories[0] || '',
                  });
                }}
                className="aura-pform__select"
              >
                {AURA_OFFICIAL_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="aura-pform__field">
              <label className="aura-pform__label">Subcategoría</label>
              <select
                value={formData.subcategory}
                onChange={(e) => setFormData({ ...formData, subcategory: e.target.value })}
                className="aura-pform__select"
              >
                {currentCatDef.subcategories.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
                <option value="General">General / Otro</option>
              </select>
            </div>
          </div>

          {/* Nombre */}
          <div className="aura-pform__field">
            <label className="aura-pform__label">Nombre del producto</label>
            <input
              type="text"
              required
              placeholder="Ej: Audífonos Bluetooth o Zapato Deportivo"
              value={formData.name}
              onChange={(e) => {
                const val = e.target.value;
                setSearchTerm(val);
                setFormData({
                  ...formData,
                  name: val,
                  product_id: editingStoreProductId ? formData.product_id : '',
                });
              }}
              className="aura-pform__input"
            />
          </div>

          {/* Marca y stock */}
          <div className="aura-pform__grid-2-fixed">
            <div className="aura-pform__field">
              <label className="aura-pform__label">Marca</label>
              <input
                type="text"
                placeholder="Ej: Sony, Nike..."
                value={formData.brand}
                onChange={(e) => setFormData({ ...formData, brand: e.target.value })}
                className="aura-pform__input"
              />
            </div>

            <div className="aura-pform__field">
              <label className="aura-pform__label">Stock</label>
              <input
                type="number"
                min="0"
                required
                placeholder="10"
                value={formData.stock}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    stock: e.target.value === '' ? 0 : Math.max(0, parseInt(e.target.value, 10) || 0),
                  })
                }
                className="aura-pform__input"
              />
            </div>
          </div>

          {/* Descripción */}
          <div className="aura-pform__field">
            <label className="aura-pform__label">Descripción</label>
            <textarea
              rows={2}
              placeholder="Detalles clave del producto..."
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="aura-pform__textarea"
            />
          </div>

          {/* Precio y canales */}
          <div className="aura-pform__group">
            <div className="aura-pform__group-head">
              <span className="aura-pform__group-title">Precio y canales</span>
            </div>

            <div className="aura-pform__field">
              <label className="aura-pform__label">Precio regular ($ USD)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="35.00"
                value={formData.price}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    price: e.target.value,
                    regular_price: e.target.value,
                  })
                }
                className="aura-pform__input aura-pform__input--lg"
              />
            </div>

            <div className="aura-pform__channel aura-pform__channel--amber">
              <label className="aura-pform__check">
                <input
                  type="checkbox"
                  checked={formData.has_discount}
                  onChange={(e) => setFormData({ ...formData, has_discount: e.target.checked })}
                />
                <Zap size={14} className="aura-text-amber" />
                <span>Publicar con descuento en Rebajas</span>
              </label>

              {formData.has_discount && (
                <>
                  <div className="aura-pform__grid-2-fixed">
                    <div className="aura-pform__field">
                      <label className="aura-pform__label">Precio oferta ($ USD)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required={formData.has_discount}
                        placeholder="28.00"
                        value={formData.sale_price}
                        onChange={(e) => setFormData({ ...formData, sale_price: e.target.value })}
                        className="aura-pform__input"
                      />
                    </div>
                    <div className="aura-pform__field">
                      <label className="aura-pform__label">Duración de oferta</label>
                      <select
                        value={formData.discount_duration}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            discount_duration: e.target.value as FlashDurationKey,
                          })
                        }
                        className="aura-pform__input"
                      >
                        {formData.discount_ends_at && !isFlashOfferExpired(formData.discount_ends_at) && (
                          <option value="keep">
                            Mantener cierre ({new Date(formData.discount_ends_at).toLocaleString('es-VE', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })})
                          </option>
                        )}
                        {FLASH_DURATION_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <p className="aura-pform__note">
                    Aparecerá en Rebajas. Si eliges duración, mostrará cuenta regresiva y volverá a su precio normal al vencer.
                  </p>
                </>
              )}
            </div>

            <div className="aura-pform__channel aura-pform__channel--violet">
              <label className="aura-pform__check">
                <input
                  type="checkbox"
                  checked={formData.is_wholesale}
                  onChange={(e) => setFormData({ ...formData, is_wholesale: e.target.checked })}
                />
                <Users size={14} style={{ color: '#c4b5fd' }} />
                <span>Activar venta al mayor en Circulos</span>
              </label>

              {formData.is_wholesale && (
                <>
                <div className="aura-pform__grid-2-fixed">
                  <div className="aura-pform__field">
                    <label className="aura-pform__label">Mínimo uds.</label>
                    <input
                      type="number"
                      min="2"
                      placeholder="6"
                      value={formData.wholesale_min_units}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          wholesale_min_units: parseInt(e.target.value) || 2,
                        })
                      }
                      className="aura-pform__input"
                    />
                  </div>
                  <div className="aura-pform__field">
                    <label className="aura-pform__label">Precio mayor ($/ud)</label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="22.00"
                      value={formData.wholesale_price}
                      onChange={(e) =>
                        setFormData({ ...formData, wholesale_price: e.target.value })
                      }
                      className="aura-pform__input"
                    />
                  </div>
                </div>
                <p className="aura-pform__note">
                  Cobras el 100% de tu precio mayorista en caja. Aura sumará un 3% de servicio al comprador (mín. $0.50) al completar el círculo para liberar su PIN.
                </p>
                </>
              )}
            </div>

            <div className="aura-pform__summary">
              {!formData.has_discount ? (
                <span className="aura-dash-pill aura-dash-pill--emerald">
                  <Compass size={11} />
                  Explorar
                </span>
              ) : (
                <span className="aura-dash-pill aura-dash-pill--amber">
                  <Zap size={11} />
                  Rebajas
                </span>
              )}
              {formData.is_wholesale && (
                <span className="aura-dash-pill aura-dash-pill--violet">
                  <Users size={11} />
                  Circulos ({formData.wholesale_min_units || 6}+ uds)
                </span>
              )}
            </div>
          </div>

          {/* Opciones avanzadas colapsables (Variantes y Ficha técnica) */}
          <details className="aura-pform__advanced">
            <summary className="aura-pform__advanced-summary">
              <span>Opciones avanzadas (variantes y ficha técnica)</span>
              <span className="aura-pform__advanced-meta">
                {formData.variant_options.trim() || formData.spec_1_val.trim() || formData.spec_2_val.trim()
                  ? 'Con datos'
                  : 'Opcional'}
              </span>
            </summary>

            <div className="aura-pform__advanced-body">
              <div className="aura-pform__group">
                <div className="aura-pform__group-head">
                  <span className="aura-pform__group-title">Variantes</span>
                  <span className="aura-pform__hint">Ej: Talla, Color</span>
                </div>
                <div className="aura-pform__grid-2">
                  <input
                    type="text"
                    placeholder="Etiqueta (ej: Color)"
                    value={formData.variant_label}
                    onChange={(e) => setFormData({ ...formData, variant_label: e.target.value })}
                    className="aura-pform__input"
                  />
                  <input
                    type="text"
                    placeholder="Opciones separadas por coma"
                    value={formData.variant_options}
                    onChange={(e) => setFormData({ ...formData, variant_options: e.target.value })}
                    className="aura-pform__input"
                  />
                </div>
              </div>

              <div className="aura-pform__group">
                <span className="aura-pform__group-title">Ficha técnica</span>
                <div className="aura-pform__pair">
                  <input
                    type="text"
                    placeholder="Propiedad 1"
                    value={formData.spec_1_label}
                    onChange={(e) => setFormData({ ...formData, spec_1_label: e.target.value })}
                    className="aura-pform__input"
                  />
                  <input
                    type="text"
                    placeholder="Valor 1"
                    value={formData.spec_1_val}
                    onChange={(e) => setFormData({ ...formData, spec_1_val: e.target.value })}
                    className="aura-pform__input"
                  />
                </div>
                <div className="aura-pform__pair">
                  <input
                    type="text"
                    placeholder="Propiedad 2"
                    value={formData.spec_2_label}
                    onChange={(e) => setFormData({ ...formData, spec_2_label: e.target.value })}
                    className="aura-pform__input"
                  />
                  <input
                    type="text"
                    placeholder="Valor 2"
                    value={formData.spec_2_val}
                    onChange={(e) => setFormData({ ...formData, spec_2_val: e.target.value })}
                    className="aura-pform__input"
                  />
                </div>
              </div>
            </div>
          </details>

          {/* Gastro Flash */}
          {formData.category_archetype === 'GASTRO_FLASH' && (
            <div className="aura-pform__group">
              <span className="aura-pform__group-title">Cupos del día</span>
              <div className="aura-pform__grid-2-fixed">
                <div className="aura-pform__field">
                  <label className="aura-pform__label">Cupos hoy</label>
                  <input
                    type="number"
                    min="1"
                    value={formData.stock_quota}
                    onChange={(e) =>
                      setFormData({ ...formData, stock_quota: parseInt(e.target.value) || 10 })
                    }
                    className="aura-pform__input"
                  />
                </div>
                <div className="aura-pform__field">
                  <label className="aura-pform__label">Válido hasta</label>
                  <input
                    type="text"
                    placeholder="21:00"
                    value={formData.spec_1_val}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        spec_1_val: e.target.value,
                        spec_1_label: 'Válido Hasta',
                      })
                    }
                    className="aura-pform__input"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Extras */}
          <div className="aura-pform__extras">
            <label className="aura-pform__check">
              <input
                type="checkbox"
                checked={formData.is_clearance}
                onChange={(e) => setFormData({ ...formData, is_clearance: e.target.checked })}
              />
              <Flame size={13} className="aura-text-amber" />
              <span>Destacar en Remates</span>
            </label>

            <label className="aura-pform__check">
              <input
                type="checkbox"
                checked={formData.is_sponsored}
                onChange={(e) => setFormData({ ...formData, is_sponsored: e.target.checked })}
              />
              <Sparkles size={13} className="aura-text-emerald" />
              <span>Impulso Aura Ads</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={loading || uploadingImage}
            className="aura-pform__submit"
          >
            {loading
              ? editingStoreProductId
                ? 'Guardando...'
                : 'Publicando...'
              : uploadingImage
              ? 'Subiendo imagen...'
              : editingStoreProductId
              ? 'Guardar cambios'
              : 'Publicar producto'}
          </button>
        </form>
      </div>
    </div>
  );
}
