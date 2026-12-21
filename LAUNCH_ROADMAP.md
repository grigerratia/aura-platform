# Hoja de Ruta de Lanzamiento y Cumplimiento Legal — Aura

> Documento vivo del proyecto (`aura.grigerdev.com`). Aquí llevamos el seguimiento exacto de cada paso técnico, legal y de Google Play para no perder ningún detalle entre sesiones.

---

## Fase 1 — Bloque Legal y Cumplimiento Google Play (en código)

- [x] **Términos y Condiciones (`/terminos`)**: intermediación tecnológica (la tienda física vende y factura), reglas de apartados (3h y 7 días SPIDI), política de reembolsos/cancelaciones, acuerdo comercial para tiendas, nota de referencia tasa BCV y prohibición de artículos ilegales/falsificados.
- [x] **Política de Privacidad (`/privacidad`)**: correo real de soporte (`aura@grigerdev.com`), ancla pública `#eliminar-cuenta` para la ficha de Google Play Console y enlace cruzado a `/terminos`.
- [x] **Consentimiento obligatorio en registro**: casilla obligatoria de aceptación de Términos y Privacidad en `/registro` (compradores) y `/negocios/registro` (comercios + acuerdo comercial).
- [x] **Sistema de Reporte de Contenido (Google Play UGC Policy)**:
  - Botón discreto **"Reportar"** en fichas de producto (`/producto/[id]`) y vitrinas de tienda (`/[shop]`).
  - Endpoint `POST /api/reports` y gestión Master `GET/PATCH /api/master/reports`.
  - Pestaña **Reportes** en `/master` para revisar, resolver o descartar reportes (y pausar tiendas si aplica).
  - Migración SQL: `supabase/migrations/20261221_aura_content_reports.sql`.
- [x] **Footer legal minimalista**: enlaces directos a `/terminos`, `/privacidad` y referencia de tasa BCV visibles en la portada, tienda, producto y registros.

---

## Fase 2 — Configuración Externa Rápida (pendiente del dueño)

- [x] **Ejecutar migración SQL de reportes en Supabase**: pegar y correr `supabase/migrations/20261221_aura_content_reports.sql` en *Supabase → SQL Editor*.
- [ ] **Ejecutar migración SQL Fase 3 (RLS integral, stock atómico y billetera idempotente)**: pegar y correr `supabase/migrations/20261221_aura_phase3_rls_stock_and_wallet_hardening.sql` en *Supabase → SQL Editor*.
- [x] **Crear alias `aura@grigerdev.com` en Spacemail** (buzón ya activo en `grigerdev.com` — permite recibir y responder correos sin tocar DNS ni Resend).
  *(Importante: Google Play verifica que el correo de soporte responda; además, en Supabase SMTP puedes poner `Reply-To` o responder directamente desde Spacemail).*

---

## Fase 3 — Paso a Producción con SPIDI

- [ ] Reunión con equipo SPIDI y obtención de credenciales de producción (`SPIDI_API_URL`, `SPIDI_API_KEY`, `SPIDI_WEBHOOK_SECRET`, `SPIDI_SHORT_NAME`, `SPIDI_PASSWORD`, etc.).
- [ ] Actualizar variables `SPIDI_*` de producción en Vercel y hacer **Redeploy**.
- [ ] Registrar el webhook de producción en SPIDI:
  `https://aura.grigerdev.com/api/spidi/webhook`
- [ ] Ejecutar 1 compra real end-to-end (explorar → verificar stock → pago SPIDI → escaneo QR en mostrador → calificación de tienda).

---

## Fase 4 — Legal / Fiscal en Venezuela *(fuera del código)*

- [ ] Constituir figura jurídica (PyME / C.A.) + RIF comercial + cuenta bancaria empresarial para liquidación de comisiones (`aura_fee`).
- [ ] Validar con contador la facturación SENIAT de la tarifa tecnológica de Aura (las tiendas físicas facturan el producto final al cliente).
- [ ] Mantener tasa oficial **BCV** en cualquier monto expresado o cobrado en bolívares (cumplimiento SUNDDE).
- [ ] Registrar marca **Aura** (nombre + isotipo) ante el **SAPI** cuando el proyecto empiece a traccionar.

---

## Fase 5 — Publicación en Google Play Store (TWA)

- [ ] Esperar aprobación de verificación de identidad en Google Play Console (cuenta ya pagada).
- [ ] Reunir **12 a 15 testers reales con teléfono Android y correo Gmail** (Google Play exige mínimo 12 testers activos durante 14 días seguidos en prueba cerrada para cuentas personales nuevas).
- [ ] Empaquetar el `.aab` (Android App Bundle) con **Bubblewrap** apuntando a `https://aura.grigerdev.com` (manteniendo la PWA activa para iOS/Web).
- [ ] Configurar la huella **SHA-256** de Play App Signing en `public/.well-known/assetlinks.json` para que abra en pantalla completa sin barra de Chrome.
- [ ] Preparar material de tienda:
  - Capturas de pantalla móviles (mínimo 4).
  - Gráfico de funciones (`1024 × 500 px`).
  - Ícono `512 × 512 px` (ya tenemos `public/logo-h-512.png`).
  - Declaración **Data Safety** (correo, teléfono, ubicación aproximada/precisa para distancias, fotos de fachada de tiendas; cifrado HTTPS; borrado de cuenta disponible).
  - Clasificación de edad **18+** (transacciones comerciales) + enlace de política de privacidad (`https://aura.grigerdev.com/privacidad`) + enlace de eliminación de cuenta (`https://aura.grigerdev.com/privacidad#eliminar-cuenta`).
- [ ] Completar los 14 días de prueba cerrada y solicitar acceso a Producción.
