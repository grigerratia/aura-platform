'use client';

import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  X,
  ArrowRight,
  SlidersHorizontal,
  ChevronDown,
  LayoutGrid,
  MapPin,
  Star,
  Heart,
  Store as StoreIcon,
  Check,
  CreditCard,
} from 'lucide-react';
import { AURA_OFFICIAL_CATEGORIES } from '@/lib/categories';
import { useGameSound } from '@/hooks/useGameSound';

export interface ActiveFiltersState {
  near: boolean;
  rating: boolean;
  favorites: boolean;
  followedStores?: boolean;
  cashea?: boolean;
}

interface Props {
  searchPlaceholder?: string;
  searchValue: string;
  onSearchChange: (val: string) => void;
  onSearchSubmit: (e?: React.FormEvent) => void;
  onSearchClear: () => void;
  selectedCategory: string;
  onSelectCategory: (catId: string) => void;
  activeFilters: ActiveFiltersState;
  onToggleFilter: (key: keyof ActiveFiltersState) => void;
  favoritesCount?: number;
  followedStoresCount?: number;
  accentColor?: string;
}

export default function GameControlBar({
  searchPlaceholder = 'Buscar...',
  searchValue,
  onSearchChange,
  onSearchSubmit,
  onSearchClear,
  selectedCategory,
  onSelectCategory,
  activeFilters,
  onToggleFilter,
  favoritesCount = 0,
  followedStoresCount = 0,
}: Props) {
  const { playTap } = useGameSound();

  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [isCategoryMenuOpen, setIsCategoryMenuOpen] = useState(false);
  const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false);

  const categoryMenuRef = useRef<HTMLDivElement | null>(null);
  const filterMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (categoryMenuRef.current && !categoryMenuRef.current.contains(e.target as Node)) {
        setIsCategoryMenuOpen(false);
      }
      if (filterMenuRef.current && !filterMenuRef.current.contains(e.target as Node)) {
        setIsFilterMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsCategoryMenuOpen(false);
        setIsFilterMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const categoryOptions = [
    { id: 'all', name: 'Todo', icon: LayoutGrid },
    ...AURA_OFFICIAL_CATEGORIES,
  ];

  const currentCategory =
    categoryOptions.find((c) => c.id === selectedCategory) || categoryOptions[0];
  const CurrentCatIcon = currentCategory.icon;

  // Solo cuentan los filtros reales que restringen el catálogo (no el orden por cercanía)
  const activeFiltersCount =
    (activeFilters.rating ? 1 : 0) +
    (activeFilters.cashea ? 1 : 0) +
    (activeFilters.favorites ? 1 : 0) +
    (activeFilters.followedStores ? 1 : 0);

  return (
    <div className="aura-cbar">
      <div className="aura-cbar__inner">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            playTap();
            onSearchSubmit(e);
          }}
          className={`aura-cbar__search ${isSearchFocused ? 'aura-cbar__search--focus' : ''}`}
        >
          <Search
            size={16}
            style={{
              color: isSearchFocused ? 'var(--aura-sky)' : 'var(--aura-ink-muted)',
              flexShrink: 0,
            }}
          />

          <input
            type="text"
            placeholder={searchPlaceholder}
            value={searchValue}
            onFocus={() => setIsSearchFocused(true)}
            onBlur={() => setIsSearchFocused(false)}
            onChange={(e) => onSearchChange(e.target.value)}
            className="aura-cbar__input"
          />

          {searchValue && (
            <button
              type="button"
              onClick={() => {
                playTap();
                onSearchClear();
              }}
              aria-label="Limpiar"
              className="aura-cbar__clear"
            >
              <X size={14} />
            </button>
          )}

          <button type="submit" aria-label="Buscar" className="aura-cbar__go">
            <ArrowRight size={15} />
          </button>
        </form>

        {/* Categorías */}
        <div ref={categoryMenuRef} className="aura-hud__rel">
          <button
            type="button"
            onClick={() => {
              playTap();
              setIsFilterMenuOpen(false);
              setIsCategoryMenuOpen((v) => !v);
            }}
            className={`aura-cbar__btn ${
              selectedCategory !== 'all' ? 'aura-cbar__btn--active' : ''
            }`}
          >
            <CurrentCatIcon size={15} />
            <span className="aura-cbar__btn-label">{currentCategory.name}</span>
            <ChevronDown
              size={13}
              className={`aura-hud__chev ${isCategoryMenuOpen ? 'aura-hud__chev--open' : ''}`}
            />
          </button>

          <AnimatePresence>
            {isCategoryMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ duration: 0.14 }}
                className="aura-popover aura-cbar__cat-pop"
              >
                {categoryOptions.map((cat) => {
                  const Icon = cat.icon;
                  const active = selectedCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        playTap();
                        onSelectCategory(cat.id);
                        setIsCategoryMenuOpen(false);
                      }}
                      className={`aura-cbar__cat-item ${
                        active ? 'aura-cbar__cat-item--active' : ''
                      }`}
                    >
                      <Icon size={14} />
                      <span>{cat.name}</span>
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Orden y Filtros */}
        <div ref={filterMenuRef} className="aura-hud__rel">
          <button
            type="button"
            onClick={() => {
              playTap();
              setIsCategoryMenuOpen(false);
              setIsFilterMenuOpen((v) => !v);
            }}
            className={`aura-cbar__btn ${activeFiltersCount > 0 ? 'aura-cbar__btn--active' : ''}`}
            aria-label="Ordenar y filtrar"
          >
            <SlidersHorizontal size={15} />
            {activeFiltersCount > 0 && (
              <span className="aura-cbar__badge">{activeFiltersCount}</span>
            )}
          </button>

          <AnimatePresence>
            {isFilterMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ duration: 0.14 }}
                className="aura-popover aura-cbar__flt-pop"
              >
                <span className="aura-cbar__flt-sec">Ordenar</span>
                <button
                  type="button"
                  onClick={() => {
                    playTap();
                    onToggleFilter('near');
                  }}
                  className={`aura-cbar__flt-item ${
                    activeFilters.near ? 'aura-cbar__flt-item--active' : ''
                  }`}
                >
                  <span className="aura-cbar__flt-l">
                    <MapPin size={14} />
                    Más cerca primero
                  </span>
                  {activeFilters.near && <Check size={14} />}
                </button>

                <span className="aura-cbar__flt-sec">Filtrar</span>
                <button
                  type="button"
                  onClick={() => {
                    playTap();
                    onToggleFilter('cashea');
                  }}
                  className={`aura-cbar__flt-item ${
                    activeFilters.cashea ? 'aura-cbar__flt-item--active' : ''
                  }`}
                >
                  <span className="aura-cbar__flt-l">
                    <CreditCard size={14} />
                    Acepta Cashea
                  </span>
                  {activeFilters.cashea && <Check size={14} />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playTap();
                    onToggleFilter('rating');
                  }}
                  className={`aura-cbar__flt-item ${
                    activeFilters.rating ? 'aura-cbar__flt-item--active' : ''
                  }`}
                >
                  <span className="aura-cbar__flt-l">
                    <Star size={14} />
                    Mejor valorados
                  </span>
                  {activeFilters.rating && <Check size={14} />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playTap();
                    onToggleFilter('favorites');
                  }}
                  className={`aura-cbar__flt-item ${
                    activeFilters.favorites ? 'aura-cbar__flt-item--active' : ''
                  }`}
                >
                  <span className="aura-cbar__flt-l">
                    <Heart size={14} />
                    Favoritos
                  </span>
                  <span className="aura-cbar__flt-cnt">{favoritesCount}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playTap();
                    onToggleFilter('followedStores');
                  }}
                  className={`aura-cbar__flt-item ${
                    activeFilters.followedStores ? 'aura-cbar__flt-item--active' : ''
                  }`}
                >
                  <span className="aura-cbar__flt-l">
                    <StoreIcon size={14} />
                    Tiendas seguidas
                  </span>
                  <span className="aura-cbar__flt-cnt">{followedStoresCount}</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
