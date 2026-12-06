import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { createClient } from '@/lib/server';
import { createSpidiPartner } from '@/lib/spidi';
import { COOKIE_MASTER, verificarTokenSesion } from '@/lib/sessionToken';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractBankCode(raw?: string | null): string {
  const match = String(raw || '').match(/\b(0\d{3}|\d{3,4})\b/);
  return match ? match[1] : '';
}

function cleanIdentification(raw?: string | null): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .trim();
}

function cleanDigits(raw?: string | null): string {
  return String(raw || '').replace(/\D/g, '');
}

async function authorizeStoreAccess(
  req: NextRequest,
  storeOwnerId?: string | null
): Promise<boolean> {
  const masterToken = req.cookies.get(COOKIE_MASTER)?.value;
  const masterSession = verificarTokenSesion<{ role: string }>(masterToken);
  if (masterSession?.role === 'master') return true;

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return false;
    if (storeOwnerId && storeOwnerId === user.id) return true;

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle();
    return profile?.role === 'admin';
  } catch {
    return false;
  }
}

/**
 * POST /api/spidi/partner
 * Registra una tienda en SPIDI (/v1/ext/partner) y guarda su split_recipient_agreement_id (rcv_...).
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const storeId = String(body?.storeId || '').trim();

    if (!UUID_RE.test(storeId)) {
      return NextResponse.json({ error: 'storeId inválido.' }, { status: 400 });
    }

    const { data: store } = await supabaseAdmin
      .from('stores')
      .select('*')
      .eq('id', storeId)
      .maybeSingle();

    if (!store) {
      return NextResponse.json({ error: 'Tienda no encontrada.' }, { status: 404 });
    }

    const authorized = await authorizeStoreAccess(req, store.owner_id);
    if (!authorized) {
      return NextResponse.json({ error: 'No autorizado para configurar SPIDI en esta tienda.' }, { status: 401 });
    }

    if (store.spidi_recipient_agreement_id && !body.forceRecreate) {
      return NextResponse.json({
        success: true,
        alreadyConfigured: true,
        data: {
          storeId: store.id,
          partnerId: store.spidi_partner_id,
          shortName: store.spidi_short_name,
          bankAccountId: store.spidi_bank_account_id,
          recipientAgreementId: store.spidi_recipient_agreement_id,
        },
      });
    }

    const pm = (store.pago_movil && typeof store.pago_movil === 'object' ? store.pago_movil : {}) as Record<string, any>;
    const name = String(body.name || store.name || '').trim();
    const identification = cleanIdentification(body.identification || store.rif || pm.id_doc);
    const contactEmail = String(body.contact_email || store.email || `${store.slug || 'tienda'}@aura.com.ve`).trim();
    const contactPhone = cleanDigits(body.contact_phone || store.whatsapp || store.owner_whatsapp || pm.phone);
    const bankCode = extractBankCode(body.bank_code || pm.bank);
    const paymentTarget = cleanDigits(body.payment_phone_or_cnta || pm.phone || store.whatsapp || store.owner_whatsapp);
    const userType: 'personal' | 'comercial' =
      body.user_type === 'personal' ? 'personal' : 'comercial';

    const missing: string[] = [];
    if (!name) missing.push('name');
    if (!identification) missing.push('identification (RIF/CI)');
    if (!contactEmail) missing.push('contact_email');
    if (!contactPhone) missing.push('contact_phone');
    if (!bankCode) missing.push('bank_code (ej. 0102)');
    if (!paymentTarget) missing.push('payment_phone_or_cnta');

    if (missing.length > 0) {
      return NextResponse.json(
        { error: `Faltan datos bancarios/fiscales de la tienda: ${missing.join(', ')}` },
        { status: 400 }
      );
    }

    const partnerRes = await createSpidiPartner({
      name,
      identification,
      contact_email: contactEmail,
      contact_phone: contactPhone,
      bank_code: bankCode,
      payment_phone_or_cnta: paymentTarget,
      user_type: userType,
    });

    const p = partnerRes.data;
    const { error: updateErr } = await supabaseAdmin
      .from('stores')
      .update({
        spidi_partner_id: p.partner_id,
        spidi_short_name: p.short_name,
        spidi_bank_account_id: p.bank_account_id,
        spidi_recipient_agreement_id: p.split_recipient_agreement_id,
        spidi_onboarded_at: new Date().toISOString(),
      })
      .eq('id', store.id);

    if (updateErr) {
      return NextResponse.json(
        { error: `Partner creado en SPIDI (${p.split_recipient_agreement_id}), pero falló guardar en Supabase: ${updateErr.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        storeId: store.id,
        partnerId: p.partner_id,
        shortName: p.short_name,
        bankAccountId: p.bank_account_id,
        recipientAgreementId: p.split_recipient_agreement_id,
      },
    });
  } catch (err: any) {
    console.error('[SPIDI Partner Error]', err);
    return NextResponse.json(
      { error: err.message || 'Error al registrar comercio en SPIDI.' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/spidi/partner
 * Permite vincular manualmente un split_recipient_agreement_id (rcv_...) existente a una tienda.
 */
export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const storeId = String(body?.storeId || '').trim();
    const recipientAgreementId = String(body?.recipientAgreementId || '').trim();

    if (!UUID_RE.test(storeId)) {
      return NextResponse.json({ error: 'storeId inválido.' }, { status: 400 });
    }
    if (!recipientAgreementId.startsWith('rcv_')) {
      return NextResponse.json(
        { error: 'El identificador de receptor SPIDI debe comenzar con rcv_.' },
        { status: 400 }
      );
    }

    const { data: store } = await supabaseAdmin
      .from('stores')
      .select('id, owner_id')
      .eq('id', storeId)
      .maybeSingle();

    if (!store) {
      return NextResponse.json({ error: 'Tienda no encontrada.' }, { status: 404 });
    }

    const authorized = await authorizeStoreAccess(req, store.owner_id);
    if (!authorized) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const { error } = await supabaseAdmin
      .from('stores')
      .update({
        spidi_recipient_agreement_id: recipientAgreementId,
        spidi_onboarded_at: new Date().toISOString(),
      })
      .eq('id', store.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, storeId: store.id, recipientAgreementId });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error al vincular receptor.' }, { status: 500 });
  }
}
