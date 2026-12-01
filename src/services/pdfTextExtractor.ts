/**
 * ============================================================================
 * EXTRACTOR DE TEXTO PDF (PDF.JS OFFLINE + OCR NATIVO WINDOWS PARA ESCANEADOS)
 * ============================================================================
 * Extrae el texto seleccionable / capa OCR de documentos PDF en memoria sin
 * depender de servicios externos ni modificar el archivo original en disco.
 * Si una página es una imagen escaneada sin capa de texto (< 25 caracteres),
 * la renderiza en canvas y usa el motor OCR integrado de Windows (es-ES).
 */

import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

let workerInicializado = false;
let ocrPuenteDisponible: boolean | null = null;

function asegurarWorkerPdfJs(): void {
  if (workerInicializado) return;
  if (pdfjsLib.GlobalWorkerOptions && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }
  workerInicializado = true;
}

async function ejecutarOcrEnPuenteLocal(pngDataUrl: string): Promise<string> {
  if (ocrPuenteDisponible === false) return '';
  if (typeof window === 'undefined' || !window.location.protocol.startsWith('http')) {
    return '';
  }
  try {
    const resp = await fetch('./__cec_fs/ocr-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: pngDataUrl }),
    });
    if (resp.status === 404) {
      ocrPuenteDisponible = false;
      return '';
    }
    if (!resp.ok) return '';
    const data = (await resp.json()) as { ok?: boolean; text?: string };
    ocrPuenteDisponible = true;
    return typeof data.text === 'string' ? data.text : '';
  } catch {
    return '';
  }
}

async function renderizarPaginaParaOcr(
  page: Awaited<ReturnType<pdfjsLib.PDFDocumentProxy['getPage']>>
): Promise<string> {
  if (typeof document === 'undefined') return '';
  const vpBase = page.getViewport({ scale: 1 });
  const maxLado = Math.max(vpBase.width, vpBase.height) || 800;
  const escala = Math.min(2.0, Math.max(1.25, 1900 / maxLado));
  const viewport = page.getViewport({ scale: escala });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: ctx,
    canvas,
    viewport,
  }).promise;

  const dataUrl = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}

/**
 * Extrae el texto de CADA página individual de un PDF (índice 0..numPages-1).
 * Si una página es una imagen escaneada (< 25 caracteres), aplica OCR nativo
 * de Windows sobre esa página para permitir clasificación y reordenamiento
 * página por página en el PDE.
 */
export async function extraerTextoPorPaginasDePdf(
  bytes: Uint8Array
): Promise<string[]> {
  if (!bytes || bytes.byteLength < 16) return [];
  asegurarWorkerPdfJs();

  const loadingTask = pdfjsLib.getDocument({
    data: bytes.slice(),
    useWorkerFetch: false,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  try {
    const textosPorPagina: string[] = [];

    for (let numPagina = 1; numPagina <= pdfDoc.numPages; numPagina++) {
      const page = await pdfDoc.getPage(numPagina);
      try {
        const textContent = await page.getTextContent();
        let textoPagina = (textContent.items as Array<{ str?: string }>)
          .map((item) => (typeof item.str === 'string' ? item.str : ''))
          .join(' ')
          .trim();

        if (textoPagina.length < 25) {
          const pngDataUrl = await renderizarPaginaParaOcr(page);
          if (pngDataUrl) {
            const textoOcr = await ejecutarOcrEnPuenteLocal(pngDataUrl);
            if (textoOcr.trim()) {
              textoPagina = textoPagina ? `${textoPagina} ${textoOcr.trim()}` : textoOcr.trim();
            }
          }
        }

        textosPorPagina.push(textoPagina);
      } finally {
        page.cleanup();
      }
    }
    return textosPorPagina;
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Extrae el texto plano concatenado de todas las páginas de un PDF.
 * Si detecta páginas escaneadas sin capa de texto, aplica OCR nativo de Windows.
 */
export async function extraerTextoDePdf(bytes: Uint8Array): Promise<string> {
  const paginas = await extraerTextoPorPaginasDePdf(bytes);
  return paginas.filter(Boolean).join('\n');
}
