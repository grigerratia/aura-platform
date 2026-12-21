'use client';
import { Settings as SettingsTabIcon } from 'lucide-react';
import StoreSettingsPanel from '@/components/merchant/StoreSettingsPanel';
import { getAuthHeaders } from '@/lib/clientAuth';

import { useFeedback } from '@/components/ui/FeedbackProvider';
import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { useRouter } from 'next/navigation';
import { Reservation, Store, CategoryArchetype } from '@/types';
import { getArchetypeConfig, refundFeeToWallet, logLostDemand } from '@/lib/monetization';
import { computeDiscountEndsAt, FlashDurationKey, isFlashOfferExpired } from '@/lib/flashDeals';
import { getOrderTimeDisplay } from '@/lib/reservations';
import { PUBLIC_STORE_COLUMNS } from '@/lib/storeStatus';
import { AURA_OFFICIAL_CATEGORIES } from '@/lib/categories';
import { useGameSound } from '@/hooks/useGameSound';
import {
  Package, Plus, Trash2, Loader2,
  CheckCircle2, AlertCircle, LogOut,
  Clock, Check, X, QrCode, Printer,
  Flame, ArrowRight, TrendingUp, Users, Smartphone,
  ShieldCheck, Zap, Crown, Award, Layers, Sparkles, Lock, ArrowUpRight,
  Upload, Image as ImageIcon, Camera, Compass, Radio, MessageSquarePlus as EncargoIcon,
  Edit, Ticket
} from 'lucide-react';
import Link from 'next/link';
import AuraLogo from '@/components/ui/AuraLogo';
import EncargoMerchantWidget from '@/components/merchant/EncargoMerchantWidget';
import QRCodeView from '@/components/QRCodeView';
import ProductFormModal from '@/components/merchant/ProductFormModal';
import './dashboard.css';

export default function OwnerDashboard() {
  const { toast, confirm } = useFeedback();
  const router = useRouter();
  const { playAlertChime, playUnlockSuccess, playTap } = useGameSound();

  const [storeId, setStoreId] = useState<string | null>(null);
  const [store, setStore] = useState<Store | null>(null);
  const [activeTab, setActiveTab] = useState<'reservations' | 'history' | 'inventory' | 'qr' | 'encargo' | 'settings'>('reservations');
  const [loading, setLoading] = useState(true);
  const [openEncargoCount, setOpenEncargoCount] = useState(0);
  const [liveBcvRate, setLiveBcvRate] = useState<number>(500);
  const [preservedExtraVariants, setPreservedExtraVariants] = useState<{ label: string; options: string[] }[]>([]);
  const [preservedExtraSpecs, setPreservedExtraSpecs] = useState<Record<string, any>>({});

  useEffect(() => {
    fetch('/api/tasa')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.tasa && Number(d.tasa) > 0) setLiveBcvRate(Number(d.tasa));
      })
      .catch(() => {});
  }, []);

  // Inventario
  const [products, setProducts] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [globalResults, setGlobalResults] = useState<any[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [editingStoreProductId, setEditingStoreProductId] = useState<string | null>(null);
  const [inventoryFilter, setInventoryFilter] = useState<'all' | 'active' | 'paused'>('all');

  // Reservas
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [pinInput, setPinInput] = useState('');
  const [pinSuccessMessage, setPinSuccessMessage] = useState<string | null>(null);

  // Verificación Rápida B2B
  const [showVerifyModal, setShowVerifyModal] = useState(false);
  const [verifyForm, setVerifyForm] = useState({
    storefront_photo_url: '',
    rif_or_id_number: '',
    instagram_handle: ''
  });
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [uploadingStorefront, setUploadingStorefront] = useState(false);

  // Modo Mostrador (PIN)
  const [showPinModal, setShowPinModal] = useState(false);
  const [cashierPin, setCashierPin] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Formulario Adaptativo Multi-Rubro
  const [formData, setFormData] = useState<{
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
    // Distinción de Canales: Explorar, Rebajas y Circulos
    has_discount: boolean;
    discount_duration: FlashDurationKey;
    discount_ends_at?: string | null;
    is_wholesale: boolean;
    wholesale_min_units: number;
    wholesale_price: string;
  }>({
    product_id: '',
    name: '',
    description: '',
    brand: '',
    imageUrl: '',
      gallery: [],
    category: 'Moda',
    subcategory: 'Calzado',
    category_archetype: 'RETAIL_STANDARD',
    price: '',
    regular_price: '',
    sale_price: '',
    stock: 10,
    variant_label: '',
    variant_options: '',
    spec_1_label: 'Conectividad / Material',
    spec_1_val: '',
    spec_2_label: 'Garantía / Modelo',
    spec_2_val: '',
    auto_confirm_stock: false,
    stock_quota: 10,
    stock_status: 'available',
    is_clearance: false,
    is_sponsored: false,
    is_active: true,
    has_discount: false,
    discount_duration: 'none',
    discount_ends_at: null,
    is_wholesale: false,
    wholesale_min_units: 6,
    wholesale_price: ''
  });

  const fetchInventory = useCallback(async (sId: string) => {
    const { data, error } = await supabase
      .from('store_products')
      .select(`
        *,
        products (*)
      `)
      .eq('store_id', sId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Error al cargar inventario:', error);
      return;
    }

    if (data) {
      const mapped = data.map((item: any) => ({
        ...item,
        products: item.products ? {
          ...item.products,
          category_archetype: item.products.archetype || item.products.category_archetype || 'RETAIL_STANDARD'
        } : null
      }));
      setProducts(mapped);
    }
  }, []);

  const fetchReservations = useCallback(async (sId: string) => {
    try {
      let data: any[] | null = null;
      let error: any = null;

      // Intentar traer con relación de productos para obtener nombre y foto del producto
      const resWithProducts = await supabase
        .from('reservations')
        .select('*, products(name, image_url, category_archetype)')
        .eq('store_id', sId)
        .order('created_at', { ascending: false });

      if (!resWithProducts.error && resWithProducts.data) {
        data = resWithProducts.data;
      } else {
        const fallback = await supabase
          .from('reservations')
          .select('*')
          .eq('store_id', sId)
          .order('created_at', { ascending: false });
        data = fallback.data;
        error = fallback.error;
      }

      if (error) {
        console.error('Error cargando reservas en dashboard:', error);
        return;
      }

      if (data) {
        const mapped: Reservation[] = data.map((r: any) => {
          const priceUsd = Number(r.total_price || r.price_usd || 0);
          const bcvRate = Number(r.bcv_rate || r.tasa || liveBcvRate || 500);
          return {
            ...r,
            id: r.id,
            pin: r.pin_code || r.pin || '0000',
            pin_code: r.pin_code || r.pin || '0000',
            store_id: r.store_id,
            store_name: store?.name || 'Mi Tienda',
            product_id: r.product_id,
            product_name: r.products?.name || r.product_name || 'Producto Apartado',
            product_image: r.products?.image_url || r.products?.imageUrl || r.product_image || r.image_url,
            selected_size: r.selected_size || 'Única',
            category_archetype: r.products?.category_archetype || r.products?.archetype || r.category_archetype || 'RETAIL_STANDARD',
            price_usd: priceUsd,
            total_price: priceUsd,
            unlock_fee_usd: Number(r.unlock_fee_usd || 0),
            store_pay_balance_usd: Number(r.store_pay_balance_usd ?? priceUsd),
            paid_with_wallet: Boolean(r.paid_with_wallet),
            price_ves: Number((priceUsd * bcvRate).toFixed(2)),
            tasa: bcvRate,
            bcv_rate: bcvRate,
            customer_name: r.customer_name,
            customer_phone: r.customer_phone,
            status: r.status,
            expires_at: r.expires_at,
            created_at: r.created_at,
            payment_type: r.payment_type,
            current_step: r.current_step,
            payment_reference: r.payment_reference || (r.customer_phone?.includes('REF:') || r.customer_phone?.includes('PAGO_MOVIL') ? 'Sí' : undefined),
          };
        });
        setReservations(mapped);
        return;
      }
    } catch (err) {
      console.error('Excepción en fetchReservations:', err);
    }
  }, [store?.name, liveBcvRate]);

  const checkUser = useCallback(async () => {
    let user: any = null;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      user = session?.user;
      if (!user) {
        const { data: userData } = await supabase.auth.getUser();
        user = userData?.user;
      }
    } catch (err) {
      console.error('Error obteniendo sesión en dashboard:', err);
    }

    if (!user) return router.push('/negocios');

    const { data: userProfile } = await supabase
      .from('profiles')
      .select('store_id, role, is_blocked, block_reason')
      .eq('id', user.id)
      .maybeSingle();

    if (userProfile?.is_blocked) {
      toast.error(userProfile.block_reason || 'Tu cuenta de comercio está suspendida.');
      await supabase.auth.signOut();
      router.push('/negocios');
      return;
    }

    // 1. Cargar tienda completa desde servidor (/api/merchant/store-settings incluye PIN y estado SPIDI aún tras RLS Fase 3)
    let targetStoreData: any = null;
    try {
      const settingsRes = await fetch('/api/merchant/store-settings', {
        headers: await getAuthHeaders(),
        cache: 'no-store',
      });
      if (settingsRes.ok) {
        const settingsJson = await settingsRes.json();
        if (settingsJson?.store?.id) {
          targetStoreData = settingsJson.store;
        }
      }
    } catch {}

    if (!targetStoreData) {
      const { data: storeByOwner } = await supabase
        .from('stores')
        .select(PUBLIC_STORE_COLUMNS)
        .eq('owner_id', user.id)
        .limit(1)
        .maybeSingle();

      if (storeByOwner) {
        targetStoreData = storeByOwner;
      } else if (userProfile?.store_id) {
        const { data: storeData } = await supabase
          .from('stores')
          .select(PUBLIC_STORE_COLUMNS)
          .eq('id', userProfile.store_id)
          .maybeSingle();

        if (storeData) {
          targetStoreData = storeData;
        }
      }
    }

    if (targetStoreData) {
      setStoreId(targetStoreData.id);
      setStore(targetStoreData as Store);

      await supabase.from('profiles').upsert({
        id: user.id,
        role: 'owner',
        store_id: targetStoreData.id,
        full_name: user.user_metadata?.full_name || 'Comerciante Aura'
      });

      await Promise.all([
        fetchInventory(targetStoreData.id),
        fetchReservations(targetStoreData.id)
      ]);
    } else {
      router.push('/negocios');
    }
    setLoading(false);
  }, [router, fetchInventory, fetchReservations]);

  useEffect(() => {
    checkUser();
  }, [checkUser]);

  // Suscripción en tiempo real y sondeo de reservas para el dueño
  useEffect(() => {
    if (!storeId) return;

    // A. Suscripción en tiempo real con Postgres Changes
    const channel = supabase
      .channel(`dashboard_reservations_${storeId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reservations', filter: `store_id=eq.${storeId}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            playAlertChime();
          }
          fetchReservations(storeId);
        }
      )
      .subscribe();

    // B. Sondeo ligero de respaldo cada 12 segundos (Realtime dispara al instante; se pausa en segundo plano)
    const pollInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchReservations(storeId);
    }, 12000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(pollInterval);
    };
  }, [storeId, fetchReservations]);

  // Solicitudes abiertas del Encargo en tiempo real
  useEffect(() => {
    const fetchEncargoCount = async () => {
      try {
        const { count } = await supabase
          .from('encargo_requests')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'OPEN');
        setOpenEncargoCount(count || 0);
      } catch {}
    };

    fetchEncargoCount();

    const channel = supabase
      .channel('dashboard_encargo_count_live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'encargo_requests' },
        () => {
          fetchEncargoCount();
        }
      )
      .subscribe();

    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchEncargoCount();
    }, 20000);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, []);

  // Buscar en catálogo global
  useEffect(() => {
    const delayDebounceFn = setTimeout(async () => {
      if (searchTerm.length > 2) {
        const { data } = await supabase
          .from('products')
          .select('*')
          .ilike('name', `%${searchTerm}%`)
          .limit(5);
        setGlobalResults(data || []);
      } else {
        setGlobalResults([]);
      }
    }, 300);
    return () => clearTimeout(delayDebounceFn);
  }, [searchTerm]);

  // Semáforo de Acción sincronizado por servidor (/api/mostrador/action) para descuento real de stock y RLS Fase 3
  const handleUpdateReservationStatus = async (
    reservation: Reservation, 
    newStatus: 'confirmed' | 'ultimo_par' | 'cancelled'
  ) => {
    try {
      const tiendaObjetivoId = reservation.store_id || storeId;
      if (!tiendaObjetivoId) return;

      const action =
        newStatus === 'cancelled'
          ? 'stock_out'
          : newStatus === 'ultimo_par'
          ? 'stock_last_unit'
          : 'stock_confirm';

      const targetDbStatus =
        newStatus === 'cancelled'
          ? 'cancelled'
          : newStatus === 'ultimo_par'
          ? 'ultimo_par'
          : 'STOCK_VERIFIED';

      const isValidUUID = Boolean(reservation.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reservation.id));
      const targetPin = reservation.pin_code || reservation.pin;

      setReservations((prev) =>
        prev.map((r) =>
          (isValidUUID && r.id === reservation.id) || (targetPin && (r.pin === targetPin || r.pin_code === targetPin))
            ? { ...r, status: targetDbStatus, ...(newStatus === 'ultimo_par' ? { payment_type: 'ultimo_par' } : {}) }
            : r
        )
      );

      const res = await fetch('/api/mostrador/action', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action,
          storeId: tiendaObjetivoId,
          reservationId: reservation.id,
          pin: targetPin,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'No se pudo procesar la acción de stock.');
      }

      if (storeId) {
        fetchReservations(storeId);
        fetchInventory(storeId);
      }
    } catch (err: any) {
      toast.error('Error al actualizar reserva: ' + err.message);
      if (storeId) fetchReservations(storeId);
    }
  };

  // Cancelar reserva cuando el cliente se quedó en selección de 3h o 7d por inactividad (en servidor)
  const handleCancelWaitingReservation = async (reservation: Reservation) => {
    if (!(await confirm({ title: 'Cancelar solicitud', message: `¿Cancelar "${reservation.product_name}" por inactividad? El stock se liberará si era última unidad.`, confirmText: 'Cancelar solicitud', danger: true }))) {
      return;
    }

    try {
      const tiendaObjetivoId = reservation.store_id || storeId;
      const res = await fetch('/api/mostrador/action', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'cancel_waiting',
          storeId: tiendaObjetivoId,
          reservationId: reservation.id,
          pin: reservation.pin_code || reservation.pin,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        toast.error(data?.error || 'No se pudo cancelar la solicitud.');
        return;
      }

      if (storeId) {
        await fetchReservations(storeId);
        await fetchInventory(storeId);
      }
    } catch (err: any) {
      console.error('Error cancelando reserva por inactividad:', err);
      toast.error('Error al cancelar la solicitud: ' + err.message);
    }
  };

  // Validar PIN en caja
  const handleValidatePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim()) return;

    const cleanPin = pinInput.trim().replace('#', '');
    let target = reservations.find(r => r.pin === cleanPin || r.pin_code === cleanPin);

    if (!target) {
      try {
        // 1. Buscar en reservations por PIN y storeId
        let query = supabase.from('reservations').select('*').eq('pin_code', cleanPin);
        if (storeId) {
          query = query.eq('store_id', storeId);
        }
        const { data: dbMatch } = await query
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        // Se mantiene el aislamiento estricto por storeId para no cruzar reservas de otra tienda

        if (dbMatch) {
          target = {
            id: dbMatch.id,
            pin: dbMatch.pin_code,
            pin_code: dbMatch.pin_code,
            customer_name: dbMatch.customer_name || 'Comprador Explorar',
            customer_phone: dbMatch.customer_phone || '',
            product_name: dbMatch.product_name || 'Producto en Tienda',
            product_image: dbMatch.image_url || null,
            store_name: store?.name || 'Mi Tienda',
            price_usd: Number(dbMatch.total_price || dbMatch.price_usd || 0),
            price_ves: Number((dbMatch.total_price || dbMatch.price_usd || 0) * (dbMatch.bcv_rate || tasaUsed || 55)),
            tasa: Number(dbMatch.bcv_rate || tasaUsed || 55),
            status: dbMatch.status,
            store_id: dbMatch.store_id,
            product_id: dbMatch.product_id,
            created_at: dbMatch.created_at,
            expires_at: dbMatch.expires_at,
          };
        }
      } catch (e) {
        console.warn('Error buscando PIN en Supabase:', e);
      }
    }

    if (target) {
      try {
        const targetPin = target.pin || target.pin_code || cleanPin;
        const effectiveStoreId = storeId || target.store_id;

        const apiRes = await fetch('/api/mostrador/action', {
          method: 'POST',
          headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            action: 'complete_sale',
            storeId: effectiveStoreId,
            reservationId: target.id,
            pin: targetPin,
          }),
        });
        const apiData = await apiRes.json();
        if (!apiRes.ok || !apiData.success) {
          throw new Error(apiData?.error || 'No se pudo completar la entrega.');
        }

        // Cerrar únicamente la cotización de Encargo correspondiente a este PIN
        if (effectiveStoreId && targetPin) {
          await supabase
            .from('encargo_quotes')
            .update({ status: 'COMPLETED' })
            .eq('store_id', effectiveStoreId)
            .eq('pin_code', targetPin)
            .eq('status', 'ACCEPTED_BY_BUYER');
        }

        if (typeof window !== 'undefined') {
          if (typeof apiData.newPoints === 'number') {
            window.dispatchEvent(
              new CustomEvent('aura_trust_score_updated', { detail: { score: apiData.newPoints } })
            );
          }
          window.dispatchEvent(new CustomEvent('aura_ticket_completed', {
            detail: { reservation: { ...target, status: 'completed' } }
          }));
        }

        const ptsTxt = apiData.pointsAwarded > 0 ? ` (+${apiData.pointsAwarded} Puntos Aura)` : '';
        setPinSuccessMessage(`✓ Venta cobrada y entregada: PIN #${cleanPin} (${target.customer_name})${ptsTxt}.`);
        setPinInput('');
        if (storeId) fetchReservations(storeId);
      } catch (err: any) {
        console.error('Error al validar PIN:', err);
        toast.error('Error inesperado: ' + err.message);
      }
    } else {
      toast.error('PIN no encontrado o expirado.');
    }
  };

  // Cobro directo en caja de una reserva confirmada (con confirmación previa para evitar entregas accidentales)
  const handleCompleteReservation = async (reservation: Reservation) => {
    const targetPin = reservation.pin || reservation.pin_code;
    const confirmed = await confirm({
      title: 'Confirmar cobro y entrega',
      message: `¿Confirmas la entrega de "${reservation.product_name}" (PIN #${targetPin}) a ${reservation.customer_name}?`,
      confirmText: 'Confirmar entrega',
    });
    if (!confirmed) return;

    try {
      const effectiveStoreId = storeId || reservation.store_id;

      const apiRes = await fetch('/api/mostrador/action', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'complete_sale',
          storeId: effectiveStoreId,
          reservationId: reservation.id,
          pin: targetPin,
        }),
      });
      const apiData = await apiRes.json();
      if (!apiRes.ok || !apiData.success) {
        toast.error(apiData?.error || 'Error al completar reserva.');
        return;
      }

      if (typeof window !== 'undefined') {
        if (typeof apiData.newPoints === 'number') {
          window.dispatchEvent(
            new CustomEvent('aura_trust_score_updated', { detail: { score: apiData.newPoints } })
          );
        }
        window.dispatchEvent(
          new CustomEvent('aura_ticket_completed', {
            detail: { reservation: { ...reservation, status: 'completed' } },
          })
        );
      }

      const ptsTxt = apiData.pointsAwarded > 0 ? ` (+${apiData.pointsAwarded} Puntos Aura)` : '';
      setPinSuccessMessage(`Venta cobrada y entregada: PIN #${targetPin} (${reservation.customer_name})${ptsTxt}.`);
      if (storeId) fetchReservations(storeId);
    } catch (err: any) {
      console.error('Error completando reserva:', err);
      toast.error('Error inesperado: ' + err.message);
    }
  };

  // Garantía de asistencia: liberar reserva y acreditar tarifa Aura pagada a la Billetera en servidor
  const handleAttendedNoSale = async (res: Reservation) => {
    const wasFeePaid =
      res.aura_fee_status === 'paid' ||
      res.spidi_split_status === 'paid' ||
      res.spidi_split_status === 'accredited' ||
      res.spidi_status === 'paid' ||
      res.spidi_status === 'accredited';
    const feeToRefund = wasFeePaid && Number(res.unlock_fee_usd || 0) > 0 ? Number(res.unlock_fee_usd) : 0;

    const confirmMessage =
      feeToRefund > 0
        ? `¿Confirmar asistencia sin compra? Se liberará el producto y se acreditarán ${feeToRefund.toFixed(2)} USD a la Billetera Aura del cliente.`
        : '¿Confirmar asistencia sin compra y liberar esta reserva gratuito (3h)?';

    if (!(await confirm({ title: 'Liberar stock', message: confirmMessage, confirmText: 'Liberar stock', danger: true }))) return;

    try {
      const effectiveStoreId = storeId || res.store_id;
      const apiRes = await fetch('/api/mostrador/action', {
        method: 'POST',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          action: 'attended_no_sale',
          storeId: effectiveStoreId,
          reservationId: res.id,
          pin: res.pin || res.pin_code,
        }),
      });
      const apiData = await apiRes.json();
      if (!apiRes.ok || !apiData.success) {
        throw new Error(apiData?.error || 'No se pudo liberar la reserva.');
      }

      if (typeof window !== 'undefined' && Number(apiData.creditedUsd || 0) > 0) {
        window.dispatchEvent(new CustomEvent('aura_wallet_updated'));
      }

      if (Number(apiData.creditedUsd || 0) > 0) {
        toast.success(`Stock liberado. ${Number(apiData.creditedUsd).toFixed(2)} USD acreditados a la Billetera del cliente.`);
      } else {
        toast.success('Reserva liberada (pase gratuito sin cobro previo).');
      }

      if (storeId) {
        fetchReservations(storeId);
        fetchInventory(storeId);
      }
    } catch (err: any) {
      toast.error('Error al liberar stock: ' + err.message);
    }
  };

  // Subir una o varias imágenes a Supabase Storage (máx. 5 por producto)
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const existentes = Array.from(
      new Set([formData.imageUrl, ...(formData.gallery || [])].filter((u): u is string => Boolean(u && u.trim())))
    );
    const espacio = Math.max(0, 5 - existentes.length);
    if (espacio === 0) {
      toast.error('Máximo 5 fotos por producto.');
      return;
    }

    const seleccionados = files.slice(0, espacio);
    setUploadingImage(true);
    try {
      await supabase.auth.getSession();
      const nuevasUrls: string[] = [];

      for (const file of seleccionados) {
        if (!file.type.startsWith('image/')) {
          toast.error(`"${file.name}" no es una imagen válida.`);
          continue;
        }
        if (file.size > 8 * 1024 * 1024) {
          toast.error(`"${file.name}" supera los 8MB.`);
          continue;
        }

        const fileExt = file.name.split('.').pop() || 'jpg';
        const cleanFileName = `${storeId || 'tienda'}/${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${fileExt}`;

        const { data, error } = await supabase.storage
          .from('product-images')
          .upload(cleanFileName, file, {
            contentType: file.type || 'image/jpeg',
            cacheControl: '3600',
            upsert: false,
          });

        if (error) {
          console.error('Error al subir imagen a Storage:', error);
          toast.error(`No se pudo subir "${file.name}" (${error.message || 'permisos'}).`);
          continue;
        }

        const { data: publicData } = supabase.storage
          .from('product-images')
          .getPublicUrl(data.path);

        if (publicData?.publicUrl) {
          nuevasUrls.push(publicData.publicUrl);
        }
      }

      if (nuevasUrls.length > 0) {
        setFormData((prev) => {
          const prevFotos = Array.from(
            new Set([prev.imageUrl, ...(prev.gallery || [])].filter((u): u is string => Boolean(u && u.trim())))
          );
          const combinadas = [...prevFotos, ...nuevasUrls].slice(0, 5);
          return {
            ...prev,
            imageUrl: combinadas[0] || '',
            gallery: combinadas,
          };
        });
      }
    } catch (err: any) {
      toast.error('Error al procesar las imágenes: ' + (err.message || 'desconocido'));
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  // Guardar Producto
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeId) return;
    setLoading(true);

    try {
      let currentProductId = formData.product_id;
      const archetypeConfig = getArchetypeConfig(formData.category_archetype);

      let variantsPayload: { label: string; options: string[] }[] = [];
      if (formData.variant_options.trim()) {
        const label = formData.variant_label.trim() || 'Opción / Modelo';
        const parsedOpts = formData.variant_options.split(',').map(s => s.trim()).filter(Boolean);
        if (parsedOpts.length > 0) {
          variantsPayload.push({ label, options: parsedOpts });
        }
        if (editingStoreProductId && preservedExtraVariants.length > 0) {
          variantsPayload.push(...preservedExtraVariants);
        }
      } else if (formData.category_archetype === 'GASTRO_FLASH') {
        variantsPayload = [{ label: 'Modalidad', options: ['En Mesa', 'Para Llevar'] }];
      } else if (formData.category_archetype === 'VEHICLES_CLASSIFIED') {
        variantsPayload = [{ label: 'Transmisión', options: ['Automática', 'Sincrónica'] }];
      }

      const specsPayload: Record<string, any> = editingStoreProductId
        ? { ...preservedExtraSpecs }
        : {};
      if (formData.spec_1_val.trim()) {
        const key = formData.spec_1_label.trim() || 'especificacion_1';
        specsPayload[key] = formData.spec_1_val.trim();
      }
      if (formData.spec_2_val.trim()) {
        const key = formData.spec_2_label.trim() || 'especificacion_2';
        specsPayload[key] = formData.spec_2_val.trim();
      }

      const priceNum = parseFloat(formData.price);
      if (!Number.isFinite(priceNum) || priceNum <= 0) {
        toast.error('Ingresa un precio regular válido mayor a $0.');
        setLoading(false);
        return;
      }

      // Límite de 30 productos para Plan Vitrina al crear nuevos artículos
      if (!editingStoreProductId && (!store?.plan_tier || store.plan_tier === 'VITRINA_20') && products.length >= 30) {
        toast.error('El Plan Vitrina permite hasta 30 productos activos. Actualiza a Acelerador para inventario ilimitado.');
        setLoading(false);
        return;
      }

      if (formData.is_sponsored && Number(store?.ad_credits_usd || 0) <= 0) {
        toast.error('No tienes créditos Aura Ads disponibles para activar el impulso patrocinado.');
        setLoading(false);
        return;
      }

      const regularPriceNum = priceNum;
      const salePriceNum = formData.sale_price ? parseFloat(formData.sale_price) : null;

      if (formData.has_discount && (!salePriceNum || salePriceNum <= 0 || salePriceNum >= regularPriceNum)) {
        toast.error('El precio de oferta debe ser mayor a $0 y menor al precio regular.');
        setLoading(false);
        return;
      }

      const hasDiscount = Boolean(formData.has_discount && salePriceNum && salePriceNum < regularPriceNum);
      const finalAuraPrice = hasDiscount && salePriceNum ? salePriceNum : priceNum;
      const discountEndsAt = hasDiscount
        ? computeDiscountEndsAt(formData.discount_duration || 'none', formData.discount_ends_at)
        : null;

      const rawFee = finalAuraPrice * 0.04;
      const unlockFeeCalculated = hasDiscount
        ? Math.min(25, Math.max(0.5, Number(rawFee.toFixed(2))))
        : 0;

      const discountPercent =
        hasDiscount && regularPriceNum > finalAuraPrice
          ? Math.round(((regularPriceNum - finalAuraPrice) / regularPriceNum) * 100)
          : 0;

      const isWholesale = Boolean(formData.is_wholesale);
      const wholesaleMinUnits = isWholesale ? (Number(formData.wholesale_min_units) || 6) : 1;
      const wholesalePriceNum = isWholesale && formData.wholesale_price ? parseFloat(formData.wholesale_price) : null;

      // Respaldo estructural en specs para soporte retrocompatible
      specsPayload.is_wholesale = isWholesale;
      specsPayload.wholesale_min_units = wholesaleMinUnits;
      if (wholesalePriceNum) specsPayload.wholesale_price_usd = wholesalePriceNum;
      specsPayload.has_discount = hasDiscount;
      specsPayload.discount_ends_at = discountEndsAt;
      const cleanGallery = Array.from(
        new Set([formData.imageUrl, ...(formData.gallery || [])].filter((u): u is string => Boolean(u && u.trim())))
      ).slice(0, 5);
      if (cleanGallery.length > 0) {
        specsPayload.gallery = cleanGallery;
      }

      const parsedStock = Number(formData.stock);
      const finalStock =
        Number.isFinite(parsedStock) && parsedStock >= 0
          ? Math.trunc(parsedStock)
          : formData.stock_status === 'available'
          ? 10
          : formData.stock_status === 'last_units'
          ? 2
          : 0;
      const effectiveIsActive = finalStock > 0 ? Boolean(formData.is_active) : false;

      if (editingStoreProductId) {
        // MODO EDICIÓN GARANTIZADO: Actualizar producto base en products sin duplicar en store_products
        let targetProdId = currentProductId;
        if (!targetProdId) {
          const { data: spItem } = await supabase
            .from('store_products')
            .select('product_id')
            .eq('id', editingStoreProductId)
            .maybeSingle();
          targetProdId = spItem?.product_id;
        }

        if (targetProdId) {
          const baseProductUpdate: Record<string, any> = {
            name: formData.name,
            description: formData.description.trim() || null,
            brand: formData.brand.trim() || null,
            image_url: formData.imageUrl.trim() || null,
            category: formData.category,
            subcategory: formData.subcategory?.trim() || null,
            category_archetype: formData.category_archetype,
            variants: variantsPayload,
            specs: specsPayload,
            regular_price_usd: regularPriceNum,
            aura_price_usd: finalAuraPrice,
            unlock_fee_usd: unlockFeeCalculated,
            auto_confirm_stock: formData.auto_confirm_stock,
            is_sponsored: formData.is_sponsored,
            price: regularPriceNum || finalAuraPrice,
          };
          const { error: pUpdateErr } = await supabase
            .from('products')
            .update(baseProductUpdate)
            .eq('id', targetProdId);
          // Si otro comercio comparte el product_id base, RLS bloquea modificar products pero permite editar tu propio store_products
          if (pUpdateErr) {
            console.warn('Aviso editando products base:', pUpdateErr.message);
          }
        }

        // Actualizar registro existente en store_products (sincronizando columnas principales y metadata para poder apagar Rebajas/Círculos)
        const fullSpUpdate: Record<string, any> = {
          price: finalAuraPrice,
          stock: finalStock,
          has_discount: hasDiscount,
          discount_percent: discountPercent,
          discount_ends_at: discountEndsAt,
          is_wholesale: isWholesale,
          wholesale_min_units: wholesaleMinUnits,
          wholesale_price_usd: wholesalePriceNum,
          is_active: effectiveIsActive,
          metadata: {
            is_wholesale: isWholesale,
            wholesale_min_units: wholesaleMinUnits,
            wholesale_price_usd: wholesalePriceNum,
            has_discount: hasDiscount,
            discount_ends_at: discountEndsAt,
          },
        };

        let { error: spUpdateErr } = await supabase
          .from('store_products')
          .update(fullSpUpdate)
          .eq('id', editingStoreProductId);

        if (spUpdateErr) {
          const fallbackSpUpdate = await supabase
            .from('store_products')
            .update({
              price: finalAuraPrice,
              stock: finalStock,
              discount_percent: discountPercent,
              discount_ends_at: discountEndsAt,
              is_active: effectiveIsActive,
              metadata: fullSpUpdate.metadata,
            })
            .eq('id', editingStoreProductId);
          spUpdateErr = fallbackSpUpdate.error;
        }
        if (spUpdateErr) throw spUpdateErr;

        setPreservedExtraVariants([]);
        setPreservedExtraSpecs({});
        toast.success('Producto actualizado.');
      } else {
        if (!currentProductId) {
          const uniqueSlug = `${formData.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
          const newProductPayload: Record<string, any> = {
            name: formData.name,
            slug: uniqueSlug,
            description: formData.description.trim() || null,
            brand: formData.brand.trim() || null,
            image_url: formData.imageUrl.trim() || null,
            category: formData.category,
            subcategory: formData.subcategory?.trim() || null,
            category_archetype: formData.category_archetype,
            variants: variantsPayload,
            specs: specsPayload,
            regular_price_usd: regularPriceNum,
            aura_price_usd: finalAuraPrice,
            unlock_fee_usd: unlockFeeCalculated,
            auto_confirm_stock: formData.auto_confirm_stock,
            is_sponsored: formData.is_sponsored,
            published_at: new Date().toISOString(),
            price: regularPriceNum || finalAuraPrice,
          };
          const { data: newP, error: pError } = await supabase
            .from('products')
            .insert([newProductPayload])
            .select('id')
            .single();
          if (pError) throw pError;
          currentProductId = newP.id;
        }

        const fullSpInsert: Record<string, any> = {
          store_id: storeId,
          product_id: currentProductId,
          price: finalAuraPrice,
          stock: finalStock,
          has_discount: hasDiscount,
          discount_percent: discountPercent,
          discount_ends_at: discountEndsAt,
          is_wholesale: isWholesale,
          wholesale_min_units: wholesaleMinUnits,
          wholesale_price_usd: wholesalePriceNum,
          is_active: effectiveIsActive,
          metadata: {
            is_wholesale: isWholesale,
            wholesale_min_units: wholesaleMinUnits,
            wholesale_price_usd: wholesalePriceNum,
            has_discount: hasDiscount,
            discount_ends_at: discountEndsAt,
          },
        };

        let { error: spError } = await supabase
          .from('store_products')
          .insert([fullSpInsert]);

        if (spError) {
          const fallbackSpInsert = await supabase
            .from('store_products')
            .insert([{
              store_id: storeId,
              product_id: currentProductId,
              price: finalAuraPrice,
              stock: finalStock,
              discount_percent: discountPercent,
              discount_ends_at: discountEndsAt,
              is_active: effectiveIsActive,
              metadata: fullSpInsert.metadata,
            }]);
          spError = fallbackSpInsert.error;
        }

        if (spError) throw spError;

        toast.success(`Publicado en ${hasDiscount ? 'Rebajas' : 'Explorar'}${isWholesale ? ' y Circulos' : ''}.`);
      }

      setIsAdding(false);
      setEditingStoreProductId(null);
      setFormData({
        product_id: '',
        name: '',
        description: '',
        brand: '',
        imageUrl: '',
      gallery: [],
        category: 'Moda',
        subcategory: 'Calzado',
        category_archetype: 'RETAIL_STANDARD',
        price: '',
        regular_price: '',
        sale_price: '',
        stock: 10,
        variant_label: '',
        variant_options: '',
        spec_1_label: 'Conectividad / Material',
        spec_1_val: '',
        spec_2_label: 'Garantía / Modelo',
        spec_2_val: '',
        auto_confirm_stock: false,
        stock_quota: 10,
        stock_status: 'available',
        is_clearance: false,
        is_sponsored: false,
        is_active: true,
        has_discount: false,
        discount_duration: 'none',
        discount_ends_at: null,
        is_wholesale: false,
        wholesale_min_units: 6,
        wholesale_price: ''
      });
      fetchInventory(storeId);
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  };

  const handleEditProduct = (item: any) => {
    const p = item.products || {};
    setEditingStoreProductId(item.id);
    setSearchTerm(p.name || '');

    let variantLabel = '';
    let variantOpts = '';
    if (p.variants && Array.isArray(p.variants) && p.variants.length > 0) {
      variantLabel = p.variants[0].label || '';
      variantOpts = Array.isArray(p.variants[0].options) ? p.variants[0].options.join(', ') : '';
      setPreservedExtraVariants(p.variants.slice(1));
    } else {
      setPreservedExtraVariants([]);
    }

    let spec1Label = 'Conectividad / Material';
    let spec1Val = '';
    let spec2Label = 'Garantía / Modelo';
    let spec2Val = '';
    const extraSpecs: Record<string, any> = {};
    if (p.specs && typeof p.specs === 'object') {
      const keys = Object.keys(p.specs).filter(k => k !== 'gallery' && !k.startsWith('is_') && !k.startsWith('has_') && !k.includes('wholesale') && k !== 'discount_ends_at');
      if (keys[0]) {
        spec1Label = keys[0];
        spec1Val = String(p.specs[keys[0]] ?? '');
      }
      if (keys[1]) {
        spec2Label = keys[1];
        spec2Val = String(p.specs[keys[1]] ?? '');
      }
      keys.slice(2).forEach((k) => {
        extraSpecs[k] = p.specs[k];
      });
    }
    setPreservedExtraSpecs(extraSpecs);

    const regPrice = p.regular_price_usd || item.price || 0;
    const auraPrice = p.aura_price_usd || item.price || 0;
    const existingEndsAt: string | null =
      item.discount_ends_at || item.metadata?.discount_ends_at || p.specs?.discount_ends_at || null;
    const isExistingValid = Boolean(existingEndsAt && !isFlashOfferExpired(existingEndsAt));
    const hasDiscount = Boolean(
      (item.has_discount || item.discount_percent > 0 || item.metadata?.has_discount || p.has_discount) &&
        (!existingEndsAt || isExistingValid)
    );
    const isWholesale = Boolean(item.is_wholesale || item.metadata?.is_wholesale || p.is_wholesale || p.specs?.is_wholesale);
    const wholesaleMin = item.wholesale_min_units || item.metadata?.wholesale_min_units || p.specs?.wholesale_min_units || 6;
    const wholesalePrice = item.metadata?.wholesale_price_usd || p.specs?.wholesale_price_usd || '';

    setFormData({
      product_id: p.id || item.product_id,
      name: p.name || '',
      description: p.description || '',
      brand: p.brand || '',
      imageUrl: p.imageUrl || p.image_url || (Array.isArray(p.specs?.gallery) ? p.specs.gallery[0] : '') || '',
      gallery: Array.from(
        new Set([p.imageUrl, p.image_url, ...(Array.isArray(p.specs?.gallery) ? p.specs.gallery : [])].filter((u): u is string => Boolean(u && u.trim())))
      ).slice(0, 5),
      category: p.category || 'Moda',
      subcategory: p.subcategory || '',
      category_archetype: p.archetype || p.category_archetype || 'RETAIL_STANDARD',
      price: String(regPrice || auraPrice || ''),
      regular_price: String(regPrice || ''),
      sale_price: hasDiscount ? String(auraPrice || '') : '',
      stock: item.stock ?? 10,
      variant_label: variantLabel,
      variant_options: variantOpts,
      spec_1_label: spec1Label,
      spec_1_val: spec1Val,
      spec_2_label: spec2Label,
      spec_2_val: spec2Val,
      auto_confirm_stock: Boolean(p.auto_confirm_stock),
      stock_quota: item.stock ?? 10,
      stock_status: item.stock > 2 ? 'available' : item.stock > 0 ? 'last_units' : 'sold_out',
      is_clearance: Boolean(p.is_clearance),
      is_sponsored: Boolean(p.is_sponsored),
      is_active: Boolean(item.is_active),
      has_discount: hasDiscount,
      discount_duration: hasDiscount && isExistingValid ? 'keep' : 'none',
      discount_ends_at: isExistingValid ? existingEndsAt : null,
      is_wholesale: isWholesale,
      wholesale_min_units: wholesaleMin,
      wholesale_price: String(wholesalePrice || ''),
    });

    setIsAdding(true);
  };

  const handleToggleActive = async (storeProductId: string, currentActive: boolean) => {
    try {
      const nextActive = !currentActive;
      const itemActual = products.find((p) => p.id === storeProductId);
      const stockActual = Number(itemActual?.stock ?? 0);
      const nuevoStock = nextActive && stockActual <= 0 ? 1 : stockActual;

      setProducts((prev) =>
        prev.map((p) =>
          p.id === storeProductId ? { ...p, is_active: nextActive, stock: nuevoStock } : p
        )
      );

      const payload: { is_active: boolean; stock?: number } = { is_active: nextActive };
      if (nextActive && stockActual <= 0) {
        payload.stock = 1;
      }

      const { error } = await supabase
        .from('store_products')
        .update(payload)
        .eq('id', storeProductId);

      if (error) {
        console.error('Error actualizando estado de producto:', error);
        if (storeId) fetchInventory(storeId);
      }
    } catch (err) {
      console.error('Error al pausar/activar producto:', err);
    }
  };

  const deleteProduct = async (id: string) => {
    if (!(await confirm({ title: 'Eliminar producto', message: '¿Eliminar este producto de tu vitrina?', confirmText: 'Eliminar', danger: true }))) return;
    await supabase.from('store_products').delete().eq('id', id);
    if (storeId) fetchInventory(storeId);
  };

  const handleClearInventory = async () => {
    if (!storeId) return;
    if (!(await confirm({ title: 'Vaciar vitrina', message: '¿Eliminar todos los productos para comenzar de cero?', confirmText: 'Eliminar todo', danger: true }))) return;
    setLoading(true);
    try {
      const { error } = await supabase.from('store_products').delete().eq('store_id', storeId);
      if (error) throw error;
      await fetchInventory(storeId);
    } catch (err: any) {
      toast.error("Error: " + err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleStorefrontPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Selecciona una imagen válida (JPG, PNG o WebP).');
      e.target.value = '';
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast.error('La imagen supera los 8 MB. Elige una foto más liviana.');
      e.target.value = '';
      return;
    }

    setUploadingStorefront(true);
    try {
      await supabase.auth.getSession();
      const fileExt = file.name.split('.').pop() || 'jpg';
      const filePath = `storefronts/${storeId || 'tienda'}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${fileExt}`;

      const { data, error } = await supabase.storage
        .from('product-images')
        .upload(filePath, file, {
          contentType: file.type || 'image/jpeg',
          cacheControl: '3600',
          upsert: false,
        });

      if (error || !data) {
        throw new Error(error?.message || 'No se pudo subir la foto.');
      }

      const { data: pubData } = supabase.storage
        .from('product-images')
        .getPublicUrl(data.path);

      if (!pubData?.publicUrl) {
        throw new Error('No se pudo obtener el enlace de la imagen subida.');
      }

      setVerifyForm((prev) => ({ ...prev, storefront_photo_url: pubData.publicUrl }));
      toast.success('Foto de fachada cargada.');
    } catch (err: any) {
      toast.error(err?.message || 'Error al subir la foto.');
    } finally {
      setUploadingStorefront(false);
      e.target.value = '';
    }
  };

  const handleRequestVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeId) return;
    if (!verifyForm.storefront_photo_url.trim()) {
      toast.error('Sube primero una foto real de la fachada o interior de tu tienda.');
      return;
    }
    setVerifyLoading(true);
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/merchant/verify-store', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          storeId,
          storefront_photo_url: verifyForm.storefront_photo_url.trim(),
          rif_or_id_number: verifyForm.rif_or_id_number.trim(),
          instagram_handle: verifyForm.instagram_handle.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'No se pudo enviar la verificación.');
      }

      toast.success('Solicitud enviada. El equipo de Aura revisará tu tienda pronto.');
      setShowVerifyModal(false);
      if (store) {
        setStore({
          ...store,
          verification_status: data.verification_status || 'PENDING_REVIEW',
          storefront_photo_url: data.storefront_photo_url || verifyForm.storefront_photo_url.trim(),
          rif_or_id_number: data.rif_or_id_number || verifyForm.rif_or_id_number.trim(),
          instagram_handle: data.instagram_handle || verifyForm.instagram_handle.trim(),
        });
      }
    } catch (err: any) {
      toast.error(err?.message || 'Error al enviar solicitud.');
    } finally {
      setVerifyLoading(false);
    }
  };

  const handleUpdateCashierPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeId || !cashierPin.trim()) return;
    setPinLoading(true);
    try {
      const cleanPin = cashierPin.trim().replace(/\D/g, '');
      const res = await fetch('/api/merchant/store-settings', {
        method: 'PATCH',
        headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          storeId,
          action: 'update_basic',
          description: store?.description || '',
          schedule: store?.schedule || '',
          reference_point: store?.reference_point || '',
          instagram_handle: store?.instagram_handle || '',
          basic_badges: (store?.badges || []).filter(
            (b: string) => !String(b).toLowerCase().includes('cashea')
          ),
          cashier_access_pin: cleanPin,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'No se pudo actualizar el PIN.');
      }
      toast.success(`PIN de Mostrador actualizado: ${cleanPin}`);
      setShowPinModal(false);
      if (store) setStore({ ...store, cashier_access_pin: cleanPin });
    } catch (err: any) {
      toast.error('Error al actualizar PIN: ' + err.message);
    } finally {
      setPinLoading(false);
    }
  };

  if (loading && !isAdding) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f7f6f2] text-[#2f3740]">
        <Loader2 className="animate-spin text-[#2fa89b]" size={36} />
      </div>
    );
  }

  const storeSlug = store?.slug || '';
  const storeUrl = typeof window !== 'undefined' ? `${window.location.origin}/${storeSlug}` : `https://aura.grigerdev.com/${storeSlug}`;

  const completedReservations = reservations.filter(
    r => r.status === 'completed' || r.status === 'completada' || r.status === 'COMPLETED_IN_STORE'
  );
  const totalSalesUSD = completedReservations.reduce((sum, r) => sum + (r.price_usd || 0), 0);
  const tasaUsed = liveBcvRate > 0 ? liveBcvRate : reservations[0]?.tasa || 500;
  const totalSalesVES = totalSalesUSD * tasaUsed;

  const missedDemand = reservations.filter(
    r => r.status === 'cancelled' || r.status === 'cancelada' || r.status === 'REJECTED_OUT_OF_STOCK' || r.customer_name?.includes('[FILA DE ESPERA]')
  );
  const missedCustomersCount = missedDemand.length;

  const pendingReservations = reservations.filter(
    r =>
      r.status === 'pending' ||
      r.status === 'pendiente' ||
      r.status === 'confirmed' ||
      r.status === 'confirmada' ||
      r.status === 'ultimo_par' ||
      r.status === 'PENDING_STOCK_CHECK' ||
      r.status === 'STOCK_VERIFIED' ||
      r.status === 'AWAITING_UNLOCK_PAYMENT' ||
      r.status === 'QR_ACTIVE'
  );

  const planTier = store?.plan_tier || 'VITRINA_20';
  const planName = planTier === 'DOMINIO_80' ? 'Dominio' : planTier === 'ACELERADOR_45' ? 'Acelerador' : 'Vitrina';

  return (
    <div className="aura-dash">
      {/* SIDEBAR */}
      <aside className="aura-dash-side">
        <div className="aura-dash-side__head">
          <Link href="/" className="aura-dash-brand" title="Ir a portada">
            <div
              className="aura-dash-brand__mark"
              style={{ background: '#f7f6f2', border: '1px solid rgba(47,55,64,0.1)' }}
            >
              <AuraLogo variant="mark" height={20} />
            </div>
            <div className="aura-dash-brand__text">
              <h2 className="aura-dash-brand__name">{store?.name || 'Mi Comercio'}</h2>
              <span className="aura-dash-brand__plan">Plan {planName}</span>
            </div>
          </Link>

          <button
            type="button"
            onClick={() => {
              fetch('/api/mostrador/auth', { method: 'DELETE' }).catch(() => {});
              supabase.auth.signOut().then(() => router.push('/negocios'));
            }}
            className="aura-dash-btn aura-dash-btn--ghost aura-dash-btn--sm aura-dash-mobile-only"
            title="Cerrar sesión"
          >
            <LogOut size={16} />
          </button>
        </div>

        <nav className="aura-dash-nav">
          <button
            type="button"
            onClick={() => setActiveTab('reservations')}
            className={`aura-dash-nav__btn ${activeTab === 'reservations' ? 'aura-dash-nav__btn--active' : ''}`}
          >
            <Clock size={16} />
            <span>Reservas</span>
            {pendingReservations.length > 0 && (
              <span className="aura-dash-nav__badge aura-dash-nav__badge--emerald">
                {pendingReservations.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`aura-dash-nav__btn ${activeTab === 'history' ? 'aura-dash-nav__btn--active' : ''}`}
          >
            <CheckCircle2 size={16} />
            <span>Historial</span>
            {completedReservations.length > 0 && (
              <span className="aura-dash-nav__badge">{completedReservations.length}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('inventory')}
            className={`aura-dash-nav__btn ${activeTab === 'inventory' ? 'aura-dash-nav__btn--active' : ''}`}
          >
            <Package size={16} />
            <span>Vitrina</span>
            <span className="aura-dash-nav__badge">{products.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('qr')}
            className={`aura-dash-nav__btn ${activeTab === 'qr' ? 'aura-dash-nav__btn--active' : ''}`}
          >
            <QrCode size={16} />
            <span>Cartel QR</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('encargo')}
            className={`aura-dash-nav__btn ${activeTab === 'encargo' ? 'aura-dash-nav__btn--active' : ''}`}
          >
            <EncargoIcon size={16} />
            <span>Encargo</span>
            {openEncargoCount > 0 && (
              <span className="aura-dash-nav__badge aura-dash-nav__badge--emerald">
                {openEncargoCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`aura-dash-nav__btn ${activeTab === 'settings' ? 'aura-dash-nav__btn--active' : ''}`}
          >
            <SettingsTabIcon size={16} />
            <span>Configuración</span>
          </button>

          <Link href="/" className="aura-dash-nav__btn">
            <Compass size={16} />
            <span>Portada</span>
          </Link>
        </nav>

        <div className="aura-dash-pos-box">
          <div className="aura-dash-pos-box__row">
            <span className="aura-dash-pos-box__label">
              <Lock size={12} className="aura-text-emerald" />
              Mostrador
            </span>
            <button
              type="button"
              onClick={() => {
                setCashierPin(store?.cashier_access_pin || '1234');
                setShowPinModal(true);
              }}
              className="aura-dash-link-subtle"
            >
              PIN: {store?.cashier_access_pin || '1234'}
            </button>
          </div>
          {storeId && (
            <Link
              href={`/mostrador/${storeId}`}
              target="_blank"
              className="aura-dash-btn aura-dash-btn--secondary aura-dash-btn--sm aura-dash-btn--full"
            >
              <span>Abrir Mostrador</span>
              <ArrowRight size={13} />
            </Link>
          )}
        </div>

        <div className="aura-dash-side__foot">
          {storeSlug ? (
            <Link href={`/${storeSlug}`} target="_blank" className="aura-dash-btn aura-dash-btn--ghost aura-dash-btn--sm">
              <span>Ver vitrina</span>
              <ArrowUpRight size={13} />
            </Link>
          ) : <span />}
          <button
            type="button"
            onClick={() => {
              fetch('/api/mostrador/auth', { method: 'DELETE' }).catch(() => {});
              supabase.auth.signOut().then(() => router.push('/negocios'));
            }}
            className="aura-dash-btn aura-dash-btn--ghost aura-dash-btn--sm"
            title="Cerrar sesión"
          >
            <LogOut size={15} />
          </button>
        </div>
      </aside>

      {/* CONTENIDO PRINCIPAL */}
      <main className="aura-dash-main">
        <header className="aura-dash-topbar">
          <div className="aura-dash-topbar__title-wrap">
            <div>
              <h1 className="aura-dash-topbar__title">{store?.name || 'Mi Comercio'}</h1>
              <p className="aura-dash-topbar__sub">{store?.zone || 'Cumaná, Sucre'}</p>
            </div>
          </div>

          <div className="aura-dash-topbar__actions">
            {storeId && (
              <Link
                href={`/mostrador/${storeId}`}
                target="_blank"
                className="aura-dash-btn aura-dash-btn--primary aura-dash-btn--sm"
              >
                <span>Mostrador</span>
                <ArrowUpRight size={13} />
              </Link>
            )}
            {storeSlug && (
              <Link
                href={`/${storeSlug}`}
                target="_blank"
                className="aura-dash-btn aura-dash-btn--secondary aura-dash-btn--sm"
              >
                <span>Vitrina</span>
                <ArrowUpRight size={13} />
              </Link>
            )}
            <button
              type="button"
              onClick={() => {
                setCashierPin(store?.cashier_access_pin || '1234');
                setShowPinModal(true);
              }}
              className="aura-dash-btn aura-dash-btn--secondary aura-dash-btn--sm"
            >
              <Lock size={13} className="aura-text-emerald" />
              <span>PIN</span>
            </button>
          </div>
        </header>

        {(!store?.verification_status || store.verification_status === 'DRAFT_UNVERIFIED') && (
          <div className="aura-dash-banner aura-dash-banner--amber">
            <div className="aura-dash-banner__left">
              <AlertCircle size={16} className="aura-text-amber" />
              <span>Tienda en borrador: verifícala para aparecer en el Explorar público.</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setVerifyForm({
                  storefront_photo_url: store?.storefront_photo_url || '',
                  rif_or_id_number: store?.rif_or_id_number || store?.rif || '',
                  instagram_handle: store?.instagram_handle || '',
                });
                setShowVerifyModal(true);
              }}
              className="aura-dash-btn aura-dash-btn--amber aura-dash-btn--sm"
            >
              Verificar ahora
            </button>
          </div>
        )}

        {store?.verification_status === 'PENDING_REVIEW' && (
          <div className="aura-dash-banner aura-dash-banner--neutral">
            <div className="aura-dash-banner__left">
              <Clock size={15} className="aura-text-emerald" />
              <span>Verificación en revisión. Se activará en breve.</span>
            </div>
          </div>
        )}

        {/* MÉTRICAS */}
        <section className="aura-dash-kpis">
          <div className="aura-dash-kpi">
            <span className="aura-dash-kpi__label">
              <TrendingUp size={13} className="aura-text-emerald" />
              Ventas validadas
            </span>
            <div className="aura-dash-kpi__val-row">
              <span className="aura-dash-kpi__num">${totalSalesUSD.toFixed(2)}</span>
              <span className="aura-dash-kpi__ves">
                Bs. {totalSalesVES.toLocaleString('es-VE', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <span className="aura-dash-kpi__sub">
              {completedReservations.length} entregas completadas
            </span>
          </div>

          <div className="aura-dash-kpi">
            <span className="aura-dash-kpi__label">
              <Users size={13} className="aura-text-amber" />
              Demanda sin stock
            </span>
            <div className="aura-dash-kpi__val-row">
              <span className="aura-dash-kpi__num aura-dash-kpi__num--amber">{missedCustomersCount}</span>
              <span className="aura-dash-kpi__sub">solicitudes agotadas</span>
            </div>
            <span className="aura-dash-kpi__sub">Clientes que buscaron unidades sin stock</span>
          </div>
        </section>

        {/* PESTAÑA 1: RESERVAS */}
        {activeTab === 'reservations' && (
          <section className="aura-dash-section">
            <div className="aura-dash-toolbar">
              <h2 className="aura-dash-section-title">
                Pedidos activos ({pendingReservations.length})
              </h2>
              <form onSubmit={handleValidatePin} className="aura-dash-pin-form">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="PIN #0000"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  className="aura-dash-input aura-dash-input--pin"
                />
                <button type="submit" className="aura-dash-btn aura-dash-btn--primary aura-dash-btn--sm">
                  <CheckCircle2 size={14} />
                  <span>Validar</span>
                </button>
              </form>
            </div>

            {pinSuccessMessage && (
              <div className="aura-dash-banner aura-dash-banner--emerald">
                <div className="aura-dash-banner__left">
                  <CheckCircle2 size={15} className="aura-text-emerald" />
                  <span>{pinSuccessMessage}</span>
                </div>
                <button
                  type="button"
                  aria-label="Cerrar"
                  onClick={() => setPinSuccessMessage(null)}
                  className="aura-dash-btn aura-dash-btn--ghost aura-dash-btn--sm"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {pendingReservations.length > 0 ? (
              <div className="aura-dash-grid-2">
                {pendingReservations.map((res) => {
                  const hasPagoMovil = res.customer_phone?.includes('PAGO_MOVIL') || res.customer_phone?.includes('REF:');
                  const archetype = getArchetypeConfig(res.category_archetype);
                  const orderTime = getOrderTimeDisplay(res.created_at);

                  const isTrueReady =
                    res.status === 'confirmed' ||
                    res.status === 'confirmada' ||
                    res.status === 'QR_ACTIVE' ||
                    res.current_step === 'OPTION_A_TICKET' ||
                    res.current_step === 'OPTION_B_CONFIRMED';

                  const isWaitingCustomer =
                    !isTrueReady &&
                    (res.status === 'STOCK_VERIFIED' || res.status === 'ultimo_par');

                  const balanceUsd = Number(res.store_pay_balance_usd ?? res.price_usd ?? 0);
                  const rate = Number(
                    res.bcv_rate || res.tasa || (res.price_usd > 0 ? res.price_ves / res.price_usd : 0) || tasaUsed || 55
                  );
                  const balanceVes =
                    res.unlock_fee_usd && res.unlock_fee_usd > 0
                      ? balanceUsd <= 0
                        ? 0
                        : Number((balanceUsd * rate).toFixed(2))
                      : res.price_ves;

                  return (
                    <article key={res.id} className="aura-dash-card">
                      <div>
                        <div className="aura-dash-card__top">
                          <div className="aura-dash-card__tags">
                            {isTrueReady ? (
                              <span className="aura-dash-pin-tag">#{res.pin}</span>
                            ) : (
                              <span className="aura-dash-pill aura-dash-pill--amber">
                                {isWaitingCustomer ? 'Sin pase' : 'Pendiente'}
                              </span>
                            )}
                            <span className="aura-dash-pill aura-dash-pill--neutral">
                              {archetype.name.split(',')[0]}
                            </span>
                          </div>

                          {isTrueReady ? (
                            <span className="aura-dash-pill aura-dash-pill--emerald">Listo</span>
                          ) : isWaitingCustomer ? (
                            <span className="aura-dash-pill aura-dash-pill--amber">
                              Esperando cliente
                            </span>
                          ) : (
                            <span className="aura-dash-pill aura-dash-pill--neutral">
                              Verificar stock
                            </span>
                          )}
                        </div>

                        <h3 className="aura-dash-card__title">{res.product_name}</h3>

                        {hasPagoMovil && (
                          <div className="aura-dash-ref-chip">
                            <Smartphone size={12} />
                            <span>{res.customer_phone}</span>
                          </div>
                        )}

                        <div className="aura-dash-card__meta">
                          {orderTime && (
                            <span className="aura-dash-card__time">
                              <Clock size={12} className="aura-text-emerald" />
                              {orderTime.timeFormatted} ({orderTime.relative})
                            </span>
                          )}
                          {res.selected_size && (
                            <span>
                              Opción: <strong>{res.selected_size}</strong>
                            </span>
                          )}
                          <span>
                            Cliente: <strong>{res.customer_name}</strong>
                            {res.customer_phone ? ` · ${res.customer_phone}` : ''}
                          </span>
                        </div>

                        <div className="aura-dash-amount-box">
                          <span className="aura-text-muted">Cobrar en caja</span>
                          <div>
                            <strong>${balanceUsd.toFixed(2)} USD</strong>{' '}
                            {balanceVes > 0 && (
                              <span className="aura-text-emerald">· Bs. {balanceVes}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="aura-dash-card__actions">
                        {isTrueReady ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleCompleteReservation(res)}
                              className="aura-dash-btn aura-dash-btn--primary aura-dash-btn--full"
                            >
                              <CheckCircle2 size={15} />
                              <span>Validar y entregar (#{res.pin})</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAttendedNoSale(res)}
                              className="aura-dash-btn aura-dash-btn--secondary aura-dash-btn--sm aura-dash-btn--full"
                            >
                              <ShieldCheck size={13} className="aura-text-emerald" />
                              <span>No concretó</span>
                            </button>
                          </>
                        ) : isWaitingCustomer ? (
                          <button
                            type="button"
                            onClick={() => handleCancelWaitingReservation(res)}
                            className="aura-dash-btn aura-dash-btn--danger aura-dash-btn--sm aura-dash-btn--full"
                          >
                            <X size={13} />
                            <span>Liberar por inactividad</span>
                          </button>
                        ) : (
                          <>
                            <div className="aura-dash-sem-row">
                              <button
                                type="button"
                                onClick={() => handleUpdateReservationStatus(res, 'confirmed')}
                                className="aura-dash-btn aura-dash-btn--primary aura-dash-btn--sm"
                              >
                                <Check size={13} />
                                <span>Hay stock</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleUpdateReservationStatus(res, 'ultimo_par')}
                                className="aura-dash-btn aura-dash-btn--amber aura-dash-btn--sm"
                              >
                                <AlertCircle size={13} />
                                <span>Última</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleUpdateReservationStatus(res, 'cancelled')}
                                className="aura-dash-btn aura-dash-btn--danger aura-dash-btn--sm"
                              >
                                <X size={13} />
                                <span>Agotado</span>
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleAttendedNoSale(res)}
                              className="aura-dash-btn aura-dash-btn--secondary aura-dash-btn--sm aura-dash-btn--full"
                            >
                              <ShieldCheck size={13} className="aura-text-emerald" />
                              <span>No concretó</span>
                            </button>
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="aura-dash-empty">No tienes reservas pendientes ahora.</div>
            )}
          </section>
        )}

        {/* PESTAÑA: HISTORIAL */}
        {activeTab === 'history' && (
          <section className="aura-dash-section">
            <div className="aura-dash-toolbar">
              <h2 className="aura-dash-section-title">
                Historial ({completedReservations.length})
              </h2>
              <span className="aura-text-emerald" style={{ fontWeight: 800 }}>
                ${totalSalesUSD.toFixed(2)} USD
              </span>
            </div>

            {completedReservations.length === 0 ? (
              <div className="aura-dash-empty">
                <CheckCircle2 size={28} />
                <span>Sin entregas registradas todavía.</span>
              </div>
            ) : (
              <div className="aura-dash-section">
                {completedReservations.map((res) => {
                  const dateStr = res.confirmed_at || res.created_at;
                  const formattedDate = dateStr
                    ? new Date(dateStr).toLocaleDateString('es-VE', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : 'Reciente';

                  const balanceUsd = Number(res.store_pay_balance_usd ?? res.price_usd ?? 0);
                  const rate = Number(
                    res.bcv_rate || res.tasa || (res.price_usd > 0 ? res.price_ves / res.price_usd : 0) || tasaUsed || 55
                  );
                  const balanceVes =
                    res.unlock_fee_usd && res.unlock_fee_usd > 0
                      ? balanceUsd <= 0
                        ? 0
                        : Number((balanceUsd * rate).toFixed(2))
                      : res.price_ves;

                  return (
                    <article key={res.id} className="aura-dash-history-row">
                      <div>
                        <div className="aura-dash-card__tags">
                          <span className="aura-dash-pin-tag">
                            #{res.pin || res.pin_code || 'OK'}
                          </span>
                          <span className="aura-dash-pill aura-dash-pill--emerald">Entregado</span>
                          <span className="aura-text-muted" style={{ fontSize: '0.72rem' }}>
                            {formattedDate}
                          </span>
                        </div>
                        <h3 className="aura-dash-card__title">{res.product_name}</h3>
                        <div className="aura-dash-card__meta">
                          <span>
                            {res.customer_name}
                            {res.customer_phone ? ` · ${res.customer_phone}` : ''}
                            {res.selected_size ? ` · ${res.selected_size}` : ''}
                          </span>
                        </div>
                      </div>

                      <div className="aura-dash-history-price">
                        <strong style={{ display: 'block', fontSize: '0.96rem' }}>
                          ${balanceUsd.toFixed(2)} USD
                        </strong>
                        {balanceVes > 0 && (
                          <span className="aura-dash-kpi__ves">Bs. {balanceVes}</span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* PESTAÑA 2: MI VITRINA */}
        {activeTab === 'inventory' && (
          <section className="aura-dash-section">
            <div className="aura-dash-toolbar">
              <h2 className="aura-dash-section-title">Vitrina ({products.length})</h2>
              <div className="aura-dash-toolbar__actions">
                {products.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearInventory}
                    className="aura-dash-btn aura-dash-btn--danger aura-dash-btn--sm"
                  >
                    Vaciar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditingStoreProductId(null);
                    setIsAdding(true);
                  }}
                  className="aura-dash-btn aura-dash-btn--primary aura-dash-btn--sm"
                >
                  <Plus size={14} />
                  <span>Nuevo producto</span>
                </button>
              </div>
            </div>

            {products.length > 0 && (
              <div className="aura-dash-filter-bar">
                <button
                  type="button"
                  onClick={() => setInventoryFilter('all')}
                  className={`aura-dash-filter-btn ${inventoryFilter === 'all' ? 'aura-dash-filter-btn--active' : ''}`}
                >
                  <span>Todos ({products.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInventoryFilter('active')}
                  className={`aura-dash-filter-btn ${inventoryFilter === 'active' ? 'aura-dash-filter-btn--emerald' : ''}`}
                >
                  <span className="aura-dash-dot aura-text-emerald" />
                  <span>Visibles ({products.filter((p) => p.is_active).length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInventoryFilter('paused')}
                  className={`aura-dash-filter-btn ${inventoryFilter === 'paused' ? 'aura-dash-filter-btn--amber' : ''}`}
                >
                  <span className="aura-dash-dot aura-text-amber" />
                  <span>Pausados ({products.filter((p) => !p.is_active).length})</span>
                </button>
              </div>
            )}

            {products.length === 0 ? (
              <div className="aura-dash-empty">
                <Package size={28} />
                <span>Tu vitrina aún no tiene productos.</span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingStoreProductId(null);
                    setIsAdding(true);
                  }}
                  className="aura-dash-btn aura-dash-btn--primary aura-dash-btn--sm"
                >
                  <Plus size={14} />
                  <span>Publicar primer producto</span>
                </button>
              </div>
            ) : (
              <div className="aura-dash-inv-grid">
                {products
                  .filter((p) => {
                    if (inventoryFilter === 'active') return p.is_active;
                    if (inventoryFilter === 'paused') return !p.is_active;
                    return true;
                  })
                  .map((item) => {
                    const archetype = getArchetypeConfig(item.products?.category_archetype);
                    const p = item.products;
                    const isWholesale = Boolean(
                      item.is_wholesale || p?.is_wholesale || p?.specs?.is_wholesale
                    );
                    const minUnits =
                      item.wholesale_min_units ||
                      p?.wholesale_min_units ||
                      p?.specs?.wholesale_min_units ||
                      6;

                    return (
                      <article
                        key={item.id}
                        className={`aura-inv-card ${!item.is_active ? 'aura-inv-card--paused' : ''}`}
                      >
                        <div>
                          {p?.imageUrl && (
                            <div className="aura-inv-card__media">
                              <img
                                src={p.imageUrl}
                                alt={p.name || 'Producto'}
                                className="aura-inv-card__img"
                              />
                            </div>
                          )}

                          <div className="aura-dash-card__top">
                            <div className="aura-dash-card__tags">
                              <span className="aura-dash-pill aura-dash-pill--neutral">
                                {archetype.name.split(',')[0]}
                              </span>
                              {item.has_discount || item.discount_percent > 0 ? (
                                <span className="aura-dash-pill aura-dash-pill--amber">
                                  <Zap size={10} />
                                  -{item.discount_percent}%
                                </span>
                              ) : (
                                <span className="aura-dash-pill aura-dash-pill--emerald">
                                  <Compass size={10} />
                                  Explorar
                                </span>
                              )}
                              {isWholesale && (
                                <span className="aura-dash-pill aura-dash-pill--violet">
                                  <Users size={10} />
                                  {minUnits}+
                                </span>
                              )}
                            </div>
                            <span
                              className={`aura-dash-dot ${item.is_active ? 'aura-text-emerald' : 'aura-dash-dot--off'}`}
                              title={item.is_active ? 'Visible' : 'Pausado'}
                            />
                          </div>

                          {p?.brand && <span className="aura-inv-card__brand">{p.brand}</span>}
                          <h3 className="aura-dash-card__title">{p?.name}</h3>
                          {p?.description && <p className="aura-inv-card__desc">{p.description}</p>}
                          {p?.variants && p.variants.length > 0 && (
                            <p className="aura-inv-card__variant">
                              {p.variants[0].label}: {p.variants[0].options.join(', ')}
                            </p>
                          )}

                          <div className="aura-inv-card__price-row">
                            <div>
                              <span className="aura-inv-card__price">${item.price}</span>
                              <span className="aura-inv-card__currency">USD</span>
                            </div>
                            <span className="aura-inv-card__stock">
                              Stock: <strong>{item.stock ?? 10}</strong>
                            </span>
                          </div>
                        </div>

                        <div className="aura-inv-card__foot">
                          <div className="aura-inv-card__foot-left">
                            <button
                              type="button"
                              onClick={() => handleEditProduct(item)}
                              className="aura-dash-btn aura-dash-btn--secondary aura-dash-btn--sm"
                            >
                              <Edit size={12} className="aura-text-emerald" />
                              <span>Editar</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleToggleActive(item.id, item.is_active)}
                              className={`aura-dash-btn aura-dash-btn--sm ${
                                item.is_active ? 'aura-dash-btn--secondary' : 'aura-dash-btn--primary'
                              }`}
                            >
                              <span>{item.is_active ? 'Pausar' : 'Activar'}</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => deleteProduct(item.id)}
                            className="aura-dash-btn aura-dash-btn--ghost aura-dash-btn--sm"
                            title="Quitar de vitrina"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </article>
                    );
                  })}
              </div>
            )}

            <ProductFormModal
              isOpen={isAdding}
              editingStoreProductId={editingStoreProductId}
              formData={formData}
              setFormData={setFormData}
              setSearchTerm={setSearchTerm}
              uploadingImage={uploadingImage}
              loading={loading}
              onImageUpload={handleImageUpload}
              onSubmit={handleSaveProduct}
              onClose={() => {
                setIsAdding(false);
                setEditingStoreProductId(null);
                setSearchTerm('');
              }}
            />
          </section>
        )}

        {/* PESTAÑA 3: HABLADOR FÍSICO QR */}
        {activeTab === 'qr' && (
          <section className="aura-dash-section">
            <div className="aura-dash-toolbar aura-no-print">
              <h2 className="aura-dash-section-title">Cartel QR para mostrador</h2>
            </div>

            <div className="aura-dash-qr-card">
              <span className="aura-dash-pill aura-dash-pill--emerald">Aura · Vitrina</span>
              <div className="aura-dash-qr-frame">
                <QRCodeView value={storeUrl || 'https://aura.app'} size={172} />
              </div>
              <div>
                <strong style={{ display: 'block', fontSize: '0.95rem' }}>{store?.name}</strong>
                <span className="aura-dash-field__hint">{storeUrl}</span>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="aura-dash-btn aura-dash-btn--secondary aura-dash-btn--full aura-no-print"
              >
                <Printer size={14} />
                <span>Imprimir cartel</span>
              </button>
            </div>
          </section>
        )}

        {/* PESTAÑA 5: EL ENCARGO */}
        {activeTab === 'encargo' && store && (
          <section className="aura-dash-section">
            <EncargoMerchantWidget
              store={store}
              bcvRate={tasaUsed}
              onNavigateToReservations={(pin?: string) => {
                setActiveTab('reservations');
                if (pin && pin !== 'TICKET') setPinInput(pin);
                if (storeId) fetchReservations(storeId);
              }}
              onQuoteSubmitted={() => {
                if (storeId) fetchInventory(storeId);
              }}
            />
          </section>
        )}

        {/* PESTAÑA 6: CONFIGURACIÓN DE TIENDA */}
        {activeTab === 'settings' && store && (
          <section className="aura-dash-section">
            <StoreSettingsPanel
              store={store}
              onStoreUpdated={setStore}
            />
          </section>
        )}

        {/* MODAL 1: VERIFICACIÓN */}
        {showVerifyModal && (
          <div className="aura-dash-modal-bg" onClick={() => setShowVerifyModal(false)}>
            <div className="aura-dash-modal" onClick={(e) => e.stopPropagation()}>
              <div className="aura-dash-modal__head">
                <div>
                  <h3 className="aura-dash-modal__title">Verificar tienda</h3>
                  <p className="aura-dash-modal__sub">Activa tu vitrina en el Explorar público.</p>
                </div>
                <button
                  type="button"
                  aria-label="Cerrar"
                  onClick={() => setShowVerifyModal(false)}
                  className="aura-dash-btn aura-dash-btn--ghost aura-dash-btn--sm"
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleRequestVerification} className="aura-dash-section">
                <div className="aura-dash-field">
                  <label className="aura-dash-field__label">Foto real de fachada o local *</label>
                  {verifyForm.storefront_photo_url ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <img
                        src={verifyForm.storefront_photo_url}
                        alt="Vista previa de fachada"
                        style={{
                          width: '100%',
                          height: 150,
                          objectFit: 'cover',
                          borderRadius: 12,
                          border: '1px solid rgba(47,55,64,0.12)',
                        }}
                      />
                      <label
                        className="aura-dash-btn aura-dash-btn--secondary aura-dash-btn--sm"
                        style={{ cursor: 'pointer', justifyContent: 'center' }}
                      >
                        <Upload size={14} />
                        <span>{uploadingStorefront ? 'Subiendo...' : 'Cambiar foto'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={uploadingStorefront}
                          onChange={handleStorefrontPhotoUpload}
                          style={{ display: 'none' }}
                        />
                      </label>
                    </div>
                  ) : (
                    <label
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        padding: '1.15rem 1rem',
                        borderRadius: 12,
                        border: '1.5px dashed rgba(47,55,64,0.22)',
                        background: '#f7f6f2',
                        cursor: uploadingStorefront ? 'wait' : 'pointer',
                        textAlign: 'center',
                      }}
                    >
                      {uploadingStorefront ? (
                        <Loader2 size={20} className="ui-spin" style={{ color: 'var(--aura-aurora)' }} />
                      ) : (
                        <Camera size={20} style={{ color: 'var(--aura-aurora)' }} />
                      )}
                      <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#2f3740' }}>
                        {uploadingStorefront ? 'Subiendo foto...' : 'Subir foto desde tu dispositivo'}
                      </span>
                      <span style={{ fontSize: '0.73rem', color: '#6c7682' }}>
                        Foto nítida del frente o vitrina física (JPG/PNG, máx. 8 MB)
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={uploadingStorefront}
                        onChange={handleStorefrontPhotoUpload}
                        style={{ display: 'none' }}
                      />
                    </label>
                  )}
                </div>

                <div className="aura-dash-field">
                  <label className="aura-dash-field__label">RIF o Cédula del titular *</label>
                  <input
                    type="text"
                    required
                    placeholder="J-40123456-7 o V-20123456"
                    value={verifyForm.rif_or_id_number}
                    onChange={(e) => setVerifyForm({ ...verifyForm, rif_or_id_number: e.target.value })}
                    className="aura-dash-input"
                  />
                </div>

                <div className="aura-dash-field">
                  <label className="aura-dash-field__label">Instagram comercial (opcional)</label>
                  <input
                    type="text"
                    placeholder="@mitienda"
                    value={verifyForm.instagram_handle}
                    onChange={(e) => setVerifyForm({ ...verifyForm, instagram_handle: e.target.value })}
                    className="aura-dash-input"
                  />
                </div>

                {store && (
                  <div
                    style={{
                      fontSize: '0.76rem',
                      color: '#4c5662',
                      background: '#f7f6f2',
                      borderRadius: 10,
                      padding: '0.6rem 0.75rem',
                      lineHeight: 1.45,
                    }}
                  >
                    <strong>Datos que validaremos:</strong> {store.city || 'Cumaná'}
                    {store.zone ? ` · ${store.zone}` : ''}
                    {store.owner_whatsapp ? ` · WhatsApp ${store.owner_whatsapp}` : ''}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={verifyLoading || uploadingStorefront || !verifyForm.storefront_photo_url}
                  className="aura-dash-btn aura-dash-btn--primary aura-dash-btn--full"
                >
                  {verifyLoading ? 'Enviando...' : 'Enviar verificación'}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* MODAL 2: PIN DE MOSTRADOR */}
        {showPinModal && (
          <div className="aura-dash-modal-bg" onClick={() => setShowPinModal(false)}>
            <div className="aura-dash-modal aura-dash-modal--sm" onClick={(e) => e.stopPropagation()}>
              <div className="aura-dash-modal__head">
                <div>
                  <h3 className="aura-dash-modal__title">PIN de Mostrador</h3>
                  <p className="aura-dash-modal__sub">Acceso rápido para caja.</p>
                </div>
                <button
                  type="button"
                  aria-label="Cerrar"
                  onClick={() => setShowPinModal(false)}
                  className="aura-dash-btn aura-dash-btn--ghost aura-dash-btn--sm"
                >
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleUpdateCashierPin} className="aura-dash-section">
                <div className="aura-dash-field">
                  <label className="aura-dash-field__label">Nuevo PIN (4 a 6 dígitos)</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    placeholder="1234"
                    value={cashierPin}
                    onChange={(e) => setCashierPin(e.target.value)}
                    className="aura-dash-input aura-dash-input--pin-lg"
                  />
                  <span className="aura-dash-field__hint">/mostrador/{storeId}</span>
                </div>
                <button
                  type="submit"
                  disabled={pinLoading}
                  className="aura-dash-btn aura-dash-btn--primary aura-dash-btn--full"
                >
                  {pinLoading ? 'Guardando...' : 'Guardar PIN'}
                </button>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
