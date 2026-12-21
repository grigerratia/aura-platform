// Lógica de negocio v2 para Compras en Círculo (estilo Pinduoduo con prueba social y anti-fantasmas)
import { supabase } from '@/lib/supabase';
import { Product, Store } from '@/types';

export interface ParticipantePublicoCirculo {
  id: string;
  user_id: string;
  nombreCorto: string;
  iniciales: string;
  units_requested: number;
  selected_variant: string;
  status: 'JOINED' | 'CONFIRMED' | 'CANCELLED';
  created_at: string;
}

export interface GrupoCirculo {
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
  participantes?: ParticipantePublicoCirculo[];
}

export interface MiembroCirculo {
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
export const MAX_CIRCULOS_ACTIVOS_POR_USUARIO = 3;
export const REPUTACION_MINIMA_CIRCULOS = 0;
export const CIRCULO_AURA_FEE_RATE = 0.03;

export function calcularTarifaAuraCirculo(subtotalUsd: number): number {
  return Math.max(0.5, Number((subtotalUsd * CIRCULO_AURA_FEE_RATE).toFixed(2)));
}

const CLOSED_RES_STATUSES = new Set([
  'completed', 'completada', 'COMPLETED_IN_STORE',
  'cancelled', 'cancelada', 'ATTENDED_NO_SALE', 'REJECTED_OUT_OF_STOCK',
]);

export function claveProductoCirculo(storeId?: string | null, productId?: string | null): string {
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

export function formatearTiempoRestanteCirculo(expiresAt?: string | null): string {
  if (!expiresAt) return '48h restantes';
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (diffMs <= 0) return 'Cerrando...';

  const totalMin = Math.floor(diffMs / 60000);
  const horas = Math.floor(totalMin / 60);
  const mins = totalMin % 60;

  if (horas >= 1) return `${horas}h ${String(mins).padStart(2, '0')}m`;
  return `${Math.max(1, mins)}m`;
}

function mapearParticipantes(rawMembers: any[]): ParticipantePublicoCirculo[] {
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

export async function obtenerEstadoCirculos(usuarioId?: string | null): Promise<{
  gruposPorProducto: Record<string, GrupoCirculo>;
  gruposPorId: Record<string, GrupoCirculo>;
  miembrosPorGrupo: Record<string, MiembroCirculo>;
}> {
  const ahora = new Date().toISOString();
  const gruposPorProducto: Record<string, GrupoCirculo> = {};
  const gruposPorId: Record<string, GrupoCirculo> = {};
  const miembrosPorGrupo: Record<string, MiembroCirculo> = {};

  try {
    // 1. Traer grupos OPEN vigentes junto con sus participantes (sin exponer teléfonos)
    const { data: gruposAbiertos } = await supabase
      .from('circulo_groups')
      .select('*, circulo_members(id, user_id, customer_name, units_requested, selected_variant, status, created_at)')
      .eq('status', 'OPEN')
      .gt('expires_at', ahora)
      .order('created_at', { ascending: false });

    (gruposAbiertos || []).forEach((g: any) => {
      const grupoLimpio: GrupoCirculo = {
        ...g,
        participantes: mapearParticipantes(g.circulo_members),
      };
      const clave = claveProductoCirculo(g.store_id, g.product_id);
      if (!gruposPorProducto[clave]) {
        gruposPorProducto[clave] = grupoLimpio;
      }
      gruposPorId[g.id] = grupoLimpio;
    });

    // 2. Participaciones propias del usuario (sin seleccionar columnas revocadas customer_phone/pin_code de circulo_members)
    if (usuarioId && UUID_RE.test(usuarioId)) {
      const { data: misParticipaciones } = await supabase
        .from('circulo_members')
        .select(
          'id, group_id, user_id, customer_name, units_requested, selected_variant, status, reservation_id, created_at, updated_at, circulo_groups(*, circulo_members(id, user_id, customer_name, units_requested, selected_variant, status, created_at))'
        )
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
          .select('id, pin_code, customer_phone, status, aura_fee_status, unlock_fee_usd')
          .in('id', resIds);
        (resRows || []).forEach((r: any) => reservasById.set(r.id, r));
      }

      (misParticipaciones || []).forEach((m: any) => {
        const gRaw = m.circulo_groups;
        if (!gRaw) return;

        const resInfo = m.reservation_id ? reservasById.get(m.reservation_id) : null;
        const resStatus = resInfo?.status ? String(resInfo.status) : null;

        // Si el retiro ya se completó o se canceló en tienda, liberar el producto para nuevas circulos
        if (resStatus && CLOSED_RES_STATUSES.has(resStatus)) {
          return;
        }

        const grupoLimpio: GrupoCirculo = {
          ...gRaw,
          participantes: mapearParticipantes(gRaw.circulo_members),
        };

        const clave = claveProductoCirculo(grupoLimpio.store_id, grupoLimpio.product_id);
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
          customer_phone: resInfo?.customer_phone || '',
          units_requested: m.units_requested,
          selected_variant: m.selected_variant || 'Estándar',
          status: m.status,
          pin_code: resInfo?.pin_code || null,
          reservation_id: m.reservation_id,
          reservation_status: resStatus,
          aura_fee_status: resInfo?.aura_fee_status || null,
          unlock_fee_usd: resInfo?.unlock_fee_usd !== undefined ? Number(resInfo.unlock_fee_usd) : null,
          created_at: m.created_at,
        };

        gruposPorId[grupoLimpio.id] = grupoLimpio;

        if (desbloqueadoReciente) {
          // Priorizar el grupo recién desbloqueado del usuario para que nunca desaparezca si otro usuario abrió uno nuevo
          gruposPorProducto[clave] = grupoLimpio;
        } else if (abiertoVigente && !gruposPorProducto[clave]) {
          gruposPorProducto[clave] = grupoLimpio;
        }
      });
    }
  } catch (err) {
    console.warn('Error cargando estado de Circulos:', err);
  }

  return { gruposPorProducto, gruposPorId, miembrosPorGrupo };
}

export async function obtenerGrupoCirculoPorId(groupId: string): Promise<GrupoCirculo | null> {
  if (!UUID_RE.test(groupId)) return null;
  try {
    const { data } = await supabase
      .from('circulo_groups')
      .select('*, circulo_members(id, user_id, customer_name, units_requested, selected_variant, status, created_at)')
      .eq('id', groupId)
      .maybeSingle();

    if (!data) return null;
    return {
      ...data,
      participantes: mapearParticipantes((data as any).circulo_members),
    } as GrupoCirculo;
  } catch {
    return null;
  }
}

export async function unirseACirculo(params: {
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
  grupo?: GrupoCirculo;
  miembro?: MiembroCirculo;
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
    // 1. Verificar bloqueo de cuenta y reputación
    const { data: perfil } = await supabase
      .from('profiles')
      .select('trust_score, is_blocked, block_reason')
      .eq('id', usuarioId)
      .maybeSingle();

    if (perfil?.is_blocked) {
      return {
        exito: false,
        error: perfil.block_reason || 'Tu cuenta está suspendida temporalmente.',
      };
    }

    const reputacion = Math.max(0, Number(perfil?.trust_score ?? 0));

    if (reputacion < REPUTACION_MINIMA_CIRCULOS) {
      return {
        exito: false,
        error: `Necesitas al menos ${REPUTACION_MINIMA_CIRCULOS} pts de reputación para entrar a un Círculo (actual: ${reputacion} pts). Completa una reserva en tienda para recuperar puntos.`,
      };
    }

    // 2. Buscar grupo OPEN vigente para (store_id, product_id)
    const ahora = new Date().toISOString();
    let { data: grupoActual } = await supabase
      .from('circulo_groups')
      .select('*, circulo_members(id, user_id, units_requested, status)')
      .eq('store_id', storeId)
      .eq('product_id', productId)
      .eq('status', 'OPEN')
      .gt('expires_at', ahora)
      .maybeSingle();

    // 3. Verificar límite de círculos activos simultáneos (solo salas OPEN vigentes, ignorando salas vencidas)
    const yaEstaEnEsteGrupo = Boolean(
      grupoActual?.circulo_members?.some(
        (m: any) => m.user_id === usuarioId && m.status === 'JOINED'
      )
    );

    if (!yaEstaEnEsteGrupo) {
      const { data: misJoined } = await supabase
        .from('circulo_members')
        .select('id, circulo_groups!inner(status, expires_at)')
        .eq('user_id', usuarioId)
        .eq('status', 'JOINED')
        .eq('circulo_groups.status', 'OPEN')
        .gt('circulo_groups.expires_at', ahora);

      const activasCount = Array.isArray(misJoined) ? misJoined.length : 0;

      if (activasCount >= MAX_CIRCULOS_ACTIVOS_POR_USUARIO) {
        return {
          exito: false,
          error: `Ya participas en ${MAX_CIRCULOS_ACTIVOS_POR_USUARIO} Círculos activos. Completa o libera uno antes de entrar a otro.`,
        };
      }
    }

    // 4. Crear grupo si no existe aún (el trigger Fase 3 limpia salas vencidas y valida precio real)
    if (!grupoActual) {
      const venceEn = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
      const { data: creado, error: errCrear } = await supabase
        .from('circulo_groups')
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
        .select('*, circulo_members(id, user_id, units_requested, status)')
        .maybeSingle();

      if (errCrear) {
        const { data: reintento } = await supabase
          .from('circulo_groups')
          .select('*, circulo_members(id, user_id, units_requested, status)')
          .eq('store_id', storeId)
          .eq('product_id', productId)
          .eq('status', 'OPEN')
          .gt('expires_at', ahora)
          .maybeSingle();
        if (!reintento) {
          return { exito: false, error: errCrear.message || 'No se pudo iniciar el círculo.' };
        }
        grupoActual = reintento;
      } else {
        grupoActual = creado;
      }
    }

    // 5. Calcular tope exacto de unidades disponibles sin pasarse de target_units
    const unidadesDeOtros = (grupoActual.circulo_members || [])
      .filter((m: any) => m.user_id !== usuarioId && (m.status === 'JOINED' || m.status === 'CONFIRMED'))
      .reduce((acc: number, m: any) => acc + Number(m.units_requested || 0), 0);

    const cuposDisponibles = Math.max(1, Number(grupoActual.target_units) - unidadesDeOtros);
    const cantidadLimpia = Math.max(1, Math.min(cuposDisponibles, Math.floor(unidades)));

    // 6. Registrar o actualizar participación (dispara trigger SQL)
    const { error: errMiembro } = await supabase
      .from('circulo_members')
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
        .from('circulo_groups')
        .select('*, circulo_members(id, user_id, customer_name, units_requested, selected_variant, status, created_at)')
        .eq('id', grupoActual.id)
        .single(),
      supabase
        .from('circulo_members')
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
        participantes: mapearParticipantes((grupoActualizado as any)?.circulo_members),
      } as GrupoCirculo,
      miembro: { ...(miembroActualizado as MiembroCirculo), ...resExtra },
    };
  } catch (err: any) {
    return { exito: false, error: err?.message || 'Error al conectar con el círculo.' };
  }
}

export async function salirDeCirculo(groupId: string, usuarioId: string): Promise<boolean> {
  try {
    const { error } = await supabase
      .from('circulo_members')
      .delete()
      .eq('group_id', groupId)
      .eq('user_id', usuarioId)
      .eq('status', 'JOINED');
    if (error) return false;

    // Si el grupo quedó vacío (0 participantes), cerrarlo para que no cuente como sala activa fantasma
    const { count } = await supabase
      .from('circulo_members')
      .select('id', { count: 'exact', head: true })
      .eq('group_id', groupId)
      .in('status', ['JOINED', 'CONFIRMED']);

    if ((count ?? 0) === 0) {
      await supabase
        .from('circulo_groups')
        .update({ status: 'CANCELLED', current_units: 0, updated_at: new Date().toISOString() })
        .eq('id', groupId)
        .eq('status', 'OPEN');
    }
    return true;
  } catch {
    return false;
  }
}
