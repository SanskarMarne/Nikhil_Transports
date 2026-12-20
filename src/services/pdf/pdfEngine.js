import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { registerNotoSansFonts, uint8ArrayToBase64 } from './pdfFontLoader.js';

export const A4_PORTRAIT = {
  widthMm: 210,
  heightMm: 297,
  marginMm: 10,
  contentWidthMm: 190
};

/**
 * Parse a 6-digit hex colour string into an [r, g, b] tuple, defaulting to white (#FFFFFF).
 * @param {string} hex
 * @returns {[number, number, number]}
 */
export function parseHexRgb(hex) {
  const clean = String(hex || '').trim();
  if (!/^#[0-9A-Fa-f]{6}$/.test(clean)) {
    return [255, 255, 255];
  }
  const intVal = Number.parseInt(clean.slice(1), 16);
  return [(intVal >> 16) & 255, (intVal >> 8) & 255, intVal & 255];
}

/**
 * Fill the full current A4 page with the configured background colour.
 * @param {jsPDF} doc
 * @param {string} hexColor
 */
export function fillPageBackground(doc, hexColor) {
  const [r, g, b] = parseHexRgb(hexColor);
  doc.setFillColor(r, g, b);
  doc.rect(0, 0, A4_PORTRAIT.widthMm, A4_PORTRAIT.heightMm, 'F');
}

function readPngDimensions(bytes) {
  if (
    bytes.length < 24 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false)
  };
}

function readJpegDimensions(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }
  let offset = 2;
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segLen < 2) break;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
      const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
      return { width, height };
    }
    offset += 2 + segLen;
  }
  return null;
}

async function convertWebpBytesToPng(bytes) {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return null;
  }
  try {
    const blob = new Blob([bytes], { type: 'image/webp' });
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const dataUrl = canvas.toDataURL('image/png');
    return {
      dataUrl,
      format: 'PNG',
      width: canvas.width,
      height: canvas.height
    };
  } catch {
    return null;
  }
}

/**
 * Prepare a stored asset blob for jsPDF embedding with intrinsic aspect ratio.
 * Returns null gracefully if image bytes are missing or have corrupted headers.
 * @param {Uint8Array | ArrayBuffer | null} rawBytes
 * @param {string} mimeType
 * @returns {Promise<{ dataUrl: string, format: 'PNG' | 'JPEG', width: number, height: number } | null>}
 */
export async function preparePdfImage(rawBytes, mimeType = 'image/png') {
  if (!rawBytes) return null;
  const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  if (bytes.byteLength < 8) return null;

  const normalizedMime = String(mimeType || '').toLowerCase();
  if (normalizedMime === 'image/webp') {
    return convertWebpBytesToPng(bytes);
  }

  const isJpeg = normalizedMime === 'image/jpeg' || normalizedMime === 'image/jpg';
  const format = isJpeg ? 'JPEG' : 'PNG';
  const dims = isJpeg ? readJpegDimensions(bytes) : readPngDimensions(bytes);
  if (!dims || dims.width <= 0 || dims.height <= 0) {
    return null;
  }

  const dataUrl = `data:${isJpeg ? 'image/jpeg' : 'image/png'};base64,${uint8ArrayToBase64(bytes)}`;

  return {
    dataUrl,
    format,
    width: dims.width,
    height: dims.height
  };
}

/**
 * Compute centered fitted dimensions inside a bounding box preserving aspect ratio.
 */
export function fitAspectBox(naturalWidth, naturalHeight, maxWidth, maxHeight) {
  const safeW = naturalWidth > 0 ? naturalWidth : maxWidth;
  const safeH = naturalHeight > 0 ? naturalHeight : maxHeight;
  const scale = Math.min(maxWidth / safeW, maxHeight / safeH);
  const w = safeW * scale;
  const h = safeH * scale;
  return {
    w,
    h,
    offsetX: (maxWidth - w) / 2,
    offsetY: (maxHeight - h) / 2
  };
}

/**
 * Create an A4 portrait jsPDF document configured with Noto Sans Unicode font and background fill.
 */
export function createA4PdfDocument({ fonts, backgroundColor = '#FFFFFF', compress = true }) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress
  });

  registerNotoSansFonts(doc, fonts);
  fillPageBackground(doc, backgroundColor);
  doc.setTextColor(17, 17, 17);
  doc.setDrawColor(17, 17, 17);
  doc.setLineWidth(0.3);

  return doc;
}

export { autoTable };
