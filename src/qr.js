import fs from 'node:fs/promises';
import path from 'node:path';
import QRCode from 'qrcode';

export const DEFAULT_ECL = 'M';
export const DEFAULT_WIDTH = 400;
export const DEFAULT_MARGIN = 4;
export const DEFAULT_OUTPUT_FILE = 'epc-qr.png';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export async function renderTerminalQr(payload, { small = true, errorCorrectionLevel = DEFAULT_ECL } = {}) {
  return QRCode.toString(payload, {
    type: 'utf8',
    small,
    errorCorrectionLevel,
  });
}

export async function renderSvgQr(
  payload,
  { errorCorrectionLevel = DEFAULT_ECL, margin = DEFAULT_MARGIN, width, scale } = {}
) {
  return QRCode.toString(payload, {
    type: 'svg',
    errorCorrectionLevel,
    margin,
    ...(scale ? { scale } : width ? { width } : {}),
  });
}

export async function renderPngBuffer(
  payload,
  { errorCorrectionLevel = DEFAULT_ECL, width, scale, margin = DEFAULT_MARGIN } = {}
) {
  return QRCode.toBuffer(payload, {
    type: 'png',
    errorCorrectionLevel,
    margin,
    ...(scale ? { scale } : { width: width ?? DEFAULT_WIDTH }),
  });
}

export function getPngDimensions(pngBuffer) {
  if (!Buffer.isBuffer(pngBuffer) || pngBuffer.length < 24) {
    throw new Error('Invalid PNG buffer: too short.');
  }
  if (!pngBuffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Invalid PNG buffer: missing PNG signature.');
  }
  if (pngBuffer.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('Invalid PNG buffer: missing IHDR chunk.');
  }
  return {
    width: pngBuffer.readUInt32BE(16),
    height: pngBuffer.readUInt32BE(20),
  };
}

async function resolveTargetPath(outputPath, cwd) {
  const baseDir = cwd || process.cwd();
  const endsWithSeparator = outputPath.endsWith('/') || outputPath.endsWith(path.sep);
  let target = endsWithSeparator ? path.join(outputPath, DEFAULT_OUTPUT_FILE) : outputPath;
  let fullPath = path.isAbsolute(target) ? target : path.resolve(baseDir, target);

  if (!endsWithSeparator) {
    try {
      const stat = await fs.stat(fullPath);
      if (stat.isDirectory()) {
        target = path.join(target, DEFAULT_OUTPUT_FILE);
        fullPath = path.join(fullPath, DEFAULT_OUTPUT_FILE);
      }
    } catch {
      // Target does not exist yet; treat as file path.
    }
  }

  return { target, fullPath };
}

export async function writeQrToFile(
  payload,
  outputPath,
  { errorCorrectionLevel = DEFAULT_ECL, width, scale, margin = DEFAULT_MARGIN, cwd } = {}
) {
  const { target, fullPath } = await resolveTargetPath(outputPath, cwd);
  const ext = path.extname(target).toLowerCase();
  const dir = path.dirname(fullPath);
  if (dir && dir !== '.') {
    await fs.mkdir(dir, { recursive: true });
  }

  if (ext === '.svg') {
    const svg = await renderSvgQr(payload, { errorCorrectionLevel, margin, width, scale });
    await fs.writeFile(fullPath, svg, 'utf8');
    return { format: 'svg', path: target, fullPath };
  }

  if (ext === '.txt') {
    const ascii = await renderTerminalQr(payload, { small: true, errorCorrectionLevel });
    await fs.writeFile(fullPath, ascii, 'utf8');
    return { format: 'txt', path: target, fullPath };
  }

  if (ext === '.png' || ext === '') {
    const finalTarget = ext === '' ? `${target}.png` : target;
    const finalFullPath = ext === '' ? `${fullPath}.png` : fullPath;
    const pngBuffer = await renderPngBuffer(payload, {
      errorCorrectionLevel,
      width,
      scale,
      margin,
    });
    await fs.writeFile(finalFullPath, pngBuffer);
    const { width: imgWidth, height: imgHeight } = getPngDimensions(pngBuffer);
    return {
      format: 'png',
      path: finalTarget,
      fullPath: finalFullPath,
      width: imgWidth,
      height: imgHeight,
      bytes: pngBuffer.length,
    };
  }

  throw new Error(`Unsupported output format "${ext}". Use .png, .svg, or .txt.`);
}

export function getQrMetadata(payload, { errorCorrectionLevel = DEFAULT_ECL } = {}) {
  const qr = QRCode.create(payload, { errorCorrectionLevel });
  return {
    version: qr.version,
    size: qr.modules.size,
    errorCorrectionLevel,
  };
}
