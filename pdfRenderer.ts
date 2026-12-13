import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfRenderResult {
  dataUrl: string;
  numPages: number;
}

const thumbnailCache = new Map<string, PdfRenderResult>();

export function clearPdfThumbnailCache(): void {
  thumbnailCache.clear();
}

export function getCachedPdfThumbnail(key: string): PdfRenderResult | undefined {
  return thumbnailCache.get(key);
}

/**
 * Renders page 1 of a PDF Blob/ArrayBuffer to a crisp JPEG data URL for card thumbnails.
 */
export async function renderPdfFirstPageThumbnail(
  source: Blob | ArrayBuffer,
  cacheKey?: string,
  targetWidth = 420
): Promise<PdfRenderResult> {
  if (cacheKey) {
    const existing = thumbnailCache.get(cacheKey);
    if (existing) return existing;
  }

  const buffer = source instanceof Blob ? await source.arrayBuffer() : source;
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) });
  const pdf = await loadingTask.promise;

  try {
    const page = await pdf.getPage(1);
    const unscaledViewport = page.getViewport({ scale: 1 });
    const scale = Math.min(2, targetWidth / unscaledViewport.width);
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    }).promise;

    const result: PdfRenderResult = {
      dataUrl: canvas.toDataURL('image/jpeg', 0.86),
      numPages: pdf.numPages,
    };

    if (cacheKey) {
      if (thumbnailCache.size > 150) {
        const firstKey = thumbnailCache.keys().next().value;
        if (firstKey) thumbnailCache.delete(firstKey);
      }
      thumbnailCache.set(cacheKey, result);
    }

    return result;
  } finally {
    await loadingTask.destroy();
  }
}

export async function loadPdfDocument(source: Blob) {
  const buffer = await source.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  return loadingTask.promise;
}
