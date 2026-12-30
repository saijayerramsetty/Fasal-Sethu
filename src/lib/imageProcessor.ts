export interface ProcessedImageResult {
  dataUrl: string;
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  convertedFromHeic: boolean;
}

const MAX_DIMENSION = 1600;
const TARGET_MAX_BYTES = 1.6 * 1024 * 1024; // ~1.6 MB target (within 1–2 MB goal)
const HARD_MAX_BYTES = 2.0 * 1024 * 1024; // 2 MB hard cap

export function isHeicFile(file: File): boolean {
  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  return (
    type === 'image/heic' ||
    type === 'image/heif' ||
    name.endsWith('.heic') ||
    name.endsWith('.heif')
  );
}

export function isSupportedImageFile(file: File): boolean {
  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (isHeicFile(file)) return true;
  if (type === 'image/jpeg' || type === 'image/jpg' || type === 'image/png' || type === 'image/webp') {
    return true;
  }
  return /\.(jpe?g|png|webp)$/i.test(name);
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const base64 = dataUrl.slice(commaIdx + 1);
  return Math.floor((base64.length * 3) / 4);
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read image data.'));
    };
    img.src = objectUrl;
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not encode image.'));
    reader.readAsDataURL(blob);
  });
}

function sanitizeJpgName(name: string): string {
  const cleaned = name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'evidence';
  return `${cleaned}.jpg`;
}

/**
 * Converts HEIC/HEIF photos to JPEG in the browser and compresses all supported photos
 * to ~1–2 MB using an HTML5 canvas so large phone photos upload reliably on weak networks.
 */
export async function processEvidenceImage(
  file: File,
  onStatus?: (stage: 'converting_heic' | 'compressing') => void
): Promise<ProcessedImageResult> {
  if (!isSupportedImageFile(file)) {
    throw new Error('UNSUPPORTED_FORMAT');
  }

  let workingBlob: Blob = file;
  let convertedFromHeic = false;
  let outputName = file.name || 'evidence.jpg';

  if (isHeicFile(file)) {
    onStatus?.('converting_heic');
    const heicMod = await import('heic2any');
    const heic2any = (heicMod.default || heicMod) as (opts: {
      blob: Blob;
      toType?: string;
      quality?: number;
    }) => Promise<Blob | Blob[]>;
    const converted = await heic2any({
      blob: file,
      toType: 'image/jpeg',
      quality: 0.86,
    });
    workingBlob = Array.isArray(converted) ? converted[0] : converted;
    convertedFromHeic = true;
    outputName = sanitizeJpgName(outputName);
  }

  onStatus?.('compressing');

  // If already a small JPEG/PNG/WebP under target size and not HEIC, verify dimensions cleanly
  const img = await loadImageFromBlob(workingBlob);
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;

  if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
    const ratio = Math.min(MAX_DIMENSION / width, MAX_DIMENSION / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const prefersPng =
    !convertedFromHeic &&
    (file.type === 'image/png' || /\.png$/i.test(file.name)) &&
    workingBlob.size <= 1.1 * 1024 * 1024 &&
    img.naturalWidth <= MAX_DIMENSION &&
    img.naturalHeight <= MAX_DIMENSION;

  if (prefersPng) {
    const dataUrl = await blobToDataUrl(workingBlob);
    const sizeBytes = estimateDataUrlBytes(dataUrl);
    if (sizeBytes <= HARD_MAX_BYTES) {
      return {
        dataUrl,
        fileName: outputName,
        mimeType: 'image/png',
        sizeBytes,
        convertedFromHeic,
      };
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas compression unavailable.');
  }

  // Paint white backdrop for transparent PNGs converted to JPEG
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.85;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  let sizeBytes = estimateDataUrlBytes(dataUrl);

  while (sizeBytes > TARGET_MAX_BYTES && quality > 0.42) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
    sizeBytes = estimateDataUrlBytes(dataUrl);
  }

  // If still above hard cap, scale down once more
  if (sizeBytes > HARD_MAX_BYTES) {
    const shrinkCanvas = document.createElement('canvas');
    shrinkCanvas.width = Math.max(1, Math.round(width * 0.7));
    shrinkCanvas.height = Math.max(1, Math.round(height * 0.7));
    const sCtx = shrinkCanvas.getContext('2d');
    if (sCtx) {
      sCtx.fillStyle = '#FFFFFF';
      sCtx.fillRect(0, 0, shrinkCanvas.width, shrinkCanvas.height);
      sCtx.drawImage(canvas, 0, 0, shrinkCanvas.width, shrinkCanvas.height);
      dataUrl = shrinkCanvas.toDataURL('image/jpeg', 0.68);
      sizeBytes = estimateDataUrlBytes(dataUrl);
    }
  }

  return {
    dataUrl,
    fileName: sanitizeJpgName(outputName),
    mimeType: 'image/jpeg',
    sizeBytes,
    convertedFromHeic,
  };
}
