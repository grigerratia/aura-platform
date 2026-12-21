import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowLeft,
  FileText,
  Scale,
  Store,
  ShieldAlert,
  RefreshCw,
  Mail,
} from 'lucide-react';
import AuraLogo from '@/components/ui/AuraLogo';

export const metadata: Metadata = {
  title: 'Términos y Condiciones · Aura',
  description:
    'Términos de uso, condiciones de apartados, política de reembolsos, acuerdo para comercios y normas de comunidad de Aura en Venezuela.',
};

const SUPPORT_EMAIL =
  process.env.NEXT_PUBLIC_AURA_SUPPORT_EMAIL || 'soporte@aura.grigerdev.com';

export default function TerminosPage() {
  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'var(--aura-bg, #f7f6f2)',
        color: 'var(--aura-ink, #2f3740)',
        padding: '2rem 1.25rem 4rem',
      }}
    >
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '1.75rem',
            gap: '1rem',
          }}
        >
          <Link
            href="/"
            className="aura-page-link-btn"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <ArrowLeft size={15} />
            <span>Volver a Aura</span>
          </Link>
          <AuraLogo variant="horizontal" height={28} />
        </div>

        <article
          style={{
            background: '#ffffff',
            border: '1px solid rgba(47, 55, 64, 0.1)',
            borderRadius: 18,
            padding: '2rem 1.75rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.35rem',
            lineHeight: 1.65,
            fontSize: '0.93rem',
          }}
        >
          <header
            style={{
              borderBottom: '1px solid rgba(47, 55, 64, 0.08)',
              paddingBottom: '1rem',
            }}
          >
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: '0.76rem',
                fontWeight: 700,
                color: '#1b69a1',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              <FileText size={14} />
              <span>Marco Legal y Condiciones de Uso</span>
            </div>
            <h1 style={{ fontSize: '1.65rem', fontWeight: 800, margin: '0.35rem 0 0.25rem' }}>
              Términos y Condiciones de Aura
            </h1>
            <p style={{ margin: 0, fontSize: '0.82rem', color: '#6c7682' }}>
              Última actualización: diciembre 2026 · República Bolivariana de Venezuela
            </p>
          </header>

          <section>
            <h2
              style={{
                fontSize: '1.05rem',
                fontWeight: 700,
                marginBottom: '0.4rem',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Scale size={15} style={{ color: '#1b69a1' }} />
              <span>1. Naturaleza de Aura (Intermediación tecnológica)</span>
            </h2>
            <p style={{ margin: 0, color: '#4c5662' }}>
              <strong>Aura</strong> es una plataforma tecnológica de vitrina digital y gestión de
              apartados que conecta compradores con <strong>comercios físicos locales verificados</strong>.
              Aura <strong>no</strong> es propietaria, fabricante ni vendedora directa de los bienes
              publicados. Cada comercio aliado establece sus precios, controla su inventario real,
              responde por la calidad y garantía del producto y emite la factura fiscal
              correspondiente al comprador en caja.
            </p>
          </section>

          <section>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '0.4rem' }}>
              2. Elegibilidad, cuentas y seguridad
            </h2>
            <p style={{ margin: 0, color: '#4c5662' }}>
              El uso de Aura para realizar apartados, pagos o afiliar comercios está dirigido a
              personas mayores de <strong>18 años</strong>. Al registrarte, te comprometes a aportar
              información veraz y mantener la confidencialidad de tus credenciales. Si sospechas
              acceso no autorizado, puedes restablecer tu clave en{' '}
              <Link href="/recuperar" style={{ color: '#1b69a1', fontWeight: 700 }}>
                /recuperar
              </Link>
              , lo cual cerrará automáticamente cualquier sesión abierta en otros dispositivos.
            </p>
          </section>

          <section>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '0.4rem' }}>
              3. Precios, tasa oficial BCV y modalidades de apartado
            </h2>
            <ul style={{ margin: '0.35rem 0 0 1.25rem', color: '#4c5662' }}>
              <li>
                <strong>Referencia cambiaria BCV:</strong> los montos pueden mostrarse en dólares
                estadounidenses (USD) como referencia comercial. Todo pago realizado o liquidado en
                bolívares (Bs.) se calcula conforme a la{' '}
                <strong>tasa oficial publicada por el Banco Central de Venezuela (BCV)</strong>.
              </li>
              <li>
                <strong>Apartado exprés (hasta 3 horas · pago en tienda):</strong> una vez que el
                comercio confirma disponibilidad real en mostrador, tu pase QR/PIN te reserva el
                artículo para pagar y retirar directamente en el local usando los métodos aceptados
                por la tienda.
              </li>
              <li>
                <strong>Apartado protegido (7 días) y Compras en Círculo:</strong> cuando el
                comercio cuenta con pasarela activa, el cobro online se procesa externamente a
                través de <strong>SPIDI</strong>. La tarifa de servicio tecnológico de Aura
                (<code>aura_fee</code>) cubre la verificación de inventario, gestión del pase y
                soporte operativo, y siempre se muestra desglosada antes de confirmar.
              </li>
            </ul>
          </section>

          <section
            style={{
              background: '#f7f6f2',
              border: '1px solid rgba(47, 55, 64, 0.1)',
              borderRadius: 12,
              padding: '1.1rem 1.2rem',
            }}
          >
            <h2
              style={{
                fontSize: '1.05rem',
                fontWeight: 700,
                margin: '0 0 0.45rem',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <RefreshCw size={15} style={{ color: '#1b7369' }} />
              <span>4. Política de cancelaciones, vencimientos y reembolsos</span>
            </h2>
            <ul style={{ margin: '0.35rem 0 0 1.25rem', color: '#4c5662' }}>
              <li>
                <strong>Sin cobro si no hay stock:</strong> si el comercio informa que el producto
                se agotó antes de tu pago, la solicitud se cancela sin cargo alguno.
              </li>
              <li>
                <strong>Visita en tienda sin compra:</strong> si acudes dentro del plazo vigente,
                validas tu pase en mostrador y decides no concretar la compra (por talla, modelo o
                inspección física), el abono correspondiente al producto puede acreditarse a tu{' '}
                <strong>Billetera Aura</strong> para usar en futuros apartados según las condiciones
                de la operación.
              </li>
              <li>
                <strong>Incumplimiento del comercio:</strong> si una tienda confirma disponibilidad y
                posteriormente no entrega un producto ya pagado en línea, puedes reportar el caso a{' '}
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  style={{ color: '#1b69a1', fontWeight: 700 }}
                >
                  {SUPPORT_EMAIL}
                </a>{' '}
                con tu número de pase/PIN para gestión prioritaria de reintegro o crédito.
              </li>
              <li>
                <strong>Vencimiento automático:</strong> si el comprador no asiste ni valida su pase
                antes de expirar el tiempo del apartado, la reserva caduca automáticamente y el
                comercio libera el inventario.
              </li>
            </ul>
          </section>

          <section>
            <h2
              style={{
                fontSize: '1.05rem',
                fontWeight: 700,
                marginBottom: '0.4rem',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Store size={15} style={{ color: '#1b7369' }} />
              <span>5. Acuerdo para Comercios Aliados</span>
            </h2>
            <p style={{ margin: '0 0 0.45rem', color: '#4c5662' }}>
              Al afiliar una tienda física en Aura, el comercio declara y acepta que:
            </p>
            <ul style={{ margin: '0 0 0 1.25rem', color: '#4c5662' }}>
              <li>
                Opera un establecimiento real y legalmente habilitado en Venezuela, y suministra
                información verídica (RIF/documento, ubicación, fotografía de fachada y contacto).
              </li>
              <li>
                Es el único responsable de la veracidad de precios, existencias, garantías,
                facturación fiscal (SENIAT) y derechos de uso de las imágenes que publica.
              </li>
              <li>
                Autoriza a Aura a mostrar su marca, catálogo y precios en la plataforma web y móvil
                con fines de promoción y reserva.
              </li>
              <li>
                Está estrictamente prohibido publicar productos falsificados, ilícitos, armas,
                sustancias prohibidas, medicamentos controlados sin autorización o publicidad
                engañosa.
              </li>
            </ul>
          </section>

          <section>
            <h2
              style={{
                fontSize: '1.05rem',
                fontWeight: 700,
                marginBottom: '0.4rem',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <ShieldAlert size={15} style={{ color: '#a83c45' }} />
              <span>6. Reportes de contenido y moderación</span>
            </h2>
            <p style={{ margin: 0, color: '#4c5662' }}>
              Los usuarios pueden reportar cualquier producto o vitrina que consideren fraudulento,
              inexacto u ofensivo mediante el botón <strong>Reportar</strong> visible en las fichas
              de producto y páginas de tienda, o escribiendo a{' '}
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                style={{ color: '#1b69a1', fontWeight: 700 }}
              >
                {SUPPORT_EMAIL}
              </a>
              . Aura revisará los reportes y se reserva el derecho de ocultar publicaciones o
              suspender cuentas y comercios que incumplan estas normas.
            </p>
          </section>

          <section>
            <h2
              style={{
                fontSize: '1.05rem',
                fontWeight: 700,
                marginBottom: '0.4rem',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Mail size={15} style={{ color: '#399ee6' }} />
              <span>7. Privacidad, modificaciones y contacto</span>
            </h2>
            <p style={{ margin: '0 0 0.65rem', color: '#4c5662' }}>
              El tratamiento de tus datos personales se rige por nuestra{' '}
              <Link href="/privacidad" style={{ color: '#1b69a1', fontWeight: 700 }}>
                Política de Privacidad
              </Link>
              . Aura podrá actualizar estos Términos cuando incorpore nuevas funciones o requisitos
              legales, publicando siempre la fecha de última modificación en esta página.
            </p>
            <p style={{ margin: 0, color: '#4c5662' }}>
              Contacto legal y soporte oficial:{' '}
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                style={{ color: '#1b69a1', fontWeight: 700 }}
              >
                {SUPPORT_EMAIL}
              </a>
              .
            </p>
          </section>
        </article>
      </div>
    </div>
  );
}
