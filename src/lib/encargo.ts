// src/lib/encargo.ts
// Arquitectura completa de "El Encargo" - Búsqueda Inversa en Tiempo Real

import { supabase } from '@/lib/supabase';
import { EncargoRequest, EncargoQuote, Store } from '@/types';
import { AURA_OFFICIAL_CATEGORIES } from '@/lib/categories';
import { resolveAuraLevel } from '@/lib/auraPoints';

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
      .select('*')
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

    // 1. Obtener datos de la tienda desde Supabase
    const { data: store, error: storeErr } = await supabase
      .from('stores')
      .select('*')
      .eq('id', params.storeId)
      .maybeSingle();

    if (storeErr || !store) {
      console.error('Error buscando vitrina para cotizar:', storeErr);
      return { success: false, error: 'Vitrina comercial no encontrada en la base de datos.' };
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
      .select('query_text, category_id')
      .eq('id', params.requestId)
      .maybeSingle();

    const productTitle = reqData?.query_text || 'Artículo Consultado';
    const productCategory = reqData?.category_id || 'Moda';

    // 2. PUBLICACIÓN EN CATÁLOGO (solo si el comercio lo activa explícitamente)
    let autoSeededProductId: string | undefined;
    if (params.publishToCatalog) {
      try {
        const uniqueSlug = `${productTitle.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
        const safeStock = Math.max(1, Math.min(999, Math.round(params.initialStock || 1)));

        const { data: newProd, error: pError } = await supabase
          .from('products')
          .insert([{
            name: productTitle,
            slug: uniqueSlug,
            description: params.quickNote ? `Cotizado vía El Encargo: ${params.quickNote}` : 'Disponible en vitrina física',
            category: productCategory,
            archetype: 'RETAIL_STANDARD',
            regular_price_usd: params.priceUsd,
            aura_price_usd: params.priceUsd,
            price: params.priceUsd,
            unlock_fee_usd: 0,
            imageUrl: params.photoUrl || null,
            auto_confirm_stock: true,
            published_at: new Date().toISOString(),
          }])
          .select('*')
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
        whatsapp: store.whatsapp,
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
    const pin = Math.floor(1000 + Math.random() * 9000).toString();
    // 3 horas de vigencia estándar (o 7 días si se solicita apartado prolongado)
    const expiresAt = new Date(Date.now() + 180 * 60 * 1000).toISOString();

    // Obtener cotización
    const { data: quote, error: qErr } = await supabase
      .from('encargo_quotes')
      .select('*')
      .eq('id', params.quoteId)
      .single();

    if (qErr || !quote) {
      return { success: false, error: 'No se encontró la cotización seleccionada.' };
    }

    // Obtener tienda y solicitud en paralelo
    const [storeRes, reqRes] = await Promise.all([
      supabase.from('stores').select('*').eq('id', quote.store_id).maybeSingle(),
      quote.request_id
        ? supabase.from('encargo_requests').select('*').eq('id', quote.request_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const targetStore = storeRes.data;
    if (!targetStore) {
      return { success: false, error: 'No se encontró el comercio asociado a la cotización.' };
    }

    const queryText = reqRes.data?.query_text || 'Artículo Consultado';
    const priceUsd = quote.price_usd || 15;

    // Actualizar estados en Supabase
    try {
      await supabase
        .from('encargo_quotes')
        .update({ 
          status: 'ACCEPTED_BY_BUYER',
          pin_code: pin
        })
        .eq('id', params.quoteId);
    } catch {
      await supabase
        .from('encargo_quotes')
        .update({ status: 'ACCEPTED_BY_BUYER' })
        .eq('id', params.quoteId);
    }

    if (quote.request_id) {
      await supabase
        .from('encargo_requests')
        .update({ status: 'LOCKED_WINNER' })
        .eq('id', quote.request_id);

      // Descartar resto de cotizaciones de la misma solicitud
      await supabase
        .from('encargo_quotes')
        .update({ status: 'REJECTED' })
        .eq('request_id', quote.request_id)
        .neq('id', params.quoteId);
    }

    // 4. Resolver product_id válido para evitar violación de foreign key o not-null constraint
    const isValidUUID = (id?: string | null): id is string =>
      Boolean(id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));

    let validProductId: string | null = null;
    if (isValidUUID(quote.auto_seeded_product_id)) {
      const { data: prodCheck } = await supabase
        .from('products')
        .select('id')
        .eq('id', quote.auto_seeded_product_id)
        .maybeSingle();
      if (prodCheck?.id) {
        validProductId = prodCheck.id;
      }
    }

    // Si el producto auto-sembrado no existe, mantener product_id en null (nunca enlazar un producto al azar)

    // 5. Registrar reserva activa de 3 horas en la tabla reservations con user_id
    let authUserId: string | null = null;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      authUserId = session?.user?.id || null;
    } catch {}

    let resData: any = null;
    let rInsertErr: any = null;

    // Intento A: Inserción completa con campos extendidos
    const extendedPayload: Record<string, any> = {
      pin_code: pin,
      store_id: isValidUUID(targetStore.id) ? targetStore.id : null,
      product_id: validProductId,
      product_name: queryText,
      store_name: targetStore.name || null,
      image_url: quote.photo_url || null,
      customer_name: (params.customerName || 'Comprador Explorar (Encargo)').trim(),
      customer_phone: (params.customerPhone || '04120000000').trim(),
      selected_size: 'Única',
      total_price: priceUsd,
      unlock_fee_usd: Math.round(priceUsd * 0.05 * 100) / 100,
      store_pay_balance_usd: priceUsd,
      bcv_rate: params.bcvRate || 1,
      status: 'confirmed',
      payment_type: 'reserva_3h',
      current_step: 'OPTION_A_TICKET',
      category_archetype: 'RETAIL_STANDARD',
      expires_at: expiresAt,
    };
    if (authUserId) extendedPayload.user_id = authUserId;

    const res1 = await supabase
      .from('reservations')
      .insert([extendedPayload])
      .select('*')
      .maybeSingle();

    if (!res1.error && res1.data) {
      resData = res1.data;
    } else {
      // Intento B: Si falla por columnas que no existen en reservations, usar payload central limpio
      const corePayload: Record<string, any> = {
        pin_code: pin,
        store_id: isValidUUID(targetStore.id) ? targetStore.id : null,
        product_id: validProductId,
        customer_name: (params.customerName || 'Comprador Explorar (Encargo)').trim(),
        customer_phone: (params.customerPhone || '04120000000').trim(),
        selected_size: 'Única',
        total_price: priceUsd,
        bcv_rate: params.bcvRate || 1,
        status: 'confirmed',
        expires_at: expiresAt,
      };
      if (authUserId) corePayload.user_id = authUserId;

      const res2 = await supabase
        .from('reservations')
        .insert([corePayload])
        .select('*')
        .maybeSingle();

      if (!res2.error && res2.data) {
        resData = res2.data;
      } else {
        rInsertErr = res2.error || res1.error;
        console.error('Error insertando reserva de encargo en Supabase:', rInsertErr);
      }
    }

    const revealedStore: Partial<Store> = {
      id: targetStore.id,
      name: targetStore.name,
      slug: targetStore.slug,
      address: targetStore.address || targetStore.zone || 'Centro de Cumaná',
      whatsapp: String(targetStore.owner_whatsapp || targetStore.whatsapp || ''),
      logo_url: targetStore.logo_url,
      rating: targetStore.rating || 4.9,
    };

    const returnedReservation = {
      id: resData?.id || `res_${Date.now()}`,
      pin: resData?.pin_code || pin,
      pin_code: resData?.pin_code || pin,
      store_id: targetStore.id,
      store_name: targetStore.name,
      store_whatsapp: String(targetStore.owner_whatsapp || targetStore.whatsapp || ''),
      store_address: targetStore.address || targetStore.zone || 'Centro de Cumaná',
      product_id: validProductId || quote.auto_seeded_product_id || null,
      product_name: queryText,
      product_image: quote.photo_url || null,
      customer_name: params.customerName || 'Comprador Explorar (Encargo)',
      customer_phone: params.customerPhone || '04120000000',
      price_usd: priceUsd,
      total_price: priceUsd,
      unlock_fee_usd: Math.round(priceUsd * 0.05 * 100) / 100,
      store_pay_balance_usd: priceUsd,
      bcv_rate: params.bcvRate || 1,
      status: resData?.status || 'confirmed',
      category_archetype: 'RETAIL_STANDARD',
      expires_at: expiresAt,
      created_at: resData?.created_at || new Date().toISOString(),
    };

    return {
      success: true,
      reservation: returnedReservation,
      revealedStore,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Error al aceptar cotización.' };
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
        .select('*')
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
      .select('*')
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
    let quotedSet = new Set<string>();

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
