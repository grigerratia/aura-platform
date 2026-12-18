# Aura Platform — Modelo de Negocio Operativo y Arquitectura Vigente

**Visión:** Conectar compradores locales con inventario real verificado en vitrinas físicas (iniciando en Cumaná), eliminando caminatas sin certeza y convirtiendo el tráfico digital en ventas reales en caja o apartados protegidos con dispersión automática vía **SPIDI**.

---

## 1. Propuesta de Valor

- **Para el Comprador:** Certeza de stock físico real antes de salir, precio claro en USD y equivalente BCV oficial, retiro gratuito por 3 horas o apartado protegido de 7 días, compras grupales (Círculos), y solicitudes en vivo a múltiples tiendas (Encargo / El Megáfono).
- **Para el Comercio:** Flujo de caja directo (100% del precio de vitrina sin comisiones ocultas sobre el producto), rotación rápida de inventario frío en **Rebajas**, validación en 1 toque desde **Mostrador POS** (Semáforo de stock + escáner QR/PIN) y visibilidad por cercanía/verificación en vez de guerra de precios.

---

## 2. Modalidades de Compra y Flujo Financiero

| Modalidad | Plazo | Costo / Pago | Liquidación |
| :--- | :--- | :--- | :--- |
| **Retiro en Tienda (3h)** | 3 horas | **\$0 tarifa Aura**. El cliente aparta y paga el 100% directamente en caja al retirar. | Cierre en Mostrador POS (QR o PIN de 4 dígitos). |
| **Apartado Protegido (7 días) — SPIDI Split** | 7 días | Opción **30% de abono** (saldo 70% en caja) o **100% prepagado**, más tarifa de servicio Aura (**4% por defecto**, piso **\$0.50** / tope **\$25**, configurable desde Master HQ). | Pago verificado vía **SPIDI** (Pago Móvil / transferencia / USDT) con dispersión automática (`split_recipient_agreement_id` `rcv_...`) al comercio y a Aura. |
| **Círculos (Compras Grupales)** | Ventana grupal | Descuento mayorista al completar la meta de unidades. Tarifa Aura transparente (**3% por defecto**, piso **\$0.50**, configurable). | Se desbloquea el pase al completar el grupo y confirmar el pago vía SPIDI o Billetera Aura. |
| **Encargo (El Megáfono)** | 30 min | El cliente solicita un producto específico; los comercios de la categoría envían cotizaciones reales. | El comprador elige la oferta ganadora y recibe ticket verificable en Mostrador POS. |

> **Regla de Oro Financiera:** El comercio recibe el **100% íntegro** de su precio publicado. La tarifa de servicio Aura y los márgenes de pasarela se calculan de forma transparente y centralizada en `src/lib/pricingConfig.ts` (administrables desde Master HQ -> Precios y Campañas).

---

## 3. Semáforo de Stock y Mostrador POS

Cuando un comprador verifica disponibilidad en estante físico, el cajero responde desde `/mostrador/[store_id]` mediante acciones autenticadas en servidor (`/api/mostrador/action`):

1. **Verde (`Sí Hay`):** Confirma stock físico y habilita la elección de retiro 3h o apartado 7d sin apagar la publicación.
2. **Amarillo (`Último Par`):** Confirma stock para ese comprador y desactiva automáticamente el producto (`stock = 0`, `is_active = false`) para evitar sobreventa. Si la reserva se cancela sin venderse y el producto sigue en `0`/`inactivo`, se restaura a `1` unidad activa.
3. **Rojo (`Agotado`):** Cancela la solicitud, marca el producto agotado y registra telemetría en `lost_demand_logs` para inteligencia de mercado en Master HQ.

---

## 4. Sistema de Reputación, Puntos y Billetera Aura

- **Niveles (`src/lib/auraPoints.ts`):**
  - **Bronce (0–99 pts):** 1 reserva 3h activa · 2 Encargos/día.
  - **Plata (100–299 pts):** 2 reservas 3h activas · 4 Encargos/día.
  - **Oro (300–699 pts):** 3 reservas 3h activas · 6 Encargos/día.
  - **Platino (700+ pts):** 5 reservas 3h activas · 10 Encargos/día.
- **Reglas de Puntos (idempotentes en servidor):** `+25 pts` (Retiro 3h), `+40 pts` (Apartado SPIDI), `+30 pts` (Círculo), `-20 pts` (No-Show).
- **Billetera Aura (`wallet_credit_usd`):** Crédito interno para reembolsos auditados (p. ej. `ATTENDED_NO_SALE`, cancelaciones elegibles o ajustes de soporte Master) aplicable en futuros pagos SPIDI/Círculos mediante operaciones atómicas SQL (`debit_wallet_atomic` / `credit_wallet_atomic`).

---

## 5. Planes B2B de Vitrina y Monetización

1. **Suscripciones de Tienda:**
   - **Vitrina 20 (`VITRINA_20`):** hasta 30 productos activos en vitrina.
   - **Vitrina Pro / Ilimitada:** catálogo expandido, herramientas promocionales y mayor cuota de Encargo.
   - **Créditos de Impulso (`ad_credits_usd`):** requeridos para destacar productos patrocinados (`is_sponsored`).
2. **Tarifas de Servicio SPIDI / Círculos:** cobradas al comprador de forma transparente en apartados de 7 días y compras grupales.
3. **Verificación y Gobernanza (Master HQ):** Ninguna tienda nueva o suspendida se publica en portada hasta contar con `verification_status = 'VERIFIED'`. El alta de receptores SPIDI (`rcv_...`), aprobación de cambios críticos (Cashea, ubicación, WhatsApp), auditoría de operaciones y alertas de dispersión se gestionan desde `/master`.
