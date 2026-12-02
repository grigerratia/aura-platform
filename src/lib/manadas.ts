// Lógica de negocio real para Compras en Manada (precio mayorista colaborativo)
import { supabase } from '@/lib/supabase';
import { Product, Store } from '@/types';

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
}

export interface MiembroManada {
  id: string;
  group_id: string;
  user_id: string;
  customer_name: string;
  customer_phone: string;
  units_requested: number;
  status: 'JOINED' | 'CONFIRMED' | 'CANCELLED';
  pin_code?: string | null;
  reservation_id?: string | null;
  created_at: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function claveProductoManada(storeId?: string | null, productId?: string | null): string {
  return `${storeId || ''}::${productId || ''}`;
}

export async function obtenerEstadoManadas(usuarioId?: string | null): Promise<{
  gruposPorProducto: Record<string, GrupoManada>;
  miembrosPorGrupo: Record<string, MiembroManada>;
}> {
  const ahora = new Date().toISOString();
  const gruposPorProducto: Record<string, GrupoManada> = {};
  const miembrosPorGrupo: Record<string, MiembroManada> = {};

  try {
    // 1. Traer grupos OPEN vigentes
    const { data: gruposAbiertos } = await supabase
      .from('manada_groups')
      .select('*')
      .eq('status', 'OPEN')
      .gt('expires_at', ahora)
      .order('created_at', { ascending: false });

    (gruposAbiertos || []).forEach((g: any) => {
      const clave = claveProductoManada(g.store_id, g.product_id);
      if (!gruposPorProducto[clave]) {
        gruposPorProducto[clave] = g as GrupoManada;
      }
    });

    // 2. Si el usuario inició sesión, traer también sus participaciones (incluyendo UNLOCKED recientes)
    if (usuarioId && UUID_RE.test(usuarioId)) {
      const { data: misParticipaciones } = await supabase
        .from('manada_members')
        .select('*, manada_groups(*)')
        .eq('user_id', usuarioId)
        .in('status', ['JOINED', 'CONFIRMED'])
        .order('created_at', { ascending: false })
        .limit(30);

      (misParticipaciones || []).forEach((m: any) => {
        const grupo = m.manada_groups as GrupoManada | null;
        if (!grupo) return;

        miembrosPorGrupo[grupo.id] = {
          id: m.id,
          group_id: m.group_id,
          user_id: m.user_id,
          customer_name: m.customer_name,
          customer_phone: m.customer_phone,
          units_requested: m.units_requested,
          status: m.status,
          pin_code: m.pin_code,
          reservation_id: m.reservation_id,
          created_at: m.created_at,
        };

        const clave = claveProductoManada(grupo.store_id, grupo.product_id);
        const desbloqueadoReciente =
          grupo.status === 'UNLOCKED' &&
          grupo.unlocked_at &&
          Date.now() - new Date(grupo.unlocked_at).getTime() < 24 * 60 * 60 * 1000;

        if (desbloqueadoReciente && !gruposPorProducto[clave]) {
          gruposPorProducto[clave] = grupo;
        } else if (grupo.status === 'OPEN' && new Date(grupo.expires_at).getTime() > Date.now()) {
          gruposPorProducto[clave] = grupo;
        }
      });
    }
  } catch (err) {
    console.warn('Error cargando estado de Manadas:', err);
  }

  return { gruposPorProducto, miembrosPorGrupo };
}

export async function unirseAManada(params: {
  producto: Product;
  tienda?: Store;
  usuarioId: string;
  nombreCliente: string;
  telefonoCliente: string;
  unidades: number;
  tasaBcv: number;
}): Promise<{
  exito: boolean;
  grupo?: GrupoManada;
  miembro?: MiembroManada;
  error?: string;
}> {
  const { producto, tienda, usuarioId, nombreCliente, telefonoCliente, unidades, tasaBcv } = params;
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
  const cantidadLimpia = Math.max(1, Math.min(metaUnidades, Math.floor(unidades)));

  try {
    // 1. Buscar grupo OPEN vigente para (store_id, product_id)
    const ahora = new Date().toISOString();
    let { data: grupoActual } = await supabase
      .from('manada_groups')
      .select('*')
      .eq('store_id', storeId)
      .eq('product_id', productId)
      .eq('status', 'OPEN')
      .gt('expires_at', ahora)
      .maybeSingle();

    // 2. Si no existe, crearlo (manejando carrera por índice único)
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
        .select('*')
        .maybeSingle();

      if (errCrear) {
        // Si otro usuario creó el grupo milisegundos antes, volver a consultarlo
        const { data: reintento } = await supabase
          .from('manada_groups')
          .select('*')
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

    // 3. Registrar o actualizar participación (el trigger actualiza conteo y desbloquea si llega a la meta)
    const { error: errMiembro } = await supabase
      .from('manada_members')
      .upsert(
        {
          group_id: grupoActual.id,
          user_id: usuarioId,
          customer_name: nombreCliente.trim() || 'Cliente Aura',
          customer_phone: telefonoCliente.trim() || 'Sin teléfono',
          units_requested: cantidadLimpia,
          status: 'JOINED',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'group_id,user_id' }
      );

    if (errMiembro) {
      return { exito: false, error: errMiembro.message || 'No se pudo registrar tu cupo.' };
    }

    // 4. Releer grupo y miembro ya procesados por el trigger SQL
    const [{ data: grupoActualizado }, { data: miembroActualizado }] = await Promise.all([
      supabase.from('manada_groups').select('*').eq('id', grupoActual.id).single(),
      supabase
        .from('manada_members')
        .select('*')
        .eq('group_id', grupoActual.id)
        .eq('user_id', usuarioId)
        .single(),
    ]);

    return {
      exito: true,
      grupo: grupoActualizado as GrupoManada,
      miembro: miembroActualizado as MiembroManada,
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
