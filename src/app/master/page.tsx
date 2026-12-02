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
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-mono tracking-widest uppercase">Verificando Credenciales de Bóveda...</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-slate-950 via-[#030812] to-slate-950 flex items-center justify-center p-4 relative overflow-hidden">
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-10 right-10 w-80 h-80 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="max-w-md w-full bg-slate-900/90 backdrop-blur-xl border border-slate-800 rounded-3xl p-8 shadow-2xl relative z-10 space-y-6">
          <div className="text-center space-y-2">
            <div className="w-16 h-16 rounded-2xl bg-emerald-950/80 border border-emerald-500/40 text-[#00ffb2] mx-auto flex items-center justify-center shadow-[0_0_30px_rgba(0,255,178,0.25)]">
              <Shield size={32} />
            </div>
            <h1 className="text-xl font-black text-white tracking-tight">
              Aura Central Operations
            </h1>
            <p className="text-xs text-slate-400">
              Terminal de Control Ejecutivo y Bóveda de Liquidación
            </p>
          </div>

          <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-2xl text-[11px] text-slate-400 space-y-1">
            <div className="flex items-center gap-1.5 text-emerald-400 font-bold">
              <KeyRound size={13} />
              <span>Acceso de Alta Seguridad (Verificación en Servidor)</span>
            </div>
            <p className="text-slate-400 leading-relaxed">
              Las credenciales se verifican exclusivamente en el servidor mediante cookie HttpOnly firmada.
            </p>
          </div>

          <form onSubmit={handleVaultUnlock} className="space-y-4">
            {authError && (
              <div className="p-3 bg-red-950/80 border border-red-500/40 rounded-xl text-xs text-red-200 flex items-center gap-2 animate-shake">
                <AlertTriangle size={16} className="text-red-400 shrink-0" />
                <span>{authError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider block">
                Llave Criptográfica HQ (Master Vault Key)
              </label>
              <div className="relative">
                <input
                  type={showKey ? 'text' : 'password'}
                  disabled={isLockedOut || submittingAuth}
                  required
                  placeholder="AURA-HQ-2026-..."
                  value={vaultKeyInput}
                  onChange={e => setVaultKeyInput(e.target.value)}
                  className="w-full p-3 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-600 outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 font-mono disabled:opacity-50"
                />
                <button
                  type="button"
                  onClick={() => setShowKey(!showKey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider block">
                PIN de Bóveda de 6 Dígitos (Executive PIN)
              </label>
              <input
                type="password"
                maxLength={6}
                disabled={isLockedOut || submittingAuth}
                required
                placeholder="••••••"
                value={vaultPinInput}
                onChange={e => setVaultPinInput(e.target.value.replace(/\D/g, ''))}
                className="w-full p-3 bg-slate-950 border border-slate-800 rounded-xl text-center text-lg tracking-[0.5em] text-white placeholder-slate-600 outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 font-mono disabled:opacity-50"
              />
            </div>

            <button
              type="submit"
              disabled={isLockedOut || submittingAuth || !vaultKeyInput || vaultPinInput.length !== 6}
              className="w-full cursor-pointer py-3.5 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs uppercase tracking-wider transition shadow-lg shadow-emerald-500/20 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {isLockedOut ? (
                <>
                  <Clock size={16} />
                  <span>Bloqueado ({lockoutSeconds}s)</span>
                </>
              ) : (
                <>
                  <Lock size={16} />
                  <span>{submittingAuth ? 'Verificando...' : 'Desbloquear Bóveda Central'}</span>
                </>
              )}
            </button>
          </form>

          <div className="text-center pt-2 border-t border-slate-800/80">
            <span className="text-[10px] text-slate-500">
              Protección anti-intrusión activa • Cierre automático tras 20m de inactividad
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 flex">
      <MasterSidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        handleLogout={() => handleLockVault('Sesión cerrada correctamente.')}
        pendingPaymentsCount={stats.pendingPaymentsCount}
      />

      <main className="flex-1 p-6 lg:p-8 w-full overflow-y-auto">
        {activeTab === 'dashboard' && (
          <TabDashboard stats={stats} onNavigateTab={setActiveTab} />
        )}

        {activeTab === 'payments' && (
          <TabPayments />
        )}

        {activeTab === 'users' && (
          <TabUsers profilesList={profilesList} onRefresh={fetchDashboardData} />
        )}

        {activeTab === 'lost-demand' && (
          <TabLostDemand />
        )}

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

        {activeTab === 'stores' && <TabStores storesList={storesList} />}
      </main>
    </div>
  );
}
