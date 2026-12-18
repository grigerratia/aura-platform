// src/lib/qrCode.ts
// Generador oficial de matriz QR escaneable (ISO/IEC 18004, nivel M)
import QRCode from 'qrcode';

export function generateQRMatrix(texto: string): boolean[][] {
  const contenido = String(texto || '').trim() || 'AURA';
  const qr = QRCode.create(contenido, { errorCorrectionLevel: 'M' });
  const tamano = qr.modules.size;
  const matriz: boolean[][] = [];

  for (let fila = 0; fila < tamano; fila++) {
    const linea: boolean[] = [];
    for (let col = 0; col < tamano; col++) {
      linea.push(Boolean(qr.modules.get(fila, col)));
    }
    matriz.push(linea);
  }

  return matriz;
}
