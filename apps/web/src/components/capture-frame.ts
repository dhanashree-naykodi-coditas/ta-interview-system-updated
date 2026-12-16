const MAX_SIDE = 640;
const MAX_BYTES = 900 * 1024;

const toBlob = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

/**
 * Draws the current video frame to a canvas no larger than 640 px on its long side and encodes it as
 * a JPEG, lowering the quality step by step until it is at most 900 KB. Re-encoding through a canvas
 * also drops any metadata. The picture is only drawn and encoded: nothing here reads its pixels or
 * analyses it (docs/modules/CHK/design.md section 6).
 */
export async function captureFrame(video: HTMLVideoElement): Promise<Blob> {
  const width = video.videoWidth || MAX_SIDE;
  const height = video.videoHeight || MAX_SIDE;
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas_unavailable');
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.8, 0.7, 0.6, 0.5, 0.4]) {
    const blob = await toBlob(canvas, quality);
    if (blob && blob.size <= MAX_BYTES) return blob;
  }
  throw new Error('photo_too_large');
}
