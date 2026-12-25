/**
 * RGBA pixels as the GPU leaves them (premultiplied) made what ImageData holds, in place. An
 * opaque canvas shows its pixels without their alpha: so does its copy.
 */
export function straighten(data, opaque) {
  if (opaque) {
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
    return data;
  }
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 255 || a === 0) continue;
    const k = 255 / a;
    data[i] *= k; // clamped and rounded by the array
    data[i + 1] *= k;
    data[i + 2] *= k;
  }
  return data;
}

/** Pixels in a 2D canvas of their own; it stays in memory the CPU reads, for who encodes it. */
export function canvasOf(data, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d', { willReadFrequently: true }).putImageData(new ImageData(data, width, height), 0, 0);
  return canvas;
}

/**
 * Pixels as a data URL, or null. An opaque picture is a JPEG: Safari encodes and decodes it in a
 * fraction of a PNG's time.
 */
export async function encode(data, width, height, opaque) {
  const canvas = canvasOf(data, width, height);
  const blob = await new Promise((resolve) => (opaque ? canvas.toBlob(resolve, 'image/jpeg', 0.92) : canvas.toBlob(resolve)));
  canvas.width = canvas.height = 1;
  if (!blob) return null;
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}
