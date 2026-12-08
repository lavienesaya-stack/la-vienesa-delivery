const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

/** Techo absoluto para evitar 413 Payload Too Large en Vercel Serverless (4.5 MB) y respetar 3.5 MB del backend. */
export const MAX_UPLOAD_IMAGE_BYTES = Math.floor(3.5 * 1024 * 1024);
/** Peso objetivo óptimo tras compresión en cliente (<= 1.2 MB). */
export const TARGET_IMAGE_BYTES = Math.floor(1.2 * 1024 * 1024);
/** Límite de entrada razonable para no congelar memoria del navegador. */
export const MAX_INPUT_IMAGE_BYTES = 20 * 1024 * 1024;
/** Lado mayor máximo en píxeles para fotos de menú. */
export const MAX_IMAGE_DIMENSION_PX = 1200;

export interface PreparedImageResult {
  file: File;
  originalBytes: number;
  finalBytes: number;
  compressed: boolean;
  width?: number;
  height?: number;
}

export function formatBytesCompact(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new Error(
          "No se pudo leer la imagen seleccionada. Verificá que el archivo no esté dañado."
        )
      );
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function replaceExtension(filename: string, ext: string): string {
  const base = filename.replace(/\.[^/.]+$/, "").trim() || "producto";
  return `${base}${ext}`;
}

async function encodeCanvasWithinBudget(
  img: HTMLImageElement,
  targetWidth: number,
  targetHeight: number,
  preferWebp: boolean
): Promise<{ blob: Blob; mimeType: string; ext: string } | null> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(targetWidth));
  canvas.height = Math.max(1, Math.round(targetHeight));

  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const formats = preferWebp
    ? [
        { mimeType: "image/webp", ext: ".webp" },
        { mimeType: "image/jpeg", ext: ".jpg" },
      ]
    : [{ mimeType: "image/jpeg", ext: ".jpg" }];

  const qualities = [0.84, 0.74, 0.64, 0.52];
  let smallest: { blob: Blob; mimeType: string; ext: string } | null = null;

  for (const fmt of formats) {
    // Al exportar a JPEG, pintar fondo blanco por si la fuente PNG tiene transparencia
    if (fmt.mimeType === "image/jpeg") {
      ctx.save();
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }

    for (const q of qualities) {
      const blob = await canvasToBlob(canvas, fmt.mimeType, q);
      if (!blob) continue;
      // Algunos navegadores ignoran image/webp y devuelven image/png
      if (blob.type && blob.type !== fmt.mimeType && fmt.mimeType === "image/webp") {
        break;
      }
      if (!smallest || blob.size < smallest.blob.size) {
        smallest = { blob, mimeType: blob.type || fmt.mimeType, ext: fmt.ext };
      }
      if (blob.size <= TARGET_IMAGE_BYTES) {
        return { blob, mimeType: blob.type || fmt.mimeType, ext: fmt.ext };
      }
    }
  }

  return smallest;
}

/**
 * Valida y comprime/redimensiona en navegador las fotos de productos antes de subirlas
 * a /api/v1/admin/productos/upload-imagen:
 * - Valida MIME (JPG, PNG, WebP, GIF) y peso máximo de entrada.
 * - Si es GIF, no se re-codifica (para no perder animación) y se exige <= 3.5 MB.
 * - Si supera 1200px o 1.2 MB, redimensiona vía <canvas> y comprime a WebP/JPEG <= 1.2 MB
 *   para evitar errores 413 en Vercel Serverless y aligerar la tienda móvil.
 */
export async function prepareProductImageForUpload(
  file: File
): Promise<PreparedImageResult> {
  const normalizedType = (file.type || "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.has(normalizedType)) {
    throw new Error("Tipo de archivo no permitido. Usá JPG, PNG, WebP o GIF.");
  }

  if (file.size <= 0) {
    throw new Error("El archivo de imagen está vacío.");
  }

  if (file.size > MAX_INPUT_IMAGE_BYTES) {
    throw new Error(
      `La imagen pesa ${formatBytesCompact(file.size)} y supera el máximo procesable de 20 MB.`
    );
  }

  // GIF: preservar animación sin pasar por canvas, validando techo de subida
  if (normalizedType === "image/gif") {
    if (file.size > MAX_UPLOAD_IMAGE_BYTES) {
      throw new Error(
        `El archivo GIF pesa ${formatBytesCompact(file.size)} y supera el máximo permitido de 3.5 MB.`
      );
    }
    return {
      file,
      originalBytes: file.size,
      finalBytes: file.size,
      compressed: false,
    };
  }

  const img = await loadImageElement(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;

  if (!srcWidth || !srcHeight) {
    throw new Error("La imagen seleccionada no tiene dimensiones válidas.");
  }

  const maxSide = Math.max(srcWidth, srcHeight);
  const needsResize = maxSide > MAX_IMAGE_DIMENSION_PX;
  const needsCompression = file.size > TARGET_IMAGE_BYTES;

  if (!needsResize && !needsCompression) {
    return {
      file,
      originalBytes: file.size,
      finalBytes: file.size,
      compressed: false,
      width: srcWidth,
      height: srcHeight,
    };
  }

  const scale = needsResize ? MAX_IMAGE_DIMENSION_PX / maxSide : 1;
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  let encoded = await encodeCanvasWithinBudget(img, targetWidth, targetHeight, true);

  // Segundo pase más compacto (900px) si aún supera el peso objetivo de 1.2 MB
  if (!encoded || encoded.blob.size > TARGET_IMAGE_BYTES) {
    const tighterScale = Math.min(1, 900 / maxSide);
    const secondPass = await encodeCanvasWithinBudget(
      img,
      Math.max(1, Math.round(srcWidth * tighterScale)),
      Math.max(1, Math.round(srcHeight * tighterScale)),
      true
    );
    if (secondPass && (!encoded || secondPass.blob.size < encoded.blob.size)) {
      encoded = secondPass;
    }
  }

  if (!encoded) {
    if (file.size <= MAX_UPLOAD_IMAGE_BYTES) {
      return {
        file,
        originalBytes: file.size,
        finalBytes: file.size,
        compressed: false,
        width: srcWidth,
        height: srcHeight,
      };
    }
    throw new Error(
      "No se pudo optimizar la imagen en el navegador y supera el límite de 3.5 MB."
    );
  }

  // Si la compresión no redujo peso y el archivo original ya era menor a 1.2 MB tras no requerir resize
  if (!needsResize && encoded.blob.size >= file.size && file.size <= MAX_UPLOAD_IMAGE_BYTES) {
    return {
      file,
      originalBytes: file.size,
      finalBytes: file.size,
      compressed: false,
      width: srcWidth,
      height: srcHeight,
    };
  }

  if (encoded.blob.size > MAX_UPLOAD_IMAGE_BYTES) {
    throw new Error(
      `Incluso comprimida, la imagen pesa ${formatBytesCompact(encoded.blob.size)} y supera el máximo permitido de 3.5 MB.`
    );
  }

  const optimizedFile = new File(
    [encoded.blob],
    replaceExtension(file.name, encoded.ext),
    {
      type: encoded.mimeType,
      lastModified: Date.now(),
    }
  );

  return {
    file: optimizedFile,
    originalBytes: file.size,
    finalBytes: optimizedFile.size,
    compressed: true,
    width: targetWidth,
    height: targetHeight,
  };
}
