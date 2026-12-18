'use client';

import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, X, Flashlight, Loader2, AlertCircle } from 'lucide-react';
import './QrScannerModal.css';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onScan: (pin: string) => void;
}

export default function QrScannerModal({ isOpen, onClose, onScan }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scannedRef = useRef<boolean>(false);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    let active = true;
    scannedRef.current = false;
    setLoading(true);
    setErrorMsg(null);
    setTorchAvailable(false);
    setTorchOn(false);

    const stopCamera = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };

    const startCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setErrorMsg('Cámara no disponible. Verifica HTTPS o ingresa el PIN manual.');
        setLoading(false);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 720 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          const caps = videoTrack.getCapabilities() as Record<string, unknown>;
          if (caps && 'torch' in caps) setTorchAvailable(true);
        }

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          video.setAttribute('playsinline', 'true');
          await video.play();
        }

        setLoading(false);

        let lastScanAt = 0;
        const tick = (now: number) => {
          if (!active || scannedRef.current) return;

          const v = videoRef.current;
          const c = canvasRef.current;

          if (v && c && v.readyState === v.HAVE_ENOUGH_DATA && now - lastScanAt >= 120) {
            lastScanAt = now;
            const w = v.videoWidth;
            const h = v.videoHeight;

            if (w > 0 && h > 0) {
              c.width = w;
              c.height = h;
              const ctx = c.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, w, h);
                const imageData = ctx.getImageData(0, 0, w, h);
                const code = jsQR(imageData.data, w, h, { inversionAttempts: 'attemptBoth' });

                if (code?.data) {
                  const raw = code.data.trim();
                  const exactMatch = raw.match(/(?:^|#|pin=)(\d{4})(?:\b|$)/i);
                  const digits = raw.replace(/\D/g, '');
                  const pin = exactMatch
                    ? exactMatch[1]
                    : digits.length === 4
                    ? digits
                    : raw;
                  if (pin) {
                    scannedRef.current = true;
                    stopCamera();
                    onScan(pin);
                    return;
                  }
                }
              }
            }
          }

          rafRef.current = requestAnimationFrame(tick);
        };

        rafRef.current = requestAnimationFrame(tick);
      } catch (err: any) {
        if (!active) return;
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMsg('Permiso de cámara denegado. Habilítalo en el navegador.');
        } else if (name === 'NotFoundError') {
          setErrorMsg('No se encontró cámara en este dispositivo.');
        } else {
          setErrorMsg('No se pudo abrir la cámara. Usa el ingreso manual.');
        }
        setLoading(false);
      }
    };

    startCamera();

    return () => {
      active = false;
      stopCamera();
    };
  }, [isOpen, onScan]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {}
  };

  if (!isOpen) return null;

  return (
    <div className="aura-qr-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="aura-qr-modal" onClick={(e) => e.stopPropagation()}>
        <div className="aura-qr-head">
          <span className="aura-qr-head__title">
            <Camera size={16} />
            <span>Escanear QR</span>
          </span>
          <div className="aura-qr-head__actions">
            {torchAvailable && (
              <button
                type="button"
                aria-label="Linterna"
                onClick={toggleTorch}
                className={`aura-qr-icon-btn ${torchOn ? 'aura-qr-icon-btn--active' : ''}`}
              >
                <Flashlight size={15} />
              </button>
            )}
            <button
              type="button"
              aria-label="Cerrar escáner"
              onClick={onClose}
              className="aura-qr-icon-btn"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="aura-qr-viewport">
          <video ref={videoRef} className="aura-qr-video" muted playsInline />
          <canvas ref={canvasRef} className="aura-qr-canvas" />

          {!loading && !errorMsg && (
            <div className="aura-qr-overlay">
              <div className="aura-qr-frame">
                <div className="aura-qr-line" />
              </div>
            </div>
          )}

          {loading && (
            <div className="aura-qr-state">
              <Loader2 size={26} className="aura-qr-spin" />
              <span>Activando cámara...</span>
            </div>
          )}

          {errorMsg && (
            <div className="aura-qr-state aura-qr-state--error">
              <AlertCircle size={28} />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        <div className="aura-qr-foot">
          Apunta al código QR del pase del cliente
        </div>
      </div>
    </div>
  );
}
