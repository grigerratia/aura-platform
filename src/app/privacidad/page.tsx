import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, ShieldCheck, Trash2, Mail } from 'lucide-react';
import { buildWhatsAppUrl } from '@/lib/currency';
import AuraLogo from '@/components/ui/AuraLogo';

export const metadata: Metadata = {
  title: 'Política de Privacidad · Aura',
  description:
    'Cómo recopilamos, protegemos y gestionamos tus datos personales en Aura Platform, incluyendo cómo solicitar la eliminación de tu cuenta.',
};

export default function PrivacidadPage() {
  const supportEmail =
    process.env.NEXT_PUBLIC_AURA_SUPPORT_EMAIL || 'soporte@aura.grigerdev.com';
  const supportPhone = process.env.NEXT_PUBLIC_AURA_SUPPORT_WHATSAPP || '';
  const supportWaUrl = buildWhatsAppUrl(
    supportPhone,
    'Hola equipo Aura, necesito ayuda con mis datos personales o eliminación de cuenta.'
  );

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
          <header style={{ borderBottom: '1px solid rgba(47, 55, 64, 0.08)', paddingBottom: '1rem' }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: '0.76rem',
                fontWeight: 700,
                color: '#1b7369',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              <ShieldCheck size={14} />
              <span>Privacidad y Protección de Datos</span>
            </div>
            <h1 style={{ fontSize: '1.65rem', fontWeight: 800, margin: '0.35rem 0 0.25rem' }}>
              Política de Privacidad de Aura
            </h1>
            <p style={{ margin: 0, fontSize: '0.82rem', color: '#6c7682' }}>
              Última actualización: diciembre 2026
            </p>
          </header>

          <section>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '0.4rem' }}>
              1. Qué datos recopilamos
            </h2>
            <p style={{ margin: 0, color: '#4c5662' }}>
              Para conectar compradores con tiendas locales verificadas, Aura recopila únicamente la
              información que proporcionas al registrarte y usar la plataforma:
            </p>
            <ul style={{ margin: '0.5rem 0 0 1.25rem', color: '#4c5662' }}>
              <li>
                <strong>Datos de cuenta:</strong> correo electrónico, nombre completo, documento de
                identidad (para validación en mostrador) y número de teléfono/WhatsApp.
              </li>
              <li>
                <strong>Preferencias opcionales:</strong> zona de referencia y tiendas que sigues.
              </li>
              <li>
                <strong>Ubicación aproximada (solo con tu permiso):</strong> usada únicamente en tu
                dispositivo para calcular la distancia real hacia las vitrinas cercanas.
              </li>
              <li>
                <strong>Cámara (solo cuando la activas):</strong> utilizada exclusivamente para
                escanear códigos QR de reservas en el Mostrador POS de comercios.
              </li>
              <li>
                <strong>Actividad comercial:</strong> historial de reservas, Puntos Aura, saldo de
                Billetera Aura y referencias de pago verificadas a través de SPIDI (Aura no almacena
                claves bancarias ni datos de tarjetas).
              </li>
            </ul>
          </section>

          <section>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '0.4rem' }}>
              2. Cómo usamos tu información
            </h2>
            <p style={{ margin: 0, color: '#4c5662' }}>
              Usamos tus datos exclusivamente para operar el servicio: emitir pases QR/PIN de retiro
              en tienda, coordinar apartados protegidos de 7 días mediante SPIDI, gestionar compras
              grupales (Círculos) y solicitudes de Encargo, prevenir fraudes y mostrar el saldo de
              tu Billetera y Puntos Aura. No vendemos ni alquilamos tus datos personales a terceros.
            </p>
          </section>

          <section>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: '0.4rem' }}>
              3. Terceros esenciales y seguridad
            </h2>
            <p style={{ margin: 0, color: '#4c5662' }}>
              Tus datos se almacenan bajo cifrado en tránsito (HTTPS/TLS) y políticas de acceso por
              fila (RLS) sobre infraestructura de <strong>Supabase</strong> y <strong>Vercel</strong>.
              Los correos transaccionales de verificación de cuenta y recuperación de contraseña se
              envían mediante <strong>Resend</strong>. Cuando eliges un apartado protegido de 7 días
              o un Círculo pago, el cobro se procesa en la pasarela externa de <strong>SPIDI</strong>.
              Los comercios solo ven el nombre, teléfono y PIN de las reservas que tú generas con ellos.
            </p>
          </section>

          <section
            id="eliminar-cuenta"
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
                gap: 7,
              }}
            >
              <Trash2 size={16} style={{ color: '#a83c45' }} />
              <span>4. Cómo eliminar tu cuenta y tus datos</span>
            </h2>
            <p style={{ margin: '0 0 0.65rem', color: '#4c5662' }}>
              Puedes eliminar tu cuenta de Aura en cualquier momento directamente desde la app:
            </p>
            <ol style={{ margin: '0 0 0.75rem 1.25rem', color: '#4c5662' }}>
              <li>
                Inicia sesión y entra a <Link href="/perfil" style={{ color: '#1b69a1', fontWeight: 700 }}>Mi Perfil (/perfil)</Link>.
              </li>
              <li>
                Desplázate hasta la sección <strong>Privacidad y cuenta</strong> y pulsa{' '}
                <strong>Eliminar mi cuenta</strong>.
              </li>
              <li>
                Al confirmar, eliminamos tu perfil, preferencias, listas de espera y credenciales de
                acceso de forma permanente. Los registros de pagos SPIDI ya liquidados se anonimizan
                (sin nombre ni teléfono) únicamente por obligaciones contables y de conciliación.
              </li>
            </ol>
            <p style={{ margin: 0, fontSize: '0.85rem', color: '#4c5662' }}>
              Si no puedes iniciar sesión y necesitas solicitar la eliminación manual de tus datos,
              escríbenos a{' '}
              <a
                href={`mailto:${supportEmail}?subject=Solicitud%20de%20eliminaci%C3%B3n%20de%20cuenta%20Aura`}
                style={{ color: '#1b69a1', fontWeight: 700 }}
              >
                {supportEmail}
              </a>
              {supportWaUrl ? (
                <>
                  {' '}
                  o por{' '}
                  <a
                    href={supportWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: '#1b7369', fontWeight: 700 }}
                  >
                    Soporte Aura en WhatsApp
                  </a>
                </>
              ) : null}{' '}
              indicando el correo con el que te registraste.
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
              <span>5. Contacto y Términos</span>
            </h2>
            <p style={{ margin: '0 0 0.5rem', color: '#4c5662' }}>
              Para consultas sobre privacidad, rectificación de datos o soporte comercial, contáctanos
              en{' '}
              <a
                href={`mailto:${supportEmail}`}
                style={{ color: '#1b69a1', fontWeight: 700 }}
              >
                {supportEmail}
              </a>{' '}
              (Aura · Cumaná, Venezuela).
            </p>
            <p style={{ margin: 0, fontSize: '0.85rem', color: '#6c7682' }}>
              También puedes consultar nuestros{' '}
              <Link href="/terminos" style={{ color: '#1b69a1', fontWeight: 700 }}>
                Términos y Condiciones
              </Link>
              .
            </p>
          </section>
        </article>
      </div>
    </div>
  );
}
