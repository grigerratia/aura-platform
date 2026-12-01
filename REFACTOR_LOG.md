# Bitácora de Refactorización — Aura Platform

## Sprint 1 — Seguridad, RLS, Master y Mostrador
- [x] Eliminar `/test-db` y sanear datos sensibles en portada (`/`)
- [x] Crear `src/lib/supabaseAdmin.ts` con `SUPABASE_SERVICE_ROLE_KEY`
- [x] Blindar `/api/megaphone/bot-webhook` y `/api/spidi/*` con cliente servidor
- [x] Autenticación real en servidor para `/mostrador/[store_id]` (sin exponer PIN)
- [x] Autenticación real en servidor para `/master` (sin claves `NEXT_PUBLIC_`)
- [x] Migración SQL Fase 1: blindar `handle_new_aura_user`, `spidi_transactions`, Realtime y rating por trigger (Fase 2 de RLS pendiente de endpoints Mostrador/Master)

## Sprints Pendientes
- [ ] Sprint 2: Estabilidad multi-tienda, QR real escaneable, saldo `full_95` y `/negocios/registro`
- [ ] Sprint 3: Eliminar polling agresivo (bajar Egress/Logs), Realtime en `spidi_transactions` y fuga en `PasesMode`
- [ ] Sprint 4: Tabla `product_waitlist` + notificación real al reponer stock, Megáfono y limpieza de legado
- [ ] Sprint 5: Dividir `ProductBottomSheet.tsx` en subcomponentes
