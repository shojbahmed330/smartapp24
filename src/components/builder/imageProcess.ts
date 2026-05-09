// Loads an image File, decodes it, and (for logos) center-crops to a square
// then resizes to 512×512 PNG. For splashes we just downscale to ≤2048 longest
// side. Guarantees Play Store / Android can use the asset without warnings.

export type ProcessedImage = { blob: Blob; width: number; height: number; warned: string[] };

export async function processImageForUpload(
  file: File,
  kind: "logo" | "splash",
): Promise<ProcessedImage> {
  const warnings: string[] = [];
  const bitmap = await fileToBitmap(file);

  if (kind === "logo") {
    if (bitmap.width !== bitmap.height) warnings.push("Logo wasn't square — auto-cropped from center.");
    if (bitmap.width < 192 || bitmap.height < 192) warnings.push("Logo was smaller than 192px — upscaled, may look soft.");

    // Center-crop to square
    const side = Math.min(bitmap.width, bitmap.height);
    const sx = (bitmap.width - side) / 2;
    const sy = (bitmap.height - side) / 2;

    // Target 512×512 (Play Store icon standard)
    const target = 512;
    const canvas = document.createElement("canvas");
    canvas.width = target; canvas.height = target;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, target, target);
    const blob = await canvasToBlob(canvas, "image/png");
    return { blob, width: target, height: target, warned: warnings };
  }

  // Splash: keep aspect, cap longest side at 2048
  const MAX = 2048;
  const scale = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, w, h);
  const blob = await canvasToBlob(canvas, "image/png");
  return { blob, width: w, height: h, warned: warnings };
}

async function fileToBitmap(file: File): Promise<ImageBitmap> {
  // Some browsers (Safari) don't support createImageBitmap on all formats;
  // fall back to <img> decode.
  try {
    return await createImageBitmap(file);
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = url;
      });
      // @ts-expect-error — HTMLImageElement is drawable, treat as bitmap-ish
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode failed"))), type, 0.92),
  );
}
