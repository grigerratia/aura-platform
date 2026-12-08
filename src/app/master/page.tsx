'use client';

import { useFeedback } from '@/components/ui/FeedbackProvider';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import {
  Lock,
  KeyRound,
  AlertTriangle,
  Clock,
  Eye,
  EyeOff,
  Shield,
} from 'lucide-react';

import MasterSidebar from './components/MasterSidebar';
import TabDashboard from './components/TabDashboard';
import TabPayments from './components/TabPayments';
import TabUsers from './components/TabUsers';
import TabLostDemand from './components/TabLostDemand';
import TabCreate from './components/TabCreate';
import TabStores from './components/TabStores';
import TabPricing from './components/TabPricing';

const INACTIVITY_TIMEOUT_MS = 20 * 60 * 1000; // 20 minutos de inactividad

export default function MasterDashboard() {
  const { toast } = useFeedback();
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [vaultKeyInput, setVaultKeyInput] = useState<string>('');
  const [vaultPinInput, setVaultPinInput] = useState<string>('');
  const [showKey, setShowKey] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string>('');
  const [submittingAuth, setSubmittingAuth] = useState<boolean>(false);
  const [isLockedOut, setIsLockedOut] = useState<boolean>(false);
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(0);

  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [loading, setLoading] = useState<boolean>(false);

  const [stats, setStats] = useState({
    stores: 0,
    users: 0,
    mrr: 0,
    totalGMV: 0,
    pendingPaymentsCount: 0,
    pendingPaymentsUSD: 0,
    blockedUsersCount: 0,
  });
  const [storesList, setStoresList] = useState<any[]>([]);
  const [profilesList, setProfilesList] = useState<any[]>([]);
  const [plansList, setPlansList] = useState<any[]>([]);

  const [formData, setFormData] = useState({
    store_name: '',
    slug: '',
    owner_whatsapp: '',
    description: '',
    aura_plan_id: '',
    special_plan: '',
    logo_url: '',
    banner_url: '',
    owner_mode: 'existing',
    existing_owner_id: '',
    owner_full_name: '',
    owner_email: '',
    owner_password: '',
    owner_phone: '',
  });

  const inactivityTimerRef = useRef<NodeJS.Timeout | null>(null);

  const handleLockVault = useCallback(async (reason?: string) => {
    try {
      await fetch('/api/master/auth', { method: 'DELETE' });
    } catch {}
    setIsAuthenticated(false);
    if (reason) setAuthError(reason);
  }, []);

  const resetInactivityTimer = useCallback(() => {
    if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
    if (isAuthenticated) {
      inactivityTimerRef.current = setTimeout(() => {
        handleLockVault('Sesión cerrada automáticamente por inactividad de 20 minutos.');
      }, INACTIVITY_TIMEOUT_MS);
    }
  }, [isAuthenticated, handleLockVault]);

  useEffect(() => {
    const handleUserActivity = () => resetInactivityTimer();
    window.addEventListener('mousemove', handleUserActivity);
    window.addEventListener('keydown', handleUserActivity);
    window.addEventListener('click', handleUserActivity);

    return () => {
      window.removeEventListener('mousemove', handleUserActivity);
      window.removeEventListener('keydown', handleUserActivity);
      window.removeEventListener('click', handleUserActivity);
      if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
    };
  }, [resetInactivityTimer]);

  // Verificar cookie HttpOnly vigente en servidor
  useEffect(() => {
    const verificarSesion = async () => {
      try {
        const res = await fetch('/api/master/auth', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          setIsAuthenticated(Boolean(data?.authenticated));
        }
      } catch {
        setIsAuthenticated(false);
      } finally {
        setAuthChecking(false);
      }
    };
    verificarSesion();
  }, []);

  // Contador visual de bloqueo
  useEffect(() => {
    if (lockoutSeconds <= 0) {
      setIsLockedOut(false);
      return;
    }
    const timer = setInterval(() => {
      setLockoutSeconds((prev) => {
        if (prev <= 1) {
          setIsLockedOut(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutSeconds]);

  const handleVaultUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLockedOut || submittingAuth) return;

    setAuthError('');
    setSubmittingAuth(true);

    try {
      const res = await fetch('/api/master/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vaultKey: vaultKeyInput.trim(),
          vaultPin: vaultPinInput.trim(),
        }),
      });
      const data = await res.json();

      if (res.ok && data?.authenticated) {
        setIsAuthenticated(true);
        setVaultKeyInput('');
        setVaultPinInput('');
      } else {
        if (res.status === 429 && data?.lockoutSeconds) {
          setIsLockedOut(true);
          setLockoutSeconds(Number(data.lockoutSeconds));
        }
        setAuthError(data?.error || 'Credenciales incorrectas.');
      }
    } catch {
      setAuthError('Error de conexión con el servidor de autenticación.');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const fetchDashboardData = useCallback(async () => {
    try {
      const { count: sCount, data: storesData } = await supabase
        .from('stores')
        .select('*, aura_plans(price)', { count: 'exact' })
        .order('created_at', { ascending: false });

      const { count: uCount, data: profilesData } = await supabase
        .from('profiles')
        .select('*, stores(name)', { count: 'exact' })
        .order('created_at', { ascending: false });

      const { data: plansData } = await supabase
        .from('aura_plans')
        .select('*')
        .eq('is_active', true)
        .order('price', { ascending: true });

      const { data: reservationsData } = await supabase
        .from('reservations')
        .select('*');

      const subscriptionRevenue = storesData?.reduce((acc, store) => {
        const price = store.aura_plans?.price || 0;
        return acc + Number(price);
      }, 0) || 0;

      let auraFeesUSD = 0;
      let pendingFeesCount = 0;
      let pendingFeesUSD = 0;
      let totalGMV = 0;

      if (reservationsData) {
        reservationsData.forEach((r: any) => {
          const price = Number(r.total_price || r.price_usd || 0);
          totalGMV += price;

          const fee = Number(r.unlock_fee_usd) || (price > 0 ? Number((price * 0.05).toFixed(2)) : 0);

          if (
            r.aura_fee_status === 'approved' ||
            r.aura_fee_status === 'paid' ||
            r.status === 'completed' ||
            r.status === 'entregada'
          ) {
            auraFeesUSD += fee;
          } else if (r.aura_fee_status === 'pending' || r.payment_type?.includes('apartado')) {
            pendingFeesCount += 1;
            pendingFeesUSD += fee;
          }
        });
      }

      const blockedUsers = profilesData?.filter((u: any) => Boolean(u.is_blocked)).length || 0;

      setStats({
        stores: sCount || 0,
        users: uCount || 0,
        mrr: Number((subscriptionRevenue + auraFeesUSD).toFixed(2)),
        totalGMV: Number(totalGMV.toFixed(2)),
        pendingPaymentsCount: pendingFeesCount,
        pendingPaymentsUSD: Number(pendingFeesUSD.toFixed(2)),
        blockedUsersCount: blockedUsers,
      });

      if (storesData) setStoresList(storesData);
      if (profilesData) setProfilesList(profilesData);
      if (plansData) setPlansList(plansData);
    } catch (err) {
      console.warn('Error loading master dashboard data:', err);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      fetchDashboardData();
    }
  }, [fetchDashboardData, isAuthenticated, activeTab]);

  const handleCreateEverything = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const res = await fetch('/api/master/create-store', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });
      const data = await res.json();

      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'No se pudo registrar la tienda.');
      }

      toast.success(`Tienda "${formData.store_name}" registrada.`);
      setFormData({
        store_name: '', slug: '', owner_whatsapp: '', description: '', aura_plan_id: '', special_plan: '', logo_url: '', banner_url: '',
        owner_mode: 'existing', existing_owner_id: '', owner_full_name: '', owner_email: '', owner_password: '', owner_phone: ''
      });
      setActiveTab('stores');
    } catch (error: any) {
      toast.error('Error: ' + error.message);
    } finally {
      setLoading(false);
    }
  };

  if (authChecking) {
    return (
      <div className="aura-payres aura-light">
        <div className="aura-payres__card" style={{ maxWidth: 320 }}>
          <span className="aura-payres__icon aura-payres__icon--sky">
            <Shield size={24} />
          </span>
          <p className="aura-payres__sub">Verificando bóveda...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="aura-payres aura-light">
        <div className="aura-auth__card" style={{ width: '100%', maxWidth: 420 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <span className="aura-master-side__mark" style={{ width: 42, height: 42 }}>
              <Shield size={20} />
            </span>
            <div>
              <h1 className="aura-auth__title" style={{ fontSize: '1.25rem' }}>
                Aura Master
              </h1>
              <span style={{ fontSize: '0.76rem', color: 'var(--aura-ink-muted)' }}>
                Acceso administrativo
              </span>
            </div>
          </div>

          <div className="aura-master-vault-note">
            <span className="aura-master-vault-note__head">
              <KeyRound size={13} />
              Verificación en servidor
            </span>
            <span>Sesión firmada con cierre automático por inactividad.</span>
          </div>

          <form onSubmit={handleVaultUnlock} className="aura-auth__form">
            {authError && (
              <div className="ui-merror">
                <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                <span>{authError}</span>
              </div>
            )}

            <div className="aura-field">
              <label className="aura-field__label">Llave HQ</label>
              <div className="aura-field__wrap">
                <input
                  type={showKey ? 'text' : 'password'}
                  disabled={isLockedOut || submittingAuth}
                  required
                  placeholder="AURA-HQ-2026-..."
                  value={vaultKeyInput}
                  onChange={(e) => setVaultKeyInput(e.target.value)}
                  className="ui-input aura-field__input-pass"
                />
                <button
                  type="button"
                  onClick={() => setShowKey(!showKey)}
                  className="aura-field__eye"
                  aria-label={showKey ? 'Ocultar' : 'Mostrar'}
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div className="aura-field">
              <label className="aura-field__label">PIN (6 dígitos)</label>
              <input
                type="password"
                maxLength={6}
                disabled={isLockedOut || submittingAuth}
                required
                placeholder="••••••"
                value={vaultPinInput}
                onChange={(e) => setVaultPinInput(e.target.value.replace(/\D/g, ''))}
                className="ui-input aura-master-pin"
              />
            </div>

            <button
              type="submit"
              disabled={isLockedOut || submittingAuth || !vaultKeyInput || vaultPinInput.length !== 6}
              className="ui-btn ui-btn--celestial"
            >
              {isLockedOut ? (
                <>
                  <Clock size={16} />
                  <span>Bloqueado ({lockoutSeconds}s)</span>
                </>
              ) : (
                <>
                  <Lock size={15} />
                  <span>{submittingAuth ? 'Verificando...' : 'Desbloquear'}</span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="aura-master aura-light">
      <MasterSidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        handleLogout={() => handleLockVault('Sesión cerrada correctamente.')}
        pendingPaymentsCount={stats.pendingPaymentsCount}
      />

      <main className="aura-master__main">
        {activeTab === 'dashboard' && (
          <TabDashboard stats={stats} onNavigateTab={setActiveTab} />
        )}

        {activeTab === 'payments' && <TabPayments />}

        {activeTab === 'users' && (
          <TabUsers profilesList={profilesList} onRefresh={fetchDashboardData} />
        )}

        {activeTab === 'lost-demand' && <TabLostDemand />}

        {activeTab === 'create' && (
          <TabCreate
            formData={formData}
            setFormData={setFormData}
            handleCreateEverything={handleCreateEverything}
            loading={loading}
            plansList={plansList}
            profilesList={profilesList}
          />
        )}

        {activeTab === 'pricing' && <TabPricing />}

        {activeTab === 'stores' && <TabStores storesList={storesList} onRefresh={fetchDashboardData} />}
      </main>
    </div>
  );
}
