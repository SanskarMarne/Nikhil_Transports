import notoRegularUrl from '@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf?url';
import notoBoldUrl from '@expo-google-fonts/noto-sans/700Bold/NotoSans_700Bold.ttf?url';

let cachedFontsPromise = null;

/**
 * Convert raw bytes to a base64 string without triggering call-stack limits on large buffers.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function uint8ArrayToBase64(bytes) {
  const chunkSize = 0x8000;
  const parts = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

/**
 * Convert a base64 string into a Uint8Array.
 * @param {string} base64
 * @returns {Uint8Array}
 */
export function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function resolveFontBase64(assetUrl, nodeFontRelativePath) {
  if (typeof assetUrl === 'string' && assetUrl.startsWith('data:')) {
    const commaIdx = assetUrl.indexOf(',');
    if (commaIdx !== -1) {
      return assetUrl.slice(commaIdx + 1);
    }
  }

  // Node/Vitest fallback using Node 20+ getBuiltinModule so Vite browser builds stay clean.
  const proc = globalThis.process;
  if (typeof window === 'undefined' && proc?.versions?.node && typeof proc.getBuiltinModule === 'function') {
    const fs = proc.getBuiltinModule('node:fs');
    const path = proc.getBuiltinModule('node:path');
    if (fs && path) {
      const fullPath = path.resolve(
        proc.cwd(),
        'node_modules/@expo-google-fonts/noto-sans',
        nodeFontRelativePath
      );
      const buffer = fs.readFileSync(fullPath);
      return uint8ArrayToBase64(new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength));
    }
  }

  if (typeof fetch !== 'function') {
    throw new Error('Offline PDF font loader could not access bundled font assets.');
  }

  const response = await fetch(assetUrl);
  if (!response.ok) {
    throw new Error(`Failed to load bundled PDF font (${response.status}).`);
  }
  const arrayBuffer = await response.arrayBuffer();
  return uint8ArrayToBase64(new Uint8Array(arrayBuffer));
}

/**
 * Load and memoize Noto Sans Regular & Bold TTF fonts (supports ₹ U+20B9 cleanly offline).
 * @param {{ regularBase64?: string, boldBase64?: string } | null} [customFonts]
 * @returns {Promise<{ regularBase64: string, boldBase64: string }>}
 */
export async function loadPdfFonts(customFonts = null) {
  if (customFonts?.regularBase64 && customFonts?.boldBase64) {
    return customFonts;
  }

  if (!cachedFontsPromise) {
    cachedFontsPromise = Promise.all([
      resolveFontBase64(notoRegularUrl, '400Regular/NotoSans_400Regular.ttf'),
      resolveFontBase64(notoBoldUrl, '700Bold/NotoSans_700Bold.ttf')
    ])
      .then(([regularBase64, boldBase64]) => ({
        regularBase64,
        boldBase64
      }))
      .catch((err) => {
        cachedFontsPromise = null;
        throw err;
      });
  }

  return cachedFontsPromise;
}

/**
 * Register Noto Sans normal and bold weights into a jsPDF instance.
 * @param {import('jspdf').jsPDF} doc
 * @param {{ regularBase64: string, boldBase64: string }} fonts
 */
export function registerNotoSansFonts(doc, fonts) {
  doc.addFileToVFS('NotoSans-Regular.ttf', fonts.regularBase64);
  doc.addFont('NotoSans-Regular.ttf', 'NotoSans', 'normal');
  doc.addFileToVFS('NotoSans-Bold.ttf', fonts.boldBase64);
  doc.addFont('NotoSans-Bold.ttf', 'NotoSans', 'bold');
  doc.setFont('NotoSans', 'normal');
}
