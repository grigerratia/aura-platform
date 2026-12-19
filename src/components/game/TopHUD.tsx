'use client';

import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import AuraLogo from '@/components/ui/AuraLogo';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { purgeClientUserCache } from '@/lib/clientAuth';
import { useEncargoStore } from '@/store/useEncargoStore';
import { useReservations } from '@/store/useReservations';
import { AURA_LEVELS, resolveAuraLevel } from '@/lib/auraPoints';
import {
  VENEZUELA_CITIES,
  detectUserCityFromBrowser,
} from '@/lib/venezuelaLocations';
import { useGameSound } from '@/hooks/useGameSound';
import {
  Shield,
  Wallet,
  Volume2,
  VolumeX,
  MapPin,
  LocateFixed,
  ChevronDown,
  Check,
  X,
  User,
  LogOut,
  Store as StoreIcon,
  ShieldCheck,
  Menu,
  DollarSign,
  ChevronRight,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface Props {
  onOpenWallet?: () => void;
  walletCreditUSD?: number;
  selectedCity?: string;
  onSelectCity?: (city: string) => void;
  tasa?: number;
  onGoHome?: () => void;
}

export default function TopHUD({
  onOpenWallet,
  walletCreditUSD = 0.0,
  selectedCity = 'Cumaná',
  onSelectCity,
  tasa = 500.0,
  onGoHome,
}: Props) {
  const router = useRouter();
  const { isMuted, toggleMute, playTap } = useGameSound();

  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<{
    full_name?: string;
    role?: string;
    id_doc?: string;
    trust_score?: number;
    store_id?: string;
  } | null>(null);

  const [hasStore, setHasStore] = useState(false);
  const [saldoBilletera, setSaldoBilletera] = useState<number>(walletCreditUSD);
  const [trustScore, setTrustScore] = useState(0);

  const [showRankModal, setShowRankModal] = useState(false);
  const [showCityMenu, setShowCityMenu] = useState(false);
  const [detectingCity, setDetectingCity] = useState(false);
  const [showUserDropdown, setShowUserDropdown] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const loadUserData = async (userId: string) => {
      try {
        const { data: profileData } = await supabase
          .from('profiles')
          .select('full_name, role, id_doc, trust_score, wallet_credit_usd, store_id')
          .eq('id', userId)
          .maybeSingle();

        if (!isMounted) return;

        if (profileData) {
          setProfile(profileData);
          setTrustScore(Math.max(0, Number(profileData.trust_score ?? 0)));
          if (profileData.wallet_credit_usd !== undefined && profileData.wallet_credit_usd !== null) {
            setSaldoBilletera(Number(profileData.wallet_credit_usd));
          }
        }

        if (profileData?.store_id || profileData?.role === 'owner') {
          setHasStore(true);
        } else {
          const { data: storeData } = await supabase
            .from('stores')
            .select('id')
            .eq('owner_id', userId)
            .limit(1)
            .maybeSingle();
          if (!isMounted) return;
          setHasStore(Boolean(storeData));
        }
      } catch (err) {
        console.error('Error cargando perfil en TopHUD:', err);
      }
    };

    const initAuth = async () => {
      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();
        if (sessionError?.message?.toLowerCase().includes('refresh token')) {
          await supabase.auth.signOut({ scope: 'local' });
        }
        let currentUser = session?.user || null;

        if (!currentUser && !sessionError) {
          const { data: userData, error: userError } = await supabase.auth.getUser();
          if (userError?.message?.toLowerCase().includes('refresh token')) {
            await supabase.auth.signOut({ scope: 'local' });
          } else {
            currentUser = userData?.user || null;
          }
        }

        if (!isMounted) return;
        setUser(currentUser);

        if (currentUser) {
          await loadUserData(currentUser.id);
        } else {
          setProfile(null);
          setHasStore(false);
        }
      } catch (err) {
        console.error('Error inicializando auth en TopHUD:', err);
      }
    };

    initAuth();

    if (typeof window !== 'undefined') {
      localStorage.removeItem('aura_trust_score');
    }

    const handleScoreUpdated = (e: any) => {
      if (typeof e?.detail?.score === 'number') {
        setTrustScore(Math.max(0, e.detail.score));
      } else {
        supabase.auth.getUser().then(({ data }) => {
          if (data?.user) loadUserData(data.user.id);
        });
      }
    };

    const handleWalletUpdated = () => {
      supabase.auth.getUser().then(({ data }) => {
        if (data?.user) loadUserData(data.user.id);
      });
    };

    window.addEventListener('aura_trust_score_updated', handleScoreUpdated);
    window.addEventListener('aura_wallet_updated', handleWalletUpdated);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;
      if (event === 'SIGNED_OUT' || !session?.user) {
        setUser(null);
        setProfile(null);
        setHasStore(false);
        setTrustScore(0);
        setSaldoBilletera(0);
      } else if (session?.user) {
        setUser(session.user);
        loadUserData(session.user.id);
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
      window.removeEventListener('aura_trust_score_updated', handleScoreUpdated);
      window.removeEventListener('aura_wallet_updated', handleWalletUpdated);
    };
  }, []);

  useEffect(() => {
    if (walletCreditUSD > 0) setSaldoBilletera(walletCreditUSD);
  }, [walletCreditUSD]);

  const handleSignOut = async () => {
    playTap();
    setShowUserDropdown(false);
    setUser(null);
    setProfile(null);
    setHasStore(false);
    setTrustScore(0);
    setSaldoBilletera(0);
    purgeClientUserCache();
    useReservations.getState().clearActiveReservation();
    useEncargoStore.getState().clearActiveEncargo();
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.error('Error al cerrar sesión:', err);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aura_user_signed_out'));
    }
    if (onGoHome) {
      onGoHome();
    }
    router.push('/');
    router.refresh();
  };

  const levelInfo = resolveAuraLevel(trustScore);
  const levelKey = levelInfo.key === 'platino' ? 'oro' : levelInfo.key;
  const levelName = levelInfo.name;
  const xpPercent = levelInfo.progressPct;
  const displayName =
    profile?.full_name?.split(' ')[0] ||
    user?.user_metadata?.full_name?.split(' ')[0] ||
    user?.email?.split('@')[0] ||
    '';

  const rankModal =
    showRankModal && typeof document !== 'undefined'
      ? createPortal(
          <div className="ui-modal-backdrop" onClick={() => setShowRankModal(false)}>
            <div
              className="ui-modal-panel"
              style={{ maxWidth: 380 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="ui-modal-head">
                <h3 className="ui-modal-title">Nivel {levelName}</h3>
                <button
                  type="button"
                  aria-label="Cerrar"
                  onClick={() => setShowRankModal(false)}
                  className="ui-icon-btn"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="ui-modal-body">
                <div className="aura-udrop__row">
                  <div className="aura-udrop__row-left">
                    <span className={`aura-udrop__icon-badge aura-udrop__icon-badge--${levelKey}`}>
                      <Shield size={17} />
                    </span>
                    <div>
                      <span className="aura-udrop__card-title">{levelInfo.points} Puntos Aura</span>
                      <span className="aura-udrop__card-sub">
                        {levelInfo.nextLevelName
                          ? `Faltan ${levelInfo.pointsToNext} pts para ${levelInfo.nextLevelName}`
                          : 'Nivel máximo alcanzado'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="aura-rank__list">
                  {AURA_LEVELS.map((tier) => (
                    <div key={tier.key} className="aura-rank__tier" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 3 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="aura-rank__tier-l">
                          <span
                            className={`aura-level-dot aura-level-dot--${tier.key === 'platino' ? 'oro' : tier.key}`}
                            style={tier.key === 'platino' ? { background: '#00c896' } : undefined}
                          />
                          {tier.name}
                        </span>
                        <span className="aura-rank__tier-pts">
                          {tier.maxPoints !== null
                            ? `${tier.minPoints} – ${tier.maxPoints} pts`
                            : `${tier.minPoints}+ pts`}
                        </span>
                      </div>
                      <span style={{ fontSize: '0.73rem', color: 'var(--aura-ink-muted)' }}>
                        {tier.summary}
                      </span>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowRankModal(false)}
                  className="ui-btn ui-btn--sky"
                >
                  Listo
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <header className="aura-hud">
        <div className="aura-hud__inner">
          <div className="aura-hud__left">
            <Link
              href="/"
              onClick={(e) => {
                playTap();
                if (onGoHome) {
                  e.preventDefault();
                  onGoHome();
                }
              }}
              className="aura-hud__brand"
              title="Aura"
              aria-label="Aura"
            >
              <AuraLogo variant="horizontal" height={24} />
            </Link>

            <span className="aura-hud__sep" />

            <div className="aura-hud__rel">
              <button
                type="button"
                onClick={() => {
                  playTap();
                  setShowCityMenu((v) => !v);
                }}
                className="aura-hud__city-btn"
              >
                <MapPin size={13} className="aura-hud__city-pin" />
                <span className="aura-hud__city-name">{selectedCity}</span>
                <ChevronDown
                  size={12}
                  className={`aura-hud__chev ${showCityMenu ? 'aura-hud__chev--open' : ''}`}
                />
              </button>

              <AnimatePresence>
                {showCityMenu && (
                  <>
                    <div className="aura-popover-mask" onClick={() => setShowCityMenu(false)} />
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.97 }}
                      transition={{ duration: 0.14 }}
                      className="aura-popover aura-popover--left"
                      style={{ maxHeight: 320, overflowY: 'auto', minWidth: 215 }}
                    >
                      <button
                        type="button"
                        disabled={detectingCity}
                        onClick={async () => {
                          playTap();
                          setDetectingCity(true);
                          const detected = await detectUserCityFromBrowser();
                          setDetectingCity(false);
                          if (detected?.city) {
                            onSelectCity?.(detected.city);
                            setShowCityMenu(false);
                          }
                        }}
                        className="aura-popover__opt"
                        style={{
                          borderBottom: '1px solid rgba(47,55,64,0.08)',
                          marginBottom: 4,
                          color: 'var(--aura-aurora-ink, #1b7369)',
                          fontWeight: 700,
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <LocateFixed size={13} />
                          <span>{detectingCity ? 'Detectando...' : 'Usar mi ubicación'}</span>
                        </span>
                      </button>

                      {VENEZUELA_CITIES.map((c) => (
                        <button
                          key={c.name}
                          type="button"
                          onClick={() => {
                            playTap();
                            onSelectCity?.(c.name);
                            setShowCityMenu(false);
                          }}
                          className={`aura-popover__opt ${
                            selectedCity === c.name ? 'aura-popover__opt--active' : ''
                          }`}
                        >
                          <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.2 }}>
                            <span>{c.name}</span>
                            <span style={{ fontSize: '0.68rem', color: 'var(--aura-ink-muted, #6c7682)', fontWeight: 500 }}>
                              {c.state}
                            </span>
                          </span>
                          {selectedCity === c.name && <Check size={13} />}
                        </button>
                      ))}

                      <button
                        type="button"
                        onClick={() => {
                          playTap();
                          onSelectCity?.('Todas');
                          setShowCityMenu(false);
                        }}
                        className={`aura-popover__opt ${
                          selectedCity === 'Todas' ? 'aura-popover__opt--active' : ''
                        }`}
                        style={{
                          borderTop: '1px solid rgba(47,55,64,0.08)',
                          marginTop: 4,
                        }}
                      >
                        <span>Toda Venezuela</span>
                        {selectedCity === 'Todas' && <Check size={13} />}
                      </button>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="aura-hud__right">
            {user && hasStore && (
              <Link
                href="/negocios/dashboard"
                onClick={playTap}
                className="aura-hud__store-link"
                title="Mi comercio"
              >
                <StoreIcon size={18} />
              </Link>
            )}

            <div className="aura-hud__rel">
              {user ? (
                <button
                  type="button"
                  onClick={() => {
                    playTap();
                    setShowUserDropdown((v) => !v);
                  }}
                  className="aura-hud__user-btn"
                  aria-label="Menú"
                >
                  <span className="aura-hud__avatar">
                    {displayName.charAt(0).toUpperCase() || 'U'}
                  </span>
                  <span className="aura-hud__uname">{displayName || 'Cuenta'}</span>
                  <span className={`aura-level-dot aura-level-dot--${levelKey}`} />
                  <Menu size={14} style={{ color: 'var(--aura-ink-muted)' }} />
                </button>
              ) : (
                <div className="aura-hud__guest-row">
                  <Link href="/login" onClick={playTap} className="aura-hud__login-link">
                    Entrar
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      playTap();
                      setShowUserDropdown((v) => !v);
                    }}
                    className="ui-icon-btn"
                    aria-label="Menú"
                  >
                    <Menu size={16} />
                  </button>
                </div>
              )}

              <AnimatePresence>
                {showUserDropdown && (
                  <>
                    <div
                      className="aura-popover-mask"
                      onClick={() => setShowUserDropdown(false)}
                    />
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.97 }}
                      transition={{ duration: 0.16 }}
                      className="aura-popover aura-popover--right"
                    >
                      {user ? (
                        <div className="aura-udrop__head">
                          <span className="aura-udrop__avatar">
                            {displayName.charAt(0).toUpperCase() || 'U'}
                          </span>
                          <div className="aura-udrop__meta">
                            <p className="aura-udrop__name">{profile?.full_name || user.email}</p>
                            <span className="aura-udrop__role">
                              {hasStore
                                ? 'Comercio'
                                : profile?.role === 'admin'
                                ? 'Master'
                                : `Nivel ${levelName}`}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="aura-udrop__auth">
                          <Link
                            href="/login"
                            onClick={() => {
                              playTap();
                              setShowUserDropdown(false);
                            }}
                            className="ui-btn ui-btn--soft ui-btn--sm"
                          >
                            Entrar
                          </Link>
                          <Link
                            href="/registro"
                            onClick={() => {
                              playTap();
                              setShowUserDropdown(false);
                            }}
                            className="ui-btn ui-btn--sky ui-btn--sm"
                          >
                            Registro
                          </Link>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          playTap();
                          setShowUserDropdown(false);
                          setShowRankModal(true);
                        }}
                        className="aura-udrop__card"
                      >
                        <div className="aura-udrop__row">
                          <div className="aura-udrop__row-left">
                            <span
                              className={`aura-udrop__icon-badge aura-udrop__icon-badge--${levelKey}`}
                            >
                              <Shield size={15} />
                            </span>
                            <div>
                              <span className="aura-udrop__card-title">Nivel {levelName}</span>
                              <span className="aura-udrop__card-sub">{trustScore} pts</span>
                            </div>
                          </div>
                          <ChevronRight size={14} style={{ color: 'var(--aura-ink-muted)' }} />
                        </div>
                        <div className="aura-udrop__bar">
                          <div className="aura-udrop__fill" style={{ width: `${xpPercent}%` }} />
                        </div>
                      </button>

                      {user && (
                        <button
                          type="button"
                          onClick={() => {
                            playTap();
                            setShowUserDropdown(false);
                            onOpenWallet?.();
                          }}
                          className="aura-udrop__card"
                        >
                          <div className="aura-udrop__row">
                            <div className="aura-udrop__row-left">
                              <span className="aura-udrop__icon-badge aura-udrop__icon-badge--wallet">
                                <Wallet size={15} />
                              </span>
                              <div>
                                <span className="aura-udrop__card-title">Billetera</span>
                                <span className="aura-udrop__card-sub">
                                  ${saldoBilletera.toFixed(2)} USD
                                </span>
                              </div>
                            </div>
                            <ChevronRight size={14} style={{ color: 'var(--aura-ink-muted)' }} />
                          </div>
                        </button>
                      )}

                      <div className="aura-udrop__bcv">
                        <span className="aura-udrop__item-l">
                          <DollarSign size={13} style={{ color: 'var(--aura-aurora)' }} />
                          BCV
                        </span>
                        <strong>
                          {typeof tasa === 'number' ? Number(tasa).toFixed(2) : tasa} Bs.
                        </strong>
                      </div>

                      <hr className="ui-divider" />

                      <div className="aura-udrop__links">
                        {user && (
                          <Link
                            href="/perfil"
                            onClick={() => {
                              playTap();
                              setShowUserDropdown(false);
                            }}
                            className="aura-udrop__item"
                          >
                            <span className="aura-udrop__item-l">
                              <User size={14} style={{ color: 'var(--aura-sky)' }} />
                              Mi perfil
                            </span>
                          </Link>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            playTap();
                            toggleMute();
                          }}
                          className="aura-udrop__item"
                        >
                          <span className="aura-udrop__item-l">
                            {isMuted ? (
                              <VolumeX size={14} style={{ color: 'var(--aura-ink-muted)' }} />
                            ) : (
                              <Volume2 size={14} style={{ color: 'var(--aura-aurora)' }} />
                            )}
                            Sonido
                          </span>
                          <span className={`aura-udrop__pill ${!isMuted ? 'aura-udrop__pill--on' : ''}`}>
                            {isMuted ? 'Off' : 'On'}
                          </span>
                        </button>

                        {!hasStore && (
                          <Link
                            href="/negocios"
                            onClick={() => {
                              playTap();
                              setShowUserDropdown(false);
                            }}
                            className="aura-udrop__item"
                          >
                            <span className="aura-udrop__item-l">
                              <StoreIcon size={14} style={{ color: 'var(--aura-ink-muted)' }} />
                              Registrar negocio
                            </span>
                          </Link>
                        )}

                        {profile?.role === 'admin' && (
                          <Link
                            href="/master"
                            onClick={() => {
                              playTap();
                              setShowUserDropdown(false);
                            }}
                            className="aura-udrop__item"
                          >
                            <span className="aura-udrop__item-l">
                              <ShieldCheck size={14} style={{ color: 'var(--aura-sky)' }} />
                              Panel Master
                            </span>
                          </Link>
                        )}
                      </div>

                      {user && (
                        <>
                          <hr className="ui-divider" />
                          <button type="button" onClick={handleSignOut} className="aura-udrop__logout">
                            <LogOut size={13} />
                            <span>Cerrar sesión</span>
                          </button>
                        </>
                      )}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </header>
      {rankModal}
    </>
  );
}
