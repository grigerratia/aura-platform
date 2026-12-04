// Lógica de negocio v2 para Compras en Manada (estilo Pinduoduo con prueba social y anti-fantasmas)
import { supabase } from '@/lib/supabase';
import { Product, Store } from '@/types';

export interface ParticipantePublicoManada {
  id: string;
  user_id: string;
  nombreCorto: string;
  iniciales: string;
  units_requested: number;
  selected_variant: string;
  status: 'JOINED' | 'CONFIRMED' | 'CANCELLED';
  created_at: string;
}

export interface GrupoManada {
  id: string;
  store_id: string;
  product_id: string;
  store_product_id?: string | null;
  product_name: string;
  product_image?: string | null;
  regular_price_usd: number;
  wholesale_price_usd: number;
  target_units: number;
  current_units: number;
  bcv_rate?: number | null;
  status: 'OPEN' | 'UNLOCKED' | 'EXPIRED' | 'CANCELLED';
  unlocked_at?: string | null;
  expires_at: string;
  created_at: string;
  participantes?: ParticipantePublicoManada[];
}

export interface MiembroManada {
  id: string;
  group_id: string;
  user_id: string;
  customer_name: string;
  customer_phone: string;
  units_requested: number;
  selected_variant?: string | null;
  status: 'JOINED' | 'CONFIRMED' | 'CANCELLED';
  pin_code?: string | null;
  reservation_id?: string | null;
  reservation_status?: string | null;
  aura_fee_status?: string | null;
  unlock_fee_usd?: number | null;
  created_at: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_MANADAS_ACTIVAS_POR_USUARIO = 3;
export const REPUTACION_MINIMA_MANADAS = 80;
export const MANADA_AURA_FEE_RATE = 0.03;

export function calcularTarifaAuraManada(subtotalUsd: number): number {
  return Math.max(0.5, Number((subtotalUsd * MANADA_AURA_FEE_RATE).toFixed(2)));
}

const CLOSED_RES_STATUSES = new Set([
  'completed', 'completada', 'COMPLETED_IN_STORE',
  'cancelled', 'cancelada', 'ATTENDED_NO_SALE', 'REJECTED_OUT_OF_STOCK',
]);

export function claveProductoManada(storeId?: string | null, productId?: string | null): string {
  return `${storeId || ''}::${productId || ''}`;
}

// Convierte "Griger Luis Ratia" -> "Griger R." y "GR" (protege privacidad en salas públicas)
export function formatearNombrePublico(nombreCompleto?: string | null): {
  nombreCorto: string;
  iniciales: string;
} {
  const partes = (nombreCompleto || 'Comprador Aura').trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return { nombreCorto: 'Comprador', iniciales: 'CA' };
  if (partes.length === 1) {
    return {
      nombreCorto: partes[0],
      iniciales: partes[0].slice(0, 2).toUpperCase(),
    };
  }
  const primero = partes[0];
  const ultimo = partes[partes.length - 1];
  return {
    nombreCorto: `${primero} ${ultimo[0].toUpperCase()}.`,
    iniciales: `${primero[0]}${ultimo[0]}`.toUpperCase(),
  };
}

export function formatearTiempoRestanteManada(expiresAt?: string | null): string {
  if (!expiresAt) return '48h restantes';
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (diffMs <= 0) return 'Cerrando...';

  const totalMin = Math.floor(diffMs / 60000);
  const horas = Math.floor(totalMin / 60);
  const mins = totalMin % 60;

  if (horas >= 1) return `${horas}h ${String(mins).padStart(2, '0')}m`;
  return `${Math.max(1, mins)}m`;
}

function mapearParticipantes(rawMembers: any[]): ParticipantePublicoManada[] {
  return (rawMembers || [])
    .filter((m) => m.status === 'JOINED' || m.status === 'CONFIRMED')
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    .map((m) => {
      const { nombreCorto, iniciales } = formatearNombrePublico(m.customer_name);
      return {
        id: m.id,
        user_id: m.user_id,
        nombreCorto,
        iniciales,
        units_requested: Number(m.units_requested || 1),
        selected_variant: m.selected_variant || 'Estándar',
        status: m.status,
        created_at: m.created_at,
      };
    });
}

export async function obtenerEstadoManadas(usuarioId?: string | null): Promise<{
  gruposPorProducto: Record<string, GrupoManada>;
  gruposPorId: Record<string, GrupoManada>;
  miembrosPorGrupo: Record<string, MiembroManada>;
}> {
  const ahora = new Date().toISOString();
  const gruposPorProducto: Record<string, GrupoManada> = {};
  const gruposPorId: Record<string, GrupoManada> = {};
  const miembrosPorGrupo: Record<string, MiembroManada> = {};

  try {
    // 1. Traer grupos OPEN vigentes junto con sus participantes (sin exponer teléfonos)
    const { data: gruposAbiertos } = await supabase
      .from('manada_groups')
      .select('*, manada_members(id, user_id, customer_name, units_requested, selected_variant, status, created_at)')
      .eq('status', 'OPEN')
      .gt('expires_at', ahora)
      .order('created_at', { ascending: false });

    (gruposAbiertos || []).forEach((g: any) => {
      const grupoLimpio: GrupoManada = {
        ...g,
        participantes: mapearParticipantes(g.manada_members),
      };
      const clave = claveProductoManada(g.store_id, g.product_id);
      if (!gruposPorProducto[clave]) {
        gruposPorProducto[clave] = grupoLimpio;
      }
      gruposPorId[g.id] = grupoLimpio;
    });

    // 2. Participaciones propias del usuario (incluyendo UNLOCKED recientes de las últimas 24h)
    if (usuarioId && UUID_RE.test(usuarioId)) {
      const { data: misParticipaciones } = await supabase
        .from('manada_members')
        .select('*, manada_groups(*, manada_members(id, user_id, customer_name, units_requested, selected_variant, status, created_at))')
        .eq('user_id', usuarioId)
        .in('status', ['JOINED', 'CONFIRMED'])
        .order('created_at', { ascending: false })
        .limit(30);

      const resIds = (misParticipaciones || [])
        .map((m: any) => m.reservation_id)
        .filter((id: any) => typeof id === 'string' && UUID_RE.test(id));

      const reservasById = new Map<string, any>();
      if (resIds.length > 0) {
        const { data: resRows } = await supabase
          .from('reservations')
          .select('id, status, aura_fee_status, unlock_fee_usd')
          .in('id', resIds);
        (resRows || []).forEach((r: any) => reservasById.set(r.id, r));
      }

      (misParticipaciones || []).forEach((m: any) => {
        const gRaw = m.manada_groups;
        if (!gRaw) return;

        const resInfo = m.reservation_id ? reservasById.get(m.reservation_id) : null;
        const resStatus = resInfo?.status ? String(resInfo.status) : null;

        // Si el retiro ya se completó o se canceló en tienda, liberar el producto para nuevas manadas
        if (resStatus && CLOSED_RES_STATUSES.has(resStatus)) {
          return;
        }

        const grupoLimpio: GrupoManada = {
          ...gRaw,
          participantes: mapearParticipantes(gRaw.manada_members),
        };

        const clave = claveProductoManada(grupoLimpio.store_id, grupoLimpio.product_id);
        const desbloqueadoReciente =
          grupoLimpio.status === 'UNLOCKED' &&
          grupoLimpio.unlocked_at &&
          Date.now() - new Date(grupoLimpio.unlocked_at).getTime() < 24 * 60 * 60 * 1000;
        const abiertoVigente =
          grupoLimpio.status === 'OPEN' && new Date(grupoLimpio.expires_at).getTime() > Date.now();

        if (!desbloqueadoReciente && !abiertoVigente) return;

        miembrosPorGrupo[grupoLimpio.id] = {
          id: m.id,
          group_id: m.group_id,
          user_id: m.user_id,
          customer_name: m.customer_name,
          customer_phone: m.customer_phone,
          units_requested: m.units_requested,
          selected_variant: m.selected_variant || 'Estándar',
          status: m.status,
          pin_code: m.pin_code,
          reservation_id: m.reservation_id,
          reservation_status: resStatus,
          aura_fee_status: resInfo?.aura_fee_status || null,
          unlock_fee_usd: resInfo?.unlock_fee_usd !== undefined ? Number(resInfo.unlock_fee_usd) : null,
          created_at: m.created_at,
        };

        gruposPorId[grupoLimpio.id] = grupoLimpio;

        if (desbloqueadoReciente && !gruposPorProducto[clave]) {
          gruposPorProducto[clave] = grupoLimpio;
        } else if (abiertoVigente) {
          gruposPorProducto[clave] = grupoLimpio;
        }
      });
    }
  } catch (err) {
    console.warn('Error cargando estado de Manadas:', err);
  }

  return { gruposPorProducto, gruposPorId, miembrosPorGrupo };
}

export async function obtenerGrupoManadaPorId(groupId: string): Promise<GrupoManada | null> {
  if (!UUID_RE.test(groupId)) return null;
  try {
    const { data } = await supabase
      .from('manada_groups')
      .select('*, manada_members(id, user_id, customer_name, units_requested, selected_variant, status, created_at)')
      .eq('id', groupId)
      .maybeSingle();

    if (!data) return null;
    return {
      ...data,
      participantes: mapearParticipantes((data as any).manada_members),
    } as GrupoManada;
  } catch {
    return null;
  }
}

export async function unirseAManada(params: {
  producto: Product;
  tienda?: Store;
  usuarioId: string;
  nombreCliente: string;
  telefonoCliente: string;
  unidades: number;
  varianteSeleccionada?: string;
  tasaBcv: number;
}): Promise<{
  exito: boolean;
  grupo?: GrupoManada;
  miembro?: MiembroManada;
  error?: string;
}> {
  const {
    producto,
    tienda,
    usuarioId,
    nombreCliente,
    telefonoCliente,
    unidades,
    varianteSeleccionada = 'Estándar',
    tasaBcv,
  } = params;
  const storeId = producto.store_id || producto.storeId || tienda?.id || '';
  const productId = producto.id;

  if (!UUID_RE.test(storeId) || !UUID_RE.test(productId)) {
    return { exito: false, error: 'Este producto no tiene un comercio válido asociado.' };
  }

  const metaUnidades = Math.max(2, Number(producto.wholesale_min_units || 6));
  const precioRegular = Number(producto.regular_price_usd || producto.price || 10);
  const precioMayorista = Number(
    producto.wholesale_price_usd || producto.aura_price_usd || producto.price || 10
  );

  try {
    // 1. Reglas anti-fantasma: reputación mínima >= 80 pts
    const { data: perfil } = await supabase
      .from('profiles')
      .select('trust_score')
      .eq('id', usuarioId)
      .maybeSingle();

    const reputacion = perfil?.trust_score !== undefined && perfil?.trust_score !== null
      ? Number(perfil.trust_score)
      : 100;

    if (reputacion < REPUTACION_MINIMA_MANADAS) {
      return {
        exito: false,
        error: `Necesitas al menos ${REPUTACION_MINIMA_MANADAS} pts de reputación para entrar a una Manada (actual: ${reputacion} pts). Completa una reserva en tienda para recuperar puntos.`,
      };
    }

    // 2. Buscar grupo OPEN vigente para (store_id, product_id)
    const ahora = new Date().toISOString();
    let { data: grupoActual } = await supabase
      .from('manada_groups')
      .select('*, manada_members(id, user_id, units_requested, status)')
      .eq('store_id', storeId)
      .eq('product_id', productId)
      .eq('status', 'OPEN')
      .gt('expires_at', ahora)
      .maybeSingle();

    // 3. Verificar límite de manadas activas simultáneas (solo si entra a una nueva)
    const yaEstaEnEsteGrupo = Boolean(
      grupoActual?.manada_members?.some(
        (m: any) => m.user_id === usuarioId && m.status === 'JOINED'
      )
    );

    if (!yaEstaEnEsteGrupo) {
      const { count: activasCount } = await supabase
        .from('manada_members')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', usuarioId)
        .eq('status', 'JOINED');

      if ((activasCount || 0) >= MAX_MANADAS_ACTIVAS_POR_USUARIO) {
        return {
          exito: false,
          error: `Ya participas en ${MAX_MANADAS_ACTIVAS_POR_USUARIO} Manadas activas. Completa o libera una antes de entrar a otra.`,
        };
      }
    }

    // 4. Crear grupo si no existe aún
    if (!grupoActual) {
      const venceEn = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
      const { data: creado, error: errCrear } = await supabase
        .from('manada_groups')
        .insert([{
          store_id: storeId,
          product_id: productId,
          store_product_id: UUID_RE.test(producto.store_product_id || '') ? producto.store_product_id : null,
          product_name: producto.name,
          product_image: producto.imageUrl || producto.image_url || null,
          regular_price_usd: precioRegular,
          wholesale_price_usd: precioMayorista,
          target_units: metaUnidades,
          current_units: 0,
          bcv_rate: tasaBcv > 0 ? tasaBcv : 1,
          status: 'OPEN',
          expires_at: venceEn,
        }])
        .select('*, manada_members(id, user_id, units_requested, status)')
        .maybeSingle();

      if (errCrear) {
        const { data: reintento } = await supabase
          .from('manada_groups')
          .select('*, manada_members(id, user_id, units_requested, status)')
          .eq('store_id', storeId)
          .eq('product_id', productId)
          .eq('status', 'OPEN')
          .maybeSingle();
        if (!reintento) {
          return { exito: false, error: errCrear.message || 'No se pudo iniciar la manada.' };
        }
        grupoActual = reintento;
      } else {
        grupoActual = creado;
      }
    }

    // 5. Calcular tope exacto de unidades disponibles sin pasarse de target_units
    const unidadesDeOtros = (grupoActual.manada_members || [])
      .filter((m: any) => m.user_id !== usuarioId && (m.status === 'JOINED' || m.status === 'CONFIRMED'))
      .reduce((acc: number, m: any) => acc + Number(m.units_requested || 0), 0);

    const cuposDisponibles = Math.max(1, Number(grupoActual.target_units) - unidadesDeOtros);
    const cantidadLimpia = Math.max(1, Math.min(cuposDisponibles, Math.floor(unidades)));

    // 6. Registrar o actualizar participación (dispara trigger SQL)
    const { error: errMiembro } = await supabase
      .from('manada_members')
      .upsert(
        {
          group_id: grupoActual.id,
          user_id: usuarioId,
          customer_name: nombreCliente.trim() || 'Cliente Aura',
          customer_phone: telefonoCliente.trim() || 'Sin teléfono',
          units_requested: cantidadLimpia,
          selected_variant: varianteSeleccionada.trim() || 'Estándar',
          status: 'JOINED',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'group_id,user_id' }
      );

    if (errMiembro) {
      return { exito: false, error: errMiembro.message || 'No se pudo registrar tu cupo.' };
    }

    // 7. Releer grupo con participantes y miembro ya procesados por el trigger SQL
    const [{ data: grupoActualizado }, { data: miembroActualizado }] = await Promise.all([
      supabase
        .from('manada_groups')
        .select('*, manada_members(id, user_id, customer_name, units_requested, selected_variant, status, created_at)')
        .eq('id', grupoActual.id)
        .single(),
      supabase
        .from('manada_members')
        .select('*')
        .eq('group_id', grupoActual.id)
        .eq('user_id', usuarioId)
        .single(),
    ]);

    let resExtra: any = {};
    if (miembroActualizado?.reservation_id && UUID_RE.test(miembroActualizado.reservation_id)) {
      const { data: resRow } = await supabase
        .from('reservations')
        .select('status, aura_fee_status, unlock_fee_usd')
        .eq('id', miembroActualizado.reservation_id)
        .maybeSingle();
      if (resRow) {
        resExtra = {
          reservation_status: resRow.status || null,
          aura_fee_status: resRow.aura_fee_status || null,
          unlock_fee_usd: resRow.unlock_fee_usd !== undefined ? Number(resRow.unlock_fee_usd) : null,
        };
      }
    }

    return {
      exito: true,
      grupo: {
        ...grupoActualizado,
        participantes: mapearParticipantes((grupoActualizado as any)?.manada_members),
      } as GrupoManada,
      miembro: { ...(miembroActualizado as MiembroManada), ...resExtra },
    };
  } catch (err: any) {
    return { exito: false, error: err?.message || 'Error al conectar con la manada.' };
  }
}

export async function salirDeManada(groupId: string, usuarioId: string): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('manada_members')
      .delete()
      .eq('group_id', groupId)
      .eq('user_id', usuarioId)
      .eq('status', 'JOINED');
    return !error;
  } catch {
    return false;
  }
}
