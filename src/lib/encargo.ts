// src/lib/encargo.ts
// Arquitectura completa de "El Encargo" - Búsqueda Inversa en Tiempo Real

import { supabase } from '@/lib/supabase';
import { EncargoRequest, EncargoQuote, Store } from '@/types';
import { AURA_OFFICIAL_CATEGORIES } from '@/lib/categories';
import { resolveAuraLevel } from '@/lib/auraPoints';
import { getAuthHeaders } from '@/lib/clientAuth';
import { isStoreVerified, PUBLIC_STORE_COLUMNS } from '@/lib/storeStatus';

const SAFE_ENCARGO_REQ_COLUMNS =
  'id, user_id, customer_name, query_text, category_id, city, status, expires_at, created_at';

export interface CreateEncargoRequestParams {
  userId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  queryText: string;
  categoryId: string;
  city?: string;
}

export interface SubmitEncargoQuoteParams {
  requestId: string;
  storeId: string;
  priceUsd: number;
  quickNote?: string;
  photoUrl?: string;
  publishToCatalog?: boolean;
  initialStock?: number;
}

export interface AcceptEncargoQuoteParams {
  quoteId: string;
  customerName?: string;
  customerPhone?: string;
  bcvRate?: number;
}

/**
 * Consulta la cantidad de solicitudes lanzadas por el usuario en las últimas 24 horas.
 */
export async function getUser24hEncargoCount(userId?: string | null, phone?: string | null): Promise<number> {
  try {
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    let query = supabase
      .from('encargo_requests')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', twentyFourHoursAgo);

    if (userId) {
      query = query.eq('user_id', userId);
    } else if (phone && phone !== '04120000000') {
      query = query.eq('customer_phone', phone);
    } else {
      return 0;
    }

    const { count, error } = await query;
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

/**
 * 1. LANZAR EL ENCARGO
 * Inserta directamente en la tabla encargo_requests de Supabase.
 */
export async function createEncargoRequest(params: CreateEncargoRequestParams): Promise<{
  success: boolean;
  request?: EncargoRequest;
  error?: string;
}> {
  const cleanQuery = params.queryText.trim();
  if (!cleanQuery) {
    return { success: false, error: 'Ingresa qué artículo estás buscando.' };
  }

  // Aplicar tope diario de Encargos según Nivel Aura (Bronce:2, Plata:4, Oro:6, Platino:10)
  if (params.userId) {
    try {
      const [{ data: prof }, count24h] = await Promise.all([
        supabase.from('profiles').select('trust_score, is_blocked').eq('id', params.userId).maybeSingle(),
        getUser24hEncargoCount(params.userId, params.customerPhone),
      ]);
      if (prof?.is_blocked) {
        return { success: false, error: 'Tu cuenta está suspendida temporalmente.' };
      }
      const level = resolveAuraLevel(Number(prof?.trust_score ?? 0));
      if (count24h >= level.maxEncargoPerDay) {
        return {
          success: false,
          error: `Alcanzaste tu límite de ${level.maxEncargoPerDay} encargos en 24h (Nivel ${level.name}).`,
        };
      }
    } catch {}
  }

  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  try {
    const insertPayload = {
      user_id: params.userId || null,
      customer_name: params.customerName?.trim() || 'Comprador Explorar',
      customer_phone: params.customerPhone?.trim() || null,
      query_text: cleanQuery,
      category_id: params.categoryId || 'moda',
      city: params.city || 'Cumaná',
      status: 'OPEN',
      expires_at: expiresAt,
    };

    const { data, error } = await supabase
      .from('encargo_requests')
      .insert([insertPayload])
      .select(SAFE_ENCARGO_REQ_COLUMNS)
      .single();

    if (error) {
      console.error('Error insertando encargo_request en Supabase:', error);
      return { success: false, error: error.message };
    }

    return {
      success: true,
      request: data as EncargoRequest,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Error al conectar con la base de datos.' };
  }
}

/**
 * 2. RESPONDER AL ENCARGO EN 3 SEGUNDOS (Comerciante / Mostrador)
 * Candado B2B y auto-alimentación directa en el catálogo de Supabase.
 */
export async function submitEncargoQuote(params: SubmitEncargoQuoteParams): Promise<{
  success: boolean;
  quote?: EncargoQuote;
  quotaExceeded?: boolean;
  autoSeededProductId?: string;
  error?: string;
  message?: string;
}> {
  try {
    if (!params.priceUsd || params.priceUsd <= 0) {
      return { success: false, error: 'Ingresa un precio válido en dólares ($ USD).' };
    }

    // 1. Obtener datos públicos seguros de la tienda desde Supabase
    const { data: store, error: storeErr } = await supabase
      .from('stores')
      .select(PUBLIC_STORE_COLUMNS)
      .eq('id', params.storeId)
      .maybeSingle();

    if (storeErr || !store) {
      console.error('Error buscando vitrina para cotizar:', storeErr);
      return { success: false, error: 'Vitrina comercial no encontrada en la base de datos.' };
    }

    if (!isStoreVerified(store)) {
      return {
        success: false,
        error: 'Tu vitrina debe estar verificada y activa para enviar cotizaciones en El Encargo.',
      };
    }

    const currentQuotaUsed = store?.encargo_quota_used ?? 0;
    const isBasicPlan = !store?.plan_tier || store.plan_tier === 'VITRINA_20';

    if (isBasicPlan && currentQuotaUsed >= 5) {
      return {
        success: false,
        quotaExceeded: true,
        message: 'Límite mensual de 5 cotizaciones alcanzado. Actualiza al Plan Acelerador ($45/mes).'
      };
    }

    // Obtener información de la solicitud para auto-seeding
    const { data: reqData } = await supabase
      .from('encargo_requests')
      .select('query_text, category_id, status, expires_at')
      .eq('id', params.requestId)
      .maybeSingle();

    if (
      !reqData ||
      reqData.status !== 'OPEN' ||
      (reqData.expires_at && new Date(reqData.expires_at).getTime() <= Date.now())
    ) {
      return { success: false, error: 'Esta solicitud de Encargo ya expiró o fue cerrada.' };
    }

    const productTitle = reqData?.query_text || 'Artículo Consultado';
    const productCategory = reqData?.category_id || 'Moda';

    // 2. PUBLICACIÓN EN CATÁLOGO (solo si el comercio lo activa y respeta el límite del plan)
    let autoSeededProductId: string | undefined;
    if (params.publishToCatalog) {
      try {
        let canPublish = true;
        if (isBasicPlan) {
          const { count: activeProdCount } = await supabase
            .from('store_products')
            .select('id', { count: 'exact', head: true })
            .eq('store_id', params.storeId)
            .eq('is_active', true);
          if ((activeProdCount ?? 0) >= 30) {
            canPublish = false;
          }
        }

        if (canPublish) {
          const uniqueSlug = `${productTitle.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
          const safeStock = Math.max(1, Math.min(999, Math.round(params.initialStock || 1)));

          const { data: newProd, error: pError } = await supabase
            .from('products')
            .insert([{
              name: productTitle,
              slug: uniqueSlug,
              description: params.quickNote ? `Cotizado vía El Encargo: ${params.quickNote}` : 'Disponible en vitrina física',
              category: productCategory,
              category_archetype: 'RETAIL_STANDARD',
              regular_price_usd: params.priceUsd,
              aura_price_usd: params.priceUsd,
              price: params.priceUsd,
              unlock_fee_usd: 0,
              image_url: params.photoUrl || null,
              auto_confirm_stock: true,
              published_at: new Date().toISOString(),
            }])
            .select('id')
            .single();

          if (pError) {
            console.error('Error insertando producto desde Encargo:', pError);
          }

          if (newProd?.id) {
            autoSeededProductId = newProd.id;
            const { error: spError } = await supabase
              .from('store_products')
              .insert([{
                store_id: params.storeId,
                product_id: newProd.id,
                price: params.priceUsd,
                stock: safeStock,
                is_active: true,
                discount_percent: 0,
                has_discount: false,
                is_wholesale: false,
                metadata: {
                  is_wholesale: false,
                  has_discount: false,
                  source: 'encargo_opt_in',
                },
              }]);

            if (spError) {
              console.error('Error asociando producto en store_products:', spError);
            }
          }
        }
      } catch (prodErr) {
        console.warn('Publicación opcional en catálogo omitida:', prodErr);
      }
    }

    // 3. Insertar cotización en la tabla encargo_quotes
    const quotePayload = {
      request_id: params.requestId,
      store_id: params.storeId,
      price_usd: params.priceUsd,
      quick_note: params.quickNote ? params.quickNote.slice(0, 90).trim() : null,
      photo_url: params.photoUrl || null,
      auto_seeded_product_id: autoSeededProductId || null,
      status: 'SENT',
    };

    const { data: quote, error: quoteErr } = await supabase
      .from('encargo_quotes')
      .insert([quotePayload])
      .select('*')
      .single();

    if (quoteErr) {
      console.error('Error insertando cotización en Supabase:', quoteErr);
      return { success: false, error: quoteErr.message };
    }

    // Incrementar cuota usada en la tienda
    await supabase
      .from('stores')
      .update({ encargo_quota_used: currentQuotaUsed + 1 })
      .eq('id', params.storeId);

    const fullQuote: EncargoQuote = {
      ...quote,
      store: {
        id: store.id,
        name: store.name,
        slug: store.slug,
        rating: store.rating || 4.9,
        sector_zone: store.sector_zone || store.zone || 'Sector Centro',
        zone: store.zone,
        address: store.address,
        whatsapp: store.owner_whatsapp ? String(store.owner_whatsapp) : undefined,
        logo_url: store.logo_url,
      } as Store,
    };

    return {
      success: true,
      quote: fullQuote,
      autoSeededProductId,
    };
  } catch (err: any) {
    console.error('Error en submitEncargoQuote:', err);
    return { success: false, error: err.message || 'Error al cotizar.' };
  }
}

/**
 * 3. ACEPTAR COTIZACIÓN GANADORA (Comprador)
 * Actualiza estados en Supabase y crea la reserva en la tabla reservations.
 */
export async function acceptEncargoQuote(params: AcceptEncargoQuoteParams): Promise<{
  success: boolean;
  reservation?: any;
  revealedStore?: Partial<Store>;
  error?: string;
}> {
  try {
    const res = await fetch('/api/encargo/accept', {
      method: 'POST',
      headers: await getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        quoteId: params.quoteId,
        customerName: params.customerName,
        customerPhone: params.customerPhone,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data?.success) {
      return {
        success: false,
        error: data?.error || 'No se pudo aceptar la cotización.',
      };
    }
    return {
      success: true,
      reservation: data.reservation,
      revealedStore: data.revealedStore,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error al aceptar cotización.' };
  }
}

/**
 * Carga cotizaciones activas de una solicitud para el comprador en Explorar
 */
export async function fetchQuotesForRequest(requestId: string): Promise<EncargoQuote[]> {
  try {
    const { data: quotes, error: quotesErr } = await supabase
      .from('encargo_quotes')
      .select('*')
      .eq('request_id', requestId)
      .order('created_at', { ascending: false });

    if (quotesErr || !quotes || quotes.length === 0) {
      if (quotesErr) console.warn('Error fetching quotes from Supabase:', quotesErr);
      return [];
    }

    // Obtener los comercios vinculados de manera segura
    const storeIds = Array.from(new Set(quotes.map((q) => q.store_id).filter(Boolean)));
    let storeMap: Record<string, Partial<Store>> = {};

    if (storeIds.length > 0) {
      const { data: stores } = await supabase
        .from('stores')
        .select('id, name, slug, sector_zone, zone, address, rating, reviews_count, logo_url')
        .in('id', storeIds);

      if (stores) {
        storeMap = stores.reduce((acc, s) => {
          acc[s.id] = s;
          return acc;
        }, {} as Record<string, Partial<Store>>);
      }
    }

    return quotes.map((q) => ({
      ...q,
      store: storeMap[q.store_id] || {
        id: q.store_id,
        name: 'Vitrina Local',
        sector_zone: 'Sector Centro',
        rating: 4.9,
      },
    })) as unknown as EncargoQuote[];
  } catch (err) {
    console.warn('Error en fetchQuotesForRequest:', err);
    return [];
  }
}

/**
 * Carga solicitudes abiertas de Encargo para una tienda física
 */
export async function fetchOpenRequestsForStore(
  storeId: string,
  categoryId?: string
): Promise<(EncargoRequest & { alreadyQuoted?: boolean })[]> {
  try {
    const now = new Date().toISOString();
    let query = supabase
      .from('encargo_requests')
      .select(SAFE_ENCARGO_REQ_COLUMNS)
      .eq('status', 'OPEN')
      .gt('expires_at', now)
      .order('created_at', { ascending: false })
      .limit(20);

    // Filtrar solicitudes por la categoría oficial de la tienda
    if (categoryId && categoryId.trim()) {
      const normCat = categoryId.toLowerCase().trim();
      const catOficial = AURA_OFFICIAL_CATEGORIES.find(
        (c) =>
          c.id.toLowerCase() === normCat ||
          c.name.toLowerCase() === normCat ||
          c.slug.toLowerCase() === normCat
      );
      if (catOficial) {
        query = query.eq('category_id', catOficial.id);
      }
    }

    const { data, error } = await query;
    if (error || !data) {
      if (error) console.error('Error fetching open encargo requests:', error);
      return [];
    }

    // Marcar cuáles ya fueron cotizadas por esta vitrina
    const reqIds = data.map((r) => r.id);
    const quotedSet = new Set<string>();

    if (reqIds.length > 0) {
      const { data: quotes } = await supabase
        .from('encargo_quotes')
        .select('request_id')
        .eq('store_id', storeId)
        .in('request_id', reqIds);

      if (quotes) {
        quotes.forEach((q) => quotedSet.add(q.request_id));
      }
    }

    return data.map((r) => ({
      ...r,
      alreadyQuoted: quotedSet.has(r.id),
    })) as (EncargoRequest & { alreadyQuoted?: boolean })[];
  } catch {
    return [];
  }
}
