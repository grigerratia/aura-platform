import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { COOKIE_MASTER, verificarTokenSesion } from '@/lib/sessionToken';
import {
  normalizePricingConfig,
  resolveEffectivePricing,
  type PlatformPricingConfig,
} from '@/lib/pricingConfig';
import { getServerPlatformPricingConfig, invalidatePricingCache } from '@/lib/pricingServer';

function isMasterAuthorized(req: NextRequest): boolean {
  const token = req.cookies.get(COOKIE_MASTER)?.value;
  const session = verificarTokenSesion<{ role: string }>(token);
  return Boolean(session && session.role === 'master');
}

export async function GET() {
  const config = await getServerPlatformPricingConfig();
  const effective = resolveEffectivePricing(config);
  return NextResponse.json(
    { config, effective },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function PUT(req: NextRequest) {
  if (!isMasterAuthorized(req)) {
    return NextResponse.json(
      { error: 'Sesión Master requerida para actualizar tarifas.' },
      { status: 401 }
    );
  }

  try {
    const body = (await req.json()) as Partial<PlatformPricingConfig>;
    const normalized = normalizePricingConfig(body);

    if (normalized.aura_fee_rate < 0.005 || normalized.aura_fee_rate > 0.25) {
      return NextResponse.json(
        { error: 'La comisión Aura debe estar entre 0.5% y 25%.' },
        { status: 400 }
      );
    }
    if (normalized.aura_fee_min_usd < 0.5 || normalized.aura_fee_min_usd > 50) {
      return NextResponse.json(
        { error: 'El piso mínimo debe estar entre $0.50 y $50.00 (mínimo operativo SPIDI).' },
        { status: 400 }
      );
    }
    if (normalized.aura_fee_max_usd < normalized.aura_fee_min_usd || normalized.aura_fee_max_usd > 500) {
      return NextResponse.json(
        { error: 'El tope máximo debe ser mayor o igual al piso y hasta $500.00.' },
        { status: 400 }
      );
    }
    if (normalized.store_deposit_rate < 0.1 || normalized.store_deposit_rate > 0.8) {
      return NextResponse.json(
        { error: 'La inicial de apartado a tienda debe estar entre 10% y 80%.' },
        { status: 400 }
      );
    }
    if (normalized.circulo_fee_rate < 0.005 || normalized.circulo_fee_rate > 0.15) {
      return NextResponse.json(
        { error: 'La comisión de Circulos debe estar entre 0.5% y 15%.' },
        { status: 400 }
      );
    }

    if (normalized.campaign_active) {
      if (
        normalized.campaign_aura_fee_rate !== null &&
        (normalized.campaign_aura_fee_rate < 0.005 || normalized.campaign_aura_fee_rate > 0.25)
      ) {
        return NextResponse.json(
          { error: 'La comisión de campaña debe estar entre 0.5% y 25%.' },
          { status: 400 }
        );
      }
      if (
        normalized.campaign_aura_fee_min_usd !== null &&
        normalized.campaign_aura_fee_min_usd < 0.5
      ) {
        return NextResponse.json(
          { error: 'El piso mínimo de campaña no puede ser menor a $0.50.' },
          { status: 400 }
        );
      }
      if (
        normalized.campaign_aura_fee_max_usd !== null &&
        normalized.campaign_aura_fee_max_usd <
          (normalized.campaign_aura_fee_min_usd ?? normalized.aura_fee_min_usd)
      ) {
        return NextResponse.json(
          { error: 'El tope de campaña debe ser mayor o igual al piso.' },
          { status: 400 }
        );
      }
    }

    const payload = {
      id: 'default',
      aura_fee_rate: Number(normalized.aura_fee_rate.toFixed(4)),
      aura_fee_min_usd: Number(normalized.aura_fee_min_usd.toFixed(2)),
      aura_fee_max_usd: Number(normalized.aura_fee_max_usd.toFixed(2)),
      store_deposit_rate: Number(normalized.store_deposit_rate.toFixed(4)),
      circulo_fee_rate: Number(normalized.circulo_fee_rate.toFixed(4)),
      campaign_active: normalized.campaign_active,
      campaign_name: normalized.campaign_name,
      campaign_aura_fee_rate:
        normalized.campaign_aura_fee_rate !== null
          ? Number(normalized.campaign_aura_fee_rate.toFixed(4))
          : null,
      campaign_aura_fee_min_usd:
        normalized.campaign_aura_fee_min_usd !== null
          ? Number(normalized.campaign_aura_fee_min_usd.toFixed(2))
          : null,
      campaign_aura_fee_max_usd:
        normalized.campaign_aura_fee_max_usd !== null
          ? Number(normalized.campaign_aura_fee_max_usd.toFixed(2))
          : null,
      campaign_circulo_fee_rate:
        normalized.campaign_circulo_fee_rate !== null
          ? Number(normalized.campaign_circulo_fee_rate.toFixed(4))
          : null,
      campaign_starts_at: normalized.campaign_starts_at,
      campaign_ends_at: normalized.campaign_ends_at,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabaseAdmin
      .from('aura_platform_settings')
      .upsert(payload, { onConflict: 'id' })
      .select()
      .single();

    if (error) {
      return NextResponse.json(
        { error: `Error guardando configuración: ${error.message}. ¿Ejecutaste la migración SQL?` },
        { status: 500 }
      );
    }

    invalidatePricingCache();
    const saved = normalizePricingConfig(data as Partial<PlatformPricingConfig>);
    return NextResponse.json({
      success: true,
      config: saved,
      effective: resolveEffectivePricing(saved),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'No se pudo guardar la configuración.' },
      { status: 500 }
    );
  }
}
