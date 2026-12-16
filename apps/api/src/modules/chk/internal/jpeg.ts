import { AppError } from '../../../platform/errors.js';

export const MAX_PHOTO_BYTES = 1_048_576;
const MAX_SIDE = 4096;
const START_OF_FRAME = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

const invalid = (detail: string) =>
  new AppError(
    'validation_failed',
    'That is not a usable photo. Retake it, or continue without one.',
    {
      fieldErrors: [{ field: 'photo', code: 'invalid_image', message: detail }],
    },
  );

/**
 * A structural check of a JPEG: start marker, a readable chain of segments up to the frame header,
 * sensible dimensions and an end marker. It reads segment lengths only. The server never decodes the
 * picture or analyses it in any way, so a malformed-image attack surface and any biometric
 * processing stay out of the system (FR-CHK-04, AC-FR-CHK-04-3).
 */
export function validateJpeg(bytes: Buffer): { width: number; height: number } {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw invalid('The file is not a JPEG.');
  }
  if (bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) {
    throw invalid('The JPEG is cut short.');
  }
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) throw invalid('The JPEG structure is damaged.');
    const marker = bytes[at + 1] as number;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    const length = bytes.readUInt16BE(at + 2);
    if (length < 2 || at + 2 + length > bytes.length)
      throw invalid('The JPEG structure is damaged.');
    if (START_OF_FRAME.has(marker)) {
      if (length < 8) throw invalid('The JPEG structure is damaged.');
      const height = bytes.readUInt16BE(at + 5);
      const width = bytes.readUInt16BE(at + 7);
      if (!width || !height || width > MAX_SIDE || height > MAX_SIDE) {
        throw invalid('The picture is too large. Retake it at a smaller size.');
      }
      return { width, height };
    }
    if (marker === 0xda) break; // the picture data starts without a frame header
    at += 2 + length;
  }
  throw invalid('The JPEG structure is damaged.');
}
