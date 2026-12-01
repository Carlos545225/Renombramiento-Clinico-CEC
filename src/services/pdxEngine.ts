/**
 * ============================================================================
 * MOTOR PDX: SECUENCIACIÓN INFINITA, UNIÓN Y COMPRESIÓN LEGIBLE PARA OCR
 * ============================================================================
 * Implementa:
 * 1. Reconocimiento jerárquico estricto según la lista parametrizada por el
 *    usuario: para cada elemento (ej. "gato.pdf"), agrupa primero "gato.pdf"
 *    seguido en orden numérico ascendente infinito de "gato1.pdf", "gato2.pdf",
 *    ..., "gato10.pdf", "gatoN.pdf" antes de avanzar al siguiente ítem de la lista.
 * 2. Unión en un único documento "PDX_NIT_FCXXXXXX.pdf".
 * 3. Compresión inteligente compatible con OCR:
 *    - Conserva intactas las capas de texto vectorial nativo y fuentes (lectura OCR 100%).
 *    - Recomprime imágenes escaneadas pesadas a resolución óptima clínica (~180-220 DPI)
 *      con suavizado bicúbico de alto contraste y streams de objetos PDF 1.5.
 */

import {
  decodePDFRawStream,
  degrees,
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFPage,
  PDFRawStream,
  PDFRef,
  PDFString,
} from 'pdf-lib';
import type {
  NivelCompresionPdx,
  TamanoHojaUnificacionPdf,
  TipoConsolidadoClinico,
} from '../types/clinical';

/**
 * Dimensiones estándar en puntos PDF (1 pt = 1/72 pulgada) para unificar todas
 * las páginas de un consolidado y evitar páginas gigantes o desiguales.
 */
export const DIMENSIONES_HOJA_PDF: Record<
  TamanoHojaUnificacionPdf,
  { anchoPt: number; altoPt: number; etiqueta: string }
> = {
  CARTA: { anchoPt: 612, altoPt: 792, etiqueta: 'Carta' },
  OFICIO: { anchoPt: 612, altoPt: 936, etiqueta: 'Oficio' },
  A4: { anchoPt: 595.28, altoPt: 841.89, etiqueta: 'A4' },
};

/**
 * Parámetros óptimos por perfil para mantener nitidez de texto clínico y lectura OCR
 */
const PERFILES_COMPRESION: Record<
  NivelCompresionPdx,
  { maxLadoPx: number; calidadJpeg: number; umbralBytes: number }
> = {
  // ~185 DPI en tamaño Carta/A4: punto óptimo estándar para motores OCR y lectura clara
  equilibrada: { maxLadoPx: 1950, calidadJpeg: 0.74, umbralBytes: 85 * 1024 },
  // ~220 DPI para documentos con letra muy pequeña o sellos finos
  alta: { maxLadoPx: 2350, calidadJpeg: 0.82, umbralBytes: 120 * 1024 },
  // ~155 DPI para reducir al máximo lotes muy pesados manteniendo legibilidad OCR
  maxima: { maxLadoPx: 1600, calidadJpeg: 0.64, umbralBytes: 60 * 1024 },
};

/**
 * Normaliza un nombre o patrón ingresado por el usuario en la lista parametrizada
 * (ej: "  gato " -> "gato.pdf", "ADC_830510991_{factura}" -> "ADC_830510991_{FACTURA}.pdf")
 */
export function normalizarEntradaListaPdx(entrada: string): string {
  const limpio = (entrada || '')
    .trim()
    .replace(/[\\/]+/g, '')
    .replace(/\{\s*factura\s*\}/gi, '{FACTURA}')
    .replace(/\{\s*nit\s*\}/gi, '{NIT}')
    .replace(/\{\s*prefijo\s*\}/gi, '{PREFIJO}');
  if (!limpio) return '';
  if (limpio.toLowerCase().endsWith('.pdf')) {
    return `${limpio.slice(0, -4).trim()}.pdf`;
  }
  return `${limpio}.pdf`;
}

export interface ContextoVariablesConsolidado {
  codigoFactura?: string;
  nit?: string;
  prefijo?: string;
}

/**
 * Interpola las etiquetas dinámicas ({FACTURA}, {NIT}, {PREFIJO}) de un ítem
 * parametrizado en las listas PDX, PDE o CRC para la carpeta actual.
 */
export function interpolarPatronConsolidado(
  patron: string,
  contexto?: ContextoVariablesConsolidado
): string {
  let resultado = (patron || '').trim();
  if (!resultado || !contexto) return resultado;

  if (contexto.codigoFactura) {
    resultado = resultado.replace(
      /\{\s*FACTURA\s*\}/gi,
      contexto.codigoFactura.trim().toUpperCase()
    );
  }
  if (contexto.nit !== undefined) {
    resultado = resultado.replace(/\{\s*NIT\s*\}/gi, contexto.nit.trim());
  }
  if (contexto.prefijo) {
    resultado = resultado.replace(
      /\{\s*PREFIJO\s*\}/gi,
      contexto.prefijo.trim().toUpperCase()
    );
  }
  return resultado;
}

export function patronContieneVariableFactura(patron: string): boolean {
  return /\{\s*FACTURA\s*\}/i.test(patron || '');
}

/**
 * Obtiene la raíz base sin extensión .pdf y sin tildes para comparación flexible
 */
function normalizarClaveTexto(texto: string): string {
  return (texto || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\t]+/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Construye el nombre reglamentario de consolidado clínico (PDX o PDE):
 * Ejemplo: PDX_900543210-9_FC729401.pdf  ó  PDE_900543210-9_FC729401.pdf
 */
export function construirNombreConsolidado(
  tipo: TipoConsolidadoClinico,
  nit: string,
  codigoFactura: string
): string {
  const nitLimpio = (nit || '').trim();
  const facturaLimpia = (codigoFactura || '').trim().toUpperCase();
  return `${tipo}_${nitLimpio}_${facturaLimpia}.pdf`;
}

export function construirNombrePdx(nit: string, codigoFactura: string): string {
  return construirNombreConsolidado('PDX', nit, codigoFactura);
}

export function construirNombrePde(nit: string, codigoFactura: string): string {
  return construirNombreConsolidado('PDE', nit, codigoFactura);
}

export function construirNombreCrc(nit: string, codigoFactura: string): string {
  return construirNombreConsolidado('CRC', nit, codigoFactura);
}

export function construirNombreOpf(nit: string, codigoFactura: string): string {
  return construirNombreConsolidado('OPF', nit, codigoFactura);
}

/**
 * Identifica si un archivo en la carpeta ya es un consolidado previo (PDX o PDE).
 * Si se indica `tipo` ('PDX' o 'PDE'), verifica específicamente ese prefijo para reemplazarlo.
 */
export function esConsolidadoPdxPrevio(
  nombreArchivo: string,
  codigoFactura?: string,
  tipo?: TipoConsolidadoClinico
): boolean {
  const limpio = (nombreArchivo || '').trim();
  if (!limpio.toLowerCase().endsWith('.pdf')) return false;

  const prefijoPatron = tipo ? escaparRegex(tipo) : '(?:PDX|PDE|CRC|OPF|LDP)';

  if (codigoFactura && codigoFactura.trim()) {
    const rxFactura = new RegExp(
      `^${prefijoPatron}_.*${escaparRegex(codigoFactura.trim())}\\.pdf$`,
      'i'
    );
    return rxFactura.test(limpio);
  }
  return new RegExp(`^${prefijoPatron}_[^\\\\/]+\\.pdf$`, 'i').test(limpio);
}

/**
 * Localiza el nombre real en disco de un consolidado previo (PDX, PDE, CRC u OPF)
 * dentro de la carpeta, priorizando coincidencia exacta con `nombreObjetivo`.
 * En carpetas planas (`exigirFacturaEnNombre = true`) exige que contenga `codigoFactura`.
 */
export function buscarConsolidadoExistenteEnCarpeta(
  nombresEnCarpeta: string[],
  tipo: TipoConsolidadoClinico,
  nombreObjetivo: string,
  codigoFactura: string,
  exigirFacturaEnNombre: boolean = false
): string | undefined {
  const objetivoUpper = (nombreObjetivo || '').trim().toUpperCase();
  const exacto = nombresEnCarpeta.find(
    (n) => n.trim().toUpperCase() === objetivoUpper
  );
  if (exacto) return exacto;

  const rxConFactura = new RegExp(
    `^${escaparRegex(tipo)}_.*${escaparRegex(codigoFactura.trim())}\\.pdf$`,
    'i'
  );
  const porFactura = nombresEnCarpeta.find((n) => rxConFactura.test(n.trim()));
  if (porFactura) return porFactura;

  if (!exigirFacturaEnNombre) {
    const rxCarpetaFc = new RegExp(`^${escaparRegex(tipo)}_[^\\\\/]+\\.pdf$`, 'i');
    return nombresEnCarpeta.find((n) => rxCarpetaFc.test(n.trim()));
  }
  return undefined;
}

/**
 * Evalúa si un archivo de la carpeta corresponde a un ítem base de la lista PDX/PDE/CRC
 * (ya sea estático "gato.pdf", dinámico "ADC_830510991_{FACTURA}.pdf" o numerado infinito
 * "gato1.pdf", "ADC_830510991_FC729401_1.pdf", ..., "gato999.pdf").
 * Devuelve -1 para el archivo base exacto y el entero >= 0 para sus numerados,
 * o null si el archivo no pertenece a ese ítem.
 */
export function obtenerOrdenSufijoPdx(
  nombreArchivo: string,
  entradaParametrizada: string,
  contexto?: ContextoVariablesConsolidado
): number | null {
  const archivoLimpio = (nombreArchivo || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .trim();
  if (!archivoLimpio.toLowerCase().endsWith('.pdf')) return null;

  const entradaInterpolada = interpolarPatronConsolidado(entradaParametrizada, contexto);
  if (/\{\s*(?:FACTURA|NIT|PREFIJO)\s*\}/i.test(entradaInterpolada)) {
    return null;
  }

  const sinExtArchivo = normalizarClaveTexto(archivoLimpio.slice(0, -4));
  const baseParam = normalizarClaveTexto(
    entradaInterpolada.toLowerCase().endsWith('.pdf')
      ? entradaInterpolada.slice(0, -4)
      : entradaInterpolada
  );

  if (!baseParam) return null;

  // 1. Coincidencia exacta con el nombre base (ej. "gato.pdf" o "ADC_830510991_FC729401.pdf") -> va primero (-1)
  if (sinExtArchivo === baseParam) {
    return -1;
  }

  // 2. Coincidencia con sufijo numérico infinito.
  // Si la base ya termina en dígito (ej. FC729401), exige separador (_, -, espacio o paréntesis)
  // para no confundir FC729401 con otra factura FC7294012.
  const terminaEnDigito = /\d$/.test(baseParam);
  const patronNumerado = new RegExp(
    terminaEnDigito
      ? `^${escaparRegex(baseParam)}(?:[\\s_-]+(\\d+)|\\s*\\((\\d+)\\))$`
      : `^${escaparRegex(baseParam)}(?:[\\s_-]*(\\d+)|\\s*\\((\\d+)\\))$`,
    'i'
  );
  const match = sinExtArchivo.match(patronNumerado);
  if (!match) return null;

  const digitos = match[1] ?? match[2];
  const numero = Number.parseInt(digitos, 10);
  return Number.isNaN(numero) ? null : numero;
}

/**
 * Resuelve la secuencia exacta de archivos PDF presentes en una carpeta de factura
 * respetando estrictamente el orden de la lista parametrizada (incluyendo patrones con
 * {FACTURA}, {NIT}, {PREFIJO}) y agotando todos los consecutivos numéricos (1, 2, ..., N)
 * de cada nombre antes de pasar al siguiente.
 */
export function resolverArchivosPdxEnOrden(
  nombresEnCarpeta: string[],
  listaParametrizada: string[],
  archivosExcluidos: string[] = [],
  contexto?: ContextoVariablesConsolidado
): string[] {
  if (!listaParametrizada || listaParametrizada.length === 0) return [];

  const excluidosUpper = new Set(
    archivosExcluidos.filter(Boolean).map((n) => n.trim().toUpperCase())
  );
  const yaIncluidosUpper = new Set<string>();
  const secuenciaFinal: string[] = [];

  for (const itemLista of listaParametrizada) {
    if (!itemLista || !itemLista.trim()) continue;

    const coincidenciasGrupo: { nombreReal: string; orden: number }[] = [];

    for (const archivo of nombresEnCarpeta) {
      const claveUpper = archivo.trim().toUpperCase();
      if (
        excluidosUpper.has(claveUpper) ||
        yaIncluidosUpper.has(claveUpper) ||
        esConsolidadoPdxPrevio(archivo)
      ) {
        continue;
      }

      const orden = obtenerOrdenSufijoPdx(archivo, itemLista, contexto);
      if (orden !== null) {
        coincidenciasGrupo.push({ nombreReal: archivo, orden });
      }
    }

    // Ordenar numéricamente: primero base (-1), luego 0, 1, 2, 3, ..., 10, 11...
    coincidenciasGrupo.sort((a, b) => {
      if (a.orden !== b.orden) return a.orden - b.orden;
      return a.nombreReal.localeCompare(b.nombreReal, 'es', { numeric: true });
    });

    for (const item of coincidenciasGrupo) {
      yaIncluidosUpper.add(item.nombreReal.trim().toUpperCase());
      secuenciaFinal.push(item.nombreReal);
    }
  }

  return secuenciaFinal;
}

export interface ListasConsolidadosEntrada {
  pdx: string[];
  pde: string[];
  crc: string[];
  opf: string[];
}

export interface ResultadoGruposConsolidados {
  pdx: string[];
  pde: string[];
  crc: string[];
  opf: string[];
}

/**
 * Resuelve PDX, PDE, CRC y OPF priorizando coincidencia exacta (orden === -1)
 * sobre coincidencia por sufijo numérico, y preservando el orden PDX -> PDE -> CRC -> OPF en empates.
 */
export function resolverGruposConsolidadosEnOrden(
  nombresEnCarpeta: string[],
  listas: ListasConsolidadosEntrada,
  archivosExcluidos: string[] = [],
  contexto?: ContextoVariablesConsolidado
): ResultadoGruposConsolidados {
  const claves: ('pdx' | 'pde' | 'crc' | 'opf')[] = ['pdx', 'pde', 'crc', 'opf'];
  const excluidosUpper = new Set(
    archivosExcluidos.filter(Boolean).map((n) => n.trim().toUpperCase())
  );

  const exactosPorGrupo: Record<'pdx' | 'pde' | 'crc' | 'opf', Set<string>> = {
    pdx: new Set(),
    pde: new Set(),
    crc: new Set(),
    opf: new Set(),
  };

  for (const clave of claves) {
    const lista = listas[clave] || [];
    for (const archivo of nombresEnCarpeta) {
      const up = archivo.trim().toUpperCase();
      if (excluidosUpper.has(up) || esConsolidadoPdxPrevio(archivo)) continue;
      for (const patron of lista) {
        if (!patron || !patron.trim()) continue;
        if (obtenerOrdenSufijoPdx(archivo, patron, contexto) === -1) {
          exactosPorGrupo[clave].add(up);
          break;
        }
      }
    }
  }

  const yaTomados: string[] = [];
  const salida: ResultadoGruposConsolidados = {
    pdx: [],
    pde: [],
    crc: [],
    opf: [],
  };

  for (let i = 0; i < claves.length; i++) {
    const clave = claves[i];
    const exactosPropios = exactosPorGrupo[clave];
    const exactosPosteriores: string[] = [];
    for (let j = i + 1; j < claves.length; j++) {
      for (const archUp of exactosPorGrupo[claves[j]]) {
        if (!exactosPropios.has(archUp)) {
          exactosPosteriores.push(archUp);
        }
      }
    }
    const resueltos = resolverArchivosPdxEnOrden(
      nombresEnCarpeta,
      listas[clave] || [],
      [...archivosExcluidos, ...yaTomados, ...exactosPosteriores],
      contexto
    );
    salida[clave] = resueltos;
    yaTomados.push(...resueltos);
  }

  return salida;
}

/**
 * Recomprime un buffer JPEG usando suavizado bicúbico de alta calidad y fondo blanco limpio
 * para preservar el máximo contraste de caracteres para motores OCR.
 * Si `escalaGrises` es true, convierte píxeles a luminancia exacta conservando máxima nitidez
 * (sin pérdida vía FlateDecode DeviceGray para sellos/logos/transparencias o JPEG de alta nitidez).
 */
async function recomprimirJpegParaOcr(
  jpegBytes: Uint8Array,
  maxLadoPx: number,
  calidad: number,
  escalaGrises: boolean = false,
  forzarSinPerdida: boolean = false
): Promise<{
  bytes: Uint8Array;
  ancho: number;
  alto: number;
  esFlateGris?: boolean;
} | null> {
  if (typeof document === 'undefined') return null;

  try {
    const copiaBuffer = new ArrayBuffer(jpegBytes.byteLength);
    new Uint8Array(copiaBuffer).set(jpegBytes);
    const blobOrigen = new Blob([copiaBuffer], { type: 'image/jpeg' });

    let bitmap: ImageBitmap;
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(blobOrigen);
    } else {
      return null;
    }

    const anchoOrig = bitmap.width;
    const altoOrig = bitmap.height;
    const ladoMayor = Math.max(anchoOrig, altoOrig);

    // En modo escala de grises se protege la resolución original hasta al menos 2400px
    // para no degradar jamás trazos finos, códigos de barras ni capas OCR
    const topeLado = escalaGrises ? Math.max(maxLadoPx, 2400) : maxLadoPx;
    const escala = ladoMayor > topeLado ? topeLado / ladoMayor : 1;
    const nuevoAncho = Math.max(1, Math.round(anchoOrig * escala));
    const nuevoAlto = Math.max(1, Math.round(altoOrig * escala));

    const canvas = document.createElement('canvas');
    canvas.width = nuevoAncho;
    canvas.height = nuevoAlto;
    const ctx = canvas.getContext('2d', {
      alpha: false,
      willReadFrequently: escalaGrises,
    });
    if (!ctx) {
      bitmap.close();
      return null;
    }

    // Fondo blanco puro para maximizar legibilidad de texto oscuro en OCR
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, nuevoAncho, nuevoAlto);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, nuevoAncho, nuevoAlto);
    bitmap.close();

    if (escalaGrises) {
      const imgData = ctx.getImageData(0, 0, nuevoAncho, nuevoAlto);
      const rgba = imgData.data;
      const totalPixeles = nuevoAncho * nuevoAlto;

      // Para logos, sellos, firmas o imágenes con máscara suave: 1 canal DeviceGray sin pérdida
      if (forzarSinPerdida || totalPixeles <= 650_000) {
        const planoGris = new Uint8Array(totalPixeles);
        for (let p = 0; p < totalPixeles; p++) {
          const idx = p * 4;
          planoGris[p] =
            (77 * rgba[idx] + 150 * rgba[idx + 1] + 29 * rgba[idx + 2] + 128) >> 8;
        }
        return {
          bytes: planoGris,
          ancho: nuevoAncho,
          alto: nuevoAlto,
          esFlateGris: true,
        };
      }

      for (let idx = 0; idx < rgba.length; idx += 4) {
        const lum =
          (77 * rgba[idx] + 150 * rgba[idx + 1] + 29 * rgba[idx + 2] + 128) >> 8;
        rgba[idx] = lum;
        rgba[idx + 1] = lum;
        rgba[idx + 2] = lum;
      }
      ctx.putImageData(imgData, 0, 0);
    }

    const calidadEfectiva = escalaGrises ? Math.max(calidad, 0.86) : calidad;
    const blobComprimido = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', calidadEfectiva)
    );
    if (!blobComprimido) return null;

    const ab = await blobComprimido.arrayBuffer();
    return {
      bytes: new Uint8Array(ab),
      ancho: nuevoAncho,
      alto: nuevoAlto,
      esFlateGris: false,
    };
  } catch {
    return null;
  }
}

function rgbAGrisPdf(r: number, g: number, b: number): number {
  const rc = Math.min(1, Math.max(0, r));
  const gc = Math.min(1, Math.max(0, g));
  const bc = Math.min(1, Math.max(0, b));
  return Math.min(1, Math.max(0, 0.299 * rc + 0.587 * gc + 0.114 * bc));
}

function cmykAGrisPdf(c: number, m: number, y: number, k: number): number {
  const cc = Math.min(1, Math.max(0, c));
  const mc = Math.min(1, Math.max(0, m));
  const yc = Math.min(1, Math.max(0, y));
  const kc = Math.min(1, Math.max(0, k));
  return Math.min(
    1,
    Math.max(0, 1 - Math.min(1, 0.299 * cc + 0.587 * mc + 0.114 * yc + kc))
  );
}

function predictorPaeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Revierte predictores PNG (10-15) o TIFF (2) en streams de imagen PDF de 8 bits
 */
function deshacerPredictorImagenPdf(
  datos: Uint8Array,
  decodeParms: PDFDict | undefined,
  anchoDefecto: number,
  canalesDefecto: number
): Uint8Array | null {
  if (!decodeParms) return datos;

  const predObj = decodeParms.lookup(PDFName.of('Predictor'));
  const predictor = predObj instanceof PDFNumber ? predObj.asNumber() : 1;
  if (predictor <= 1) return datos;

  const bpcObj = decodeParms.lookup(PDFName.of('BitsPerComponent'));
  const bpc = bpcObj instanceof PDFNumber ? bpcObj.asNumber() : 8;
  if (bpc !== 8) return null;

  const colsObj = decodeParms.lookup(PDFName.of('Columns'));
  const columnas = colsObj instanceof PDFNumber ? colsObj.asNumber() : anchoDefecto;
  const colorsObj = decodeParms.lookup(PDFName.of('Colors'));
  const canales = colorsObj instanceof PDFNumber ? colorsObj.asNumber() : canalesDefecto;
  if (columnas <= 0 || canales <= 0) return null;

  const bytesFila = columnas * canales;

  if (predictor === 2) {
    const salida = new Uint8Array(datos.length);
    const filas = Math.floor(datos.length / bytesFila);
    for (let f = 0; f < filas; f++) {
      const base = f * bytesFila;
      for (let i = 0; i < bytesFila; i++) {
        const izq = i >= canales ? salida[base + i - canales] : 0;
        salida[base + i] = (datos[base + i] + izq) & 0xff;
      }
    }
    return salida;
  }

  if (predictor >= 10 && predictor <= 15) {
    const pasoEntrada = bytesFila + 1;
    const filas = Math.floor(datos.length / pasoEntrada);
    if (filas <= 0) return null;
    const salida = new Uint8Array(filas * bytesFila);
    let filaPrevia = new Uint8Array(bytesFila);

    for (let f = 0; f < filas; f++) {
      const inBase = f * pasoEntrada;
      const outBase = f * bytesFila;
      const tipo = datos[inBase];

      for (let x = 0; x < bytesFila; x++) {
        const crudo = datos[inBase + 1 + x];
        const izq = x >= canales ? salida[outBase + x - canales] : 0;
        const arriba = filaPrevia[x];
        const arribaIzq = x >= canales ? filaPrevia[x - canales] : 0;

        let rec = crudo;
        if (tipo === 1) rec = (crudo + izq) & 0xff;
        else if (tipo === 2) rec = (crudo + arriba) & 0xff;
        else if (tipo === 3) rec = (crudo + ((izq + arriba) >> 1)) & 0xff;
        else if (tipo === 4) rec = (crudo + predictorPaeth(izq, arriba, arribaIzq)) & 0xff;

        salida[outBase + x] = rec;
      }
      filaPrevia = salida.subarray(outBase, outBase + bytesFila);
    }
    return salida;
  }

  return null;
}

function resolverTipoEspacioColorPdf(
  pdfDoc: PDFDocument,
  csRaw: unknown
): 'GRAY' | 'RGB' | 'CMYK' | null {
  const cs = csRaw instanceof PDFRef ? pdfDoc.context.lookup(csRaw) : csRaw;
  if (cs === PDFName.of('DeviceGray') || cs === PDFName.of('CalGray')) return 'GRAY';
  if (cs === PDFName.of('DeviceRGB') || cs === PDFName.of('CalRGB')) return 'RGB';
  if (cs === PDFName.of('DeviceCMYK')) return 'CMYK';

  if (cs instanceof PDFArray && cs.size() >= 1) {
    const familia = cs.lookup(0);
    if (familia === PDFName.of('DeviceGray') || familia === PDFName.of('CalGray')) {
      return 'GRAY';
    }
    if (familia === PDFName.of('DeviceRGB') || familia === PDFName.of('CalRGB')) {
      return 'RGB';
    }
    if (familia === PDFName.of('DeviceCMYK')) {
      return 'CMYK';
    }
    if (familia === PDFName.of('ICCBased') && cs.size() >= 2) {
      const perfilStream = cs.lookup(1);
      if (perfilStream instanceof PDFRawStream) {
        const nObj = perfilStream.dict.lookup(PDFName.of('N'));
        if (nObj instanceof PDFNumber) {
          const n = nObj.asNumber();
          if (n === 1) return 'GRAY';
          if (n === 3) return 'RGB';
          if (n === 4) return 'CMYK';
        }
      }
    }
  }
  return null;
}

function esFiltroDctPdf(filtroRaw: unknown): boolean {
  if (filtroRaw === PDFName.of('DCTDecode')) return true;
  if (filtroRaw instanceof PDFArray && filtroRaw.size() > 0) {
    return filtroRaw.lookup(filtroRaw.size() - 1) === PDFName.of('DCTDecode');
  }
  return false;
}

function convertirPaletaIndexadaAGrises(
  pdfDoc: PDFDocument,
  csArray: PDFArray
): PDFArray | null {
  if (csArray.size() < 4 || csArray.lookup(0) !== PDFName.of('Indexed')) return null;
  const tipoBase = resolverTipoEspacioColorPdf(pdfDoc, csArray.lookup(1));
  if (tipoBase !== 'RGB' && tipoBase !== 'CMYK') return null;

  const hivalObj = csArray.lookup(2);
  if (!(hivalObj instanceof PDFNumber)) return null;
  const hival = hivalObj.asNumber();
  if (hival < 0 || hival > 255) return null;

  const lookupObj = csArray.lookup(3);
  let bytesTabla: Uint8Array | null = null;
  if (lookupObj instanceof PDFRawStream) {
    bytesTabla = decodePDFRawStream(lookupObj).decode();
  } else if (lookupObj instanceof PDFString || lookupObj instanceof PDFHexString) {
    bytesTabla = lookupObj.asBytes();
  }
  if (!bytesTabla) return null;

  const canales = tipoBase === 'RGB' ? 3 : 4;
  const totalEntradas = hival + 1;
  if (bytesTabla.length < totalEntradas * canales) return null;

  const tablaGris = new Uint8Array(totalEntradas);
  for (let i = 0; i < totalEntradas; i++) {
    const base = i * canales;
    if (canales === 3) {
      tablaGris[i] =
        (77 * bytesTabla[base] +
          150 * bytesTabla[base + 1] +
          29 * bytesTabla[base + 2] +
          128) >>
        8;
    } else {
      const lum = cmykAGrisPdf(
        bytesTabla[base] / 255,
        bytesTabla[base + 1] / 255,
        bytesTabla[base + 2] / 255,
        bytesTabla[base + 3] / 255
      );
      tablaGris[i] = Math.round(lum * 255);
    }
  }

  const refPaleta = pdfDoc.context.register(pdfDoc.context.flateStream(tablaGris));
  return pdfDoc.context.obj([
    PDFName.of('Indexed'),
    PDFName.of('DeviceGray'),
    PDFNumber.of(hival),
    refPaleta,
  ]);
}

/**
 * Optimiza las imágenes escaneadas pesadas incrustadas en el PDF y, cuando
 * `escalaGrises` está activo, convierte todas las imágenes en color (JPEG, PNG/Flate
 * e indexadas) a escala de grises sin pérdida de nitidez ni alteración del OCR.
 */
async function optimizarImagenesEscaneadasEnPdf(
  pdfDoc: PDFDocument,
  nivel: NivelCompresionPdx,
  escalaGrises: boolean = false
): Promise<void> {
  const perfil = PERFILES_COMPRESION[nivel] || PERFILES_COMPRESION.equilibrada;
  const objetos = pdfDoc.context.enumerateIndirectObjects();

  for (const [ref, obj] of objetos) {
    if (!(obj instanceof PDFRawStream)) continue;

    try {
      const dict = obj.dict;
      const subtype = dict.lookup(PDFName.of('Subtype'));
      if (subtype !== PDFName.of('Image')) continue;

      if (!escalaGrises) {
        // Modo color original: comportamiento estándar conservador
        if (
          dict.has(PDFName.of('SMask')) ||
          dict.has(PDFName.of('Mask')) ||
          dict.has(PDFName.of('ImageMask'))
        ) {
          continue;
        }

        const tamanoOriginal = obj.contents.byteLength;
        if (tamanoOriginal < perfil.umbralBytes) continue;

        const filtro = dict.lookup(PDFName.of('Filter'));
        const colorSpace = dict.lookup(PDFName.of('ColorSpace'));
        const esDct = filtro === PDFName.of('DCTDecode');
        const espacioSeguro =
          colorSpace === PDFName.of('DeviceRGB') ||
          colorSpace === PDFName.of('DeviceGray');

        if (!esDct || !espacioSeguro) continue;

        const optimizada = await recomprimirJpegParaOcr(
          obj.contents,
          perfil.maxLadoPx,
          perfil.calidadJpeg,
          false,
          false
        );

        if (optimizada && optimizada.bytes.byteLength < tamanoOriginal * 0.92) {
          const nuevoStream = pdfDoc.context.stream(optimizada.bytes, {
            Type: 'XObject',
            Subtype: 'Image',
            Width: optimizada.ancho,
            Height: optimizada.alto,
            ColorSpace: 'DeviceRGB',
            BitsPerComponent: 8,
            Filter: 'DCTDecode',
          });
          nuevoStream.dict.set(PDFName.of('Width'), PDFNumber.of(optimizada.ancho));
          nuevoStream.dict.set(PDFName.of('Height'), PDFNumber.of(optimizada.alto));
          pdfDoc.context.assign(ref, nuevoStream);
        }
        continue;
      }

      // === MODO ESCALA DE GRISES DE ALTA NITIDEZ ===
      // Las máscaras 1-bit toman el color del content stream (ya convertido a gris)
      if (dict.lookup(PDFName.of('ImageMask')) === PDFBool.True) continue;
      // Evitar máscaras por rango de clave cromática (Array)
      const maskObj = dict.lookup(PDFName.of('Mask'));
      if (maskObj instanceof PDFArray) continue;

      const sMaskRef = dict.get(PDFName.of('SMask'));
      const maskRef = maskObj ? dict.get(PDFName.of('Mask')) : undefined;
      const interpolateObj = dict.get(PDFName.of('Interpolate'));

      const csLookup = dict.lookup(PDFName.of('ColorSpace'));

      // 1. Imágenes con paleta indexada (logos, códigos, sellos) -> conversión exacta sin pérdida
      if (csLookup instanceof PDFArray && csLookup.lookup(0) === PDFName.of('Indexed')) {
        const csGrisIndexado = convertirPaletaIndexadaAGrises(pdfDoc, csLookup);
        if (csGrisIndexado) {
          dict.set(PDFName.of('ColorSpace'), csGrisIndexado);
        }
        continue;
      }

      const tipoCs = resolverTipoEspacioColorPdf(pdfDoc, csLookup);
      const filtro = dict.lookup(PDFName.of('Filter'));
      const tamanoOriginal = obj.contents.byteLength;

      // 2. Si ya está en DeviceGray y es liviana, conservar intacta al 100%
      if (tipoCs === 'GRAY' && tamanoOriginal < perfil.umbralBytes) {
        continue;
      }

      // 3. Imágenes JPEG (/DCTDecode)
      if (filtro === PDFName.of('DCTDecode') && (tipoCs === 'RGB' || tipoCs === 'CMYK' || tipoCs === 'GRAY')) {
        const tieneSMask = Boolean(sMaskRef);
        const convertida = await recomprimirJpegParaOcr(
          obj.contents,
          perfil.maxLadoPx,
          perfil.calidadJpeg,
          true,
          tieneSMask
        );
        if (!convertida) continue;

        if (tipoCs === 'GRAY' && convertida.bytes.byteLength >= tamanoOriginal * 0.95) {
          continue;
        }

        const nuevoStream = convertida.esFlateGris
          ? pdfDoc.context.flateStream(convertida.bytes, {
              Type: 'XObject',
              Subtype: 'Image',
              Width: convertida.ancho,
              Height: convertida.alto,
              ColorSpace: 'DeviceGray',
              BitsPerComponent: 8,
            })
          : pdfDoc.context.stream(convertida.bytes, {
              Type: 'XObject',
              Subtype: 'Image',
              Width: convertida.ancho,
              Height: convertida.alto,
              ColorSpace: 'DeviceRGB',
              BitsPerComponent: 8,
              Filter: 'DCTDecode',
            });

        nuevoStream.dict.set(PDFName.of('Width'), PDFNumber.of(convertida.ancho));
        nuevoStream.dict.set(PDFName.of('Height'), PDFNumber.of(convertida.alto));
        if (sMaskRef) nuevoStream.dict.set(PDFName.of('SMask'), sMaskRef);
        if (maskRef) nuevoStream.dict.set(PDFName.of('Mask'), maskRef);
        if (interpolateObj) nuevoStream.dict.set(PDFName.of('Interpolate'), interpolateObj);
        pdfDoc.context.assign(ref, nuevoStream);
        continue;
      }

      // 4. Imágenes PNG / Flate / LZW / crudas de 8 bits en RGB o CMYK -> DeviceGray 100% sin pérdida
      if (!esFiltroDctPdf(filtro) && (tipoCs === 'RGB' || tipoCs === 'CMYK')) {
        const wObj = dict.lookup(PDFName.of('Width'));
        const hObj = dict.lookup(PDFName.of('Height'));
        const bpcObj = dict.lookup(PDFName.of('BitsPerComponent'));
        const ancho = wObj instanceof PDFNumber ? wObj.asNumber() : 0;
        const alto = hObj instanceof PDFNumber ? hObj.asNumber() : 0;
        const bpc = bpcObj instanceof PDFNumber ? bpcObj.asNumber() : 8;
        if (ancho <= 0 || alto <= 0 || bpc !== 8) continue;

        const canales = tipoCs === 'RGB' ? 3 : 4;
        const decodificado = decodePDFRawStream(obj).decode();
        const decodeParmsRaw = dict.lookup(PDFName.of('DecodeParms'));
        const decodeParms =
          decodeParmsRaw instanceof PDFDict
            ? decodeParmsRaw
            : decodeParmsRaw instanceof PDFArray && decodeParmsRaw.lookup(0) instanceof PDFDict
            ? (decodeParmsRaw.lookup(0) as PDFDict)
            : undefined;

        const pixeles = deshacerPredictorImagenPdf(
          decodificado,
          decodeParms,
          ancho,
          canales
        );
        if (!pixeles || pixeles.length < ancho * alto * canales) continue;

        const totalPx = ancho * alto;
        const planoGris = new Uint8Array(totalPx);
        if (canales === 3) {
          for (let p = 0; p < totalPx; p++) {
            const idx = p * 3;
            planoGris[p] =
              (77 * pixeles[idx] + 150 * pixeles[idx + 1] + 29 * pixeles[idx + 2] + 128) >> 8;
          }
        } else {
          for (let p = 0; p < totalPx; p++) {
            const idx = p * 4;
            const lum = cmykAGrisPdf(
              pixeles[idx] / 255,
              pixeles[idx + 1] / 255,
              pixeles[idx + 2] / 255,
              pixeles[idx + 3] / 255
            );
            planoGris[p] = Math.round(lum * 255);
          }
        }

        const nuevoStream = pdfDoc.context.flateStream(planoGris, {
          Type: 'XObject',
          Subtype: 'Image',
          Width: ancho,
          Height: alto,
          ColorSpace: 'DeviceGray',
          BitsPerComponent: 8,
        });
        nuevoStream.dict.set(PDFName.of('Width'), PDFNumber.of(ancho));
        nuevoStream.dict.set(PDFName.of('Height'), PDFNumber.of(alto));
        if (sMaskRef) nuevoStream.dict.set(PDFName.of('SMask'), sMaskRef);
        if (maskRef) nuevoStream.dict.set(PDFName.of('Mask'), maskRef);
        if (interpolateObj) nuevoStream.dict.set(PDFName.of('Interpolate'), interpolateObj);
        pdfDoc.context.assign(ref, nuevoStream);
      }
    } catch {
      // Si un stream particular tiene codificación atípica, se conserva intacto
    }
  }
}

function esEspacioPdf(code: number): boolean {
  return (
    code === 0x00 ||
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0c ||
    code === 0x0d ||
    code === 0x20
  );
}

function esDelimitadorPdf(code: number): boolean {
  return (
    code === 0x28 || // (
    code === 0x29 || // )
    code === 0x3c || // <
    code === 0x3e || // >
    code === 0x5b || // [
    code === 0x5d || // ]
    code === 0x7b || // {
    code === 0x7d || // }
    code === 0x2f || // /
    code === 0x25 // %
  );
}

function bytesALatin1(bytes: Uint8Array): string {
  let out = '';
  const paso = 0x8000;
  for (let i = 0; i < bytes.length; i += paso) {
    out += String.fromCharCode(...bytes.subarray(i, i + paso));
  }
  return out;
}

function latin1ABytes(texto: string): Uint8Array {
  const bytes = new Uint8Array(texto.length);
  for (let i = 0; i < texto.length; i++) {
    bytes[i] = texto.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function obtenerMapaColorSpaceRecursos(
  pdfDoc: PDFDocument,
  resourcesRaw: unknown
): Map<string, 'RGB' | 'CMYK'> {
  const mapa = new Map<string, 'RGB' | 'CMYK'>();
  const resDict =
    resourcesRaw instanceof PDFRef ? pdfDoc.context.lookup(resourcesRaw) : resourcesRaw;
  if (!(resDict instanceof PDFDict)) return mapa;

  const csDict = resDict.lookup(PDFName.of('ColorSpace'));
  if (!(csDict instanceof PDFDict)) return mapa;

  for (const [clave, valor] of csDict.entries()) {
    const nombreSinBarra = clave.asString().replace(/^\//, '');
    const tipo = resolverTipoEspacioColorPdf(pdfDoc, valor);
    if (tipo === 'RGB' || tipo === 'CMYK') {
      mapa.set(nombreSinBarra, tipo);
    }
  }
  return mapa;
}

/**
 * Reescribe operadores de color vectorial/tipográfico (rg, RG, k, K, cs/CS + sc/scn/SC/SCN)
 * a DeviceGray usando mapeo 1:1 de bytes (Latin-1) para no tocar jamás cadenas de texto,
 * codificaciones CID, fuentes ni capas invisibles de texto OCR (3 Tr).
 */
function reescribirBytesContenidoAGrises(
  bytes: Uint8Array,
  mapaCsRecursos: Map<string, 'RGB' | 'CMYK'>
): Uint8Array | null {
  if (bytes.length === 0) return null;

  const src = bytesALatin1(bytes);
  const n = src.length;
  const out: string[] = [];

  type Operando =
    | { tipo: 'NUM'; valor: number; idxOut: number }
    | { tipo: 'NAME'; nombre: string; idxOut: number }
    | { tipo: 'OTHER'; idxOut: number };

  let ops: Operando[] = [];
  let nivelArray = 0;
  let nivelDict = 0;
  let huboCambio = false;

  interface EstadoColorGrafico {
    fillCs: 'RGB' | 'CMYK' | null;
    strokeCs: 'RGB' | 'CMYK' | null;
  }
  const pilaGrafica: EstadoColorGrafico[] = [];
  let estadoColor: EstadoColorGrafico = { fillCs: null, strokeCs: null };

  let i = 0;
  while (i < n) {
    const c = src.charCodeAt(i);

    // 1. Espacios en blanco
    if (esEspacioPdf(c)) {
      const ini = i;
      while (i < n && esEspacioPdf(src.charCodeAt(i))) i++;
      out.push(src.slice(ini, i));
      continue;
    }

    // 2. Comentarios %...
    if (c === 0x25) {
      const ini = i;
      while (i < n && src.charCodeAt(i) !== 0x0a && src.charCodeAt(i) !== 0x0d) i++;
      out.push(src.slice(ini, i));
      continue;
    }

    // 3. Cadenas literales (...) con escapes \ y paréntesis anidados -> intactas byte a byte
    if (c === 0x28) {
      const ini = i;
      let prof = 1;
      i++;
      while (i < n && prof > 0) {
        const ch = src.charCodeAt(i);
        if (ch === 0x5c) {
          i += 2;
          continue;
        }
        if (ch === 0x28) prof++;
        else if (ch === 0x29) prof--;
        i++;
      }
      if (nivelArray === 0 && nivelDict === 0) {
        ops.push({ tipo: 'OTHER', idxOut: out.length });
      }
      out.push(src.slice(ini, i));
      continue;
    }

    // 4. Diccionarios << >> o cadenas hexadecimales <...> -> intactas byte a byte
    if (c === 0x3c) {
      if (i + 1 < n && src.charCodeAt(i + 1) === 0x3c) {
        nivelDict++;
        ops = [];
        out.push('<<');
        i += 2;
        continue;
      }
      const ini = i;
      i++;
      while (i < n && src.charCodeAt(i) !== 0x3e) i++;
      if (i < n) i++;
      if (nivelArray === 0 && nivelDict === 0) {
        ops.push({ tipo: 'OTHER', idxOut: out.length });
      }
      out.push(src.slice(ini, i));
      continue;
    }

    if (c === 0x3e) {
      if (i + 1 < n && src.charCodeAt(i + 1) === 0x3e) {
        nivelDict = Math.max(0, nivelDict - 1);
        ops = [];
        out.push('>>');
        i += 2;
        continue;
      }
      out.push('>');
      i++;
      continue;
    }

    // 5. Arreglos [ ] (ej. TJ de posicionamiento de glifos) -> intactos
    if (c === 0x5b) {
      nivelArray++;
      ops = [];
      out.push('[');
      i++;
      continue;
    }
    if (c === 0x5d) {
      nivelArray = Math.max(0, nivelArray - 1);
      ops = [];
      out.push(']');
      i++;
      continue;
    }

    // 6. Nombres /...
    if (c === 0x2f) {
      const ini = i;
      i++;
      while (i < n && !esEspacioPdf(src.charCodeAt(i)) && !esDelimitadorPdf(src.charCodeAt(i))) {
        i++;
      }
      const tokenNombre = src.slice(ini, i);
      if (nivelArray === 0 && nivelDict === 0) {
        ops.push({ tipo: 'NAME', nombre: tokenNombre.slice(1), idxOut: out.length });
      }
      out.push(tokenNombre);
      continue;
    }

    // Otros delimitadores sueltos ({, }, ))
    if (esDelimitadorPdf(c)) {
      out.push(src[i]);
      i++;
      continue;
    }

    // 7. Números y operadores PDF
    const ini = i;
    while (i < n && !esEspacioPdf(src.charCodeAt(i)) && !esDelimitadorPdf(src.charCodeAt(i))) {
      i++;
    }
    const token = src.slice(ini, i);

    if (nivelArray > 0 || nivelDict > 0) {
      out.push(token);
      continue;
    }

    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token)) {
      const val = Number.parseFloat(token);
      if (!Number.isNaN(val)) {
        ops.push({ tipo: 'NUM', valor: val, idxOut: out.length });
        out.push(token);
        continue;
      }
    }

    // Imagen en línea BI ... ID <datos> EI: copiar bloque íntegro sin alterar
    if (token === 'BI') {
      out.push(token);
      const iniInline = i;
      while (i < n) {
        if (
          src.charCodeAt(i) === 0x49 && // I
          i + 1 < n &&
          src.charCodeAt(i + 1) === 0x44 && // D
          (i === iniInline || esEspacioPdf(src.charCodeAt(i - 1)) || esDelimitadorPdf(src.charCodeAt(i - 1))) &&
          (i + 2 >= n || esEspacioPdf(src.charCodeAt(i + 2)) || esDelimitadorPdf(src.charCodeAt(i + 2)))
        ) {
          i += 2;
          if (i < n && esEspacioPdf(src.charCodeAt(i))) i++;
          break;
        }
        i++;
      }
      while (i < n) {
        if (
          src.charCodeAt(i) === 0x45 && // E
          i + 1 < n &&
          src.charCodeAt(i + 1) === 0x49 && // I
          i > 0 &&
          esEspacioPdf(src.charCodeAt(i - 1)) &&
          (i + 2 >= n || esEspacioPdf(src.charCodeAt(i + 2)) || esDelimitadorPdf(src.charCodeAt(i + 2)))
        ) {
          i += 2;
          break;
        }
        i++;
      }
      out.push(src.slice(iniInline, i));
      ops = [];
      continue;
    }

    // Procesar operadores de estado gráfico y color
    const lenOps = ops.length;
    if (token === 'q') {
      pilaGrafica.push({ ...estadoColor });
      out.push(token);
    } else if (token === 'Q') {
      const prev = pilaGrafica.pop();
      if (prev) estadoColor = prev;
      out.push(token);
    } else if (
      (token === 'rg' || token === 'RG') &&
      lenOps >= 3 &&
      ops[lenOps - 3].tipo === 'NUM' &&
      ops[lenOps - 2].tipo === 'NUM' &&
      ops[lenOps - 1].tipo === 'NUM'
    ) {
      const opR = ops[lenOps - 3] as { tipo: 'NUM'; valor: number; idxOut: number };
      const opG = ops[lenOps - 2] as { tipo: 'NUM'; valor: number; idxOut: number };
      const opB = ops[lenOps - 1] as { tipo: 'NUM'; valor: number; idxOut: number };
      const gris = formatearNumeroPdf(rgbAGrisPdf(opR.valor, opG.valor, opB.valor));
      out.length = opR.idxOut;
      out.push(`${gris} ${token === 'rg' ? 'g' : 'G'}`);
      if (token === 'rg') estadoColor.fillCs = null;
      else estadoColor.strokeCs = null;
      huboCambio = true;
    } else if (
      (token === 'k' || token === 'K') &&
      lenOps >= 4 &&
      ops[lenOps - 4].tipo === 'NUM' &&
      ops[lenOps - 3].tipo === 'NUM' &&
      ops[lenOps - 2].tipo === 'NUM' &&
      ops[lenOps - 1].tipo === 'NUM'
    ) {
      const opC = ops[lenOps - 4] as { tipo: 'NUM'; valor: number; idxOut: number };
      const opM = ops[lenOps - 3] as { tipo: 'NUM'; valor: number; idxOut: number };
      const opY = ops[lenOps - 2] as { tipo: 'NUM'; valor: number; idxOut: number };
      const opK = ops[lenOps - 1] as { tipo: 'NUM'; valor: number; idxOut: number };
      const gris = formatearNumeroPdf(
        cmykAGrisPdf(opC.valor, opM.valor, opY.valor, opK.valor)
      );
      out.length = opC.idxOut;
      out.push(`${gris} ${token === 'k' ? 'g' : 'G'}`);
      if (token === 'k') estadoColor.fillCs = null;
      else estadoColor.strokeCs = null;
      huboCambio = true;
    } else if (
      (token === 'cs' || token === 'CS') &&
      lenOps >= 1 &&
      ops[lenOps - 1].tipo === 'NAME'
    ) {
      const opNombre = ops[lenOps - 1] as { tipo: 'NAME'; nombre: string; idxOut: number };
      const tipoResuelto: 'RGB' | 'CMYK' | null =
        opNombre.nombre === 'DeviceRGB'
          ? 'RGB'
          : opNombre.nombre === 'DeviceCMYK'
          ? 'CMYK'
          : mapaCsRecursos.get(opNombre.nombre) || null;

      if (tipoResuelto) {
        out.length = opNombre.idxOut;
        out.push(`/DeviceGray ${token}`);
        if (token === 'cs') estadoColor.fillCs = tipoResuelto;
        else estadoColor.strokeCs = tipoResuelto;
        huboCambio = true;
      } else {
        if (token === 'cs') estadoColor.fillCs = null;
        else estadoColor.strokeCs = null;
        out.push(token);
      }
    } else if (token === 'g') {
      estadoColor.fillCs = null;
      out.push(token);
    } else if (token === 'G') {
      estadoColor.strokeCs = null;
      out.push(token);
    } else if (token === 'sc' || token === 'scn' || token === 'SC' || token === 'SCN') {
      const esFill = token === 'sc' || token === 'scn';
      const modoCs = esFill ? estadoColor.fillCs : estadoColor.strokeCs;
      if (
        modoCs === 'RGB' &&
        lenOps >= 3 &&
        ops[lenOps - 3].tipo === 'NUM' &&
        ops[lenOps - 2].tipo === 'NUM' &&
        ops[lenOps - 1].tipo === 'NUM'
      ) {
        const opR = ops[lenOps - 3] as { tipo: 'NUM'; valor: number; idxOut: number };
        const opG = ops[lenOps - 2] as { tipo: 'NUM'; valor: number; idxOut: number };
        const opB = ops[lenOps - 1] as { tipo: 'NUM'; valor: number; idxOut: number };
        const gris = formatearNumeroPdf(rgbAGrisPdf(opR.valor, opG.valor, opB.valor));
        out.length = opR.idxOut;
        out.push(`${gris} ${token}`);
        huboCambio = true;
      } else if (
        modoCs === 'CMYK' &&
        lenOps >= 4 &&
        ops[lenOps - 4].tipo === 'NUM' &&
        ops[lenOps - 3].tipo === 'NUM' &&
        ops[lenOps - 2].tipo === 'NUM' &&
        ops[lenOps - 1].tipo === 'NUM'
      ) {
        const opC = ops[lenOps - 4] as { tipo: 'NUM'; valor: number; idxOut: number };
        const opM = ops[lenOps - 3] as { tipo: 'NUM'; valor: number; idxOut: number };
        const opY = ops[lenOps - 2] as { tipo: 'NUM'; valor: number; idxOut: number };
        const opK = ops[lenOps - 1] as { tipo: 'NUM'; valor: number; idxOut: number };
        const gris = formatearNumeroPdf(
          cmykAGrisPdf(opC.valor, opM.valor, opY.valor, opK.valor)
        );
        out.length = opC.idxOut;
        out.push(`${gris} ${token}`);
        huboCambio = true;
      } else {
        out.push(token);
      }
    } else {
      out.push(token);
    }

    ops = [];
  }

  if (!huboCambio) return null;
  return latin1ABytes(out.join(''));
}

function reemplazarContenidoRawStream(
  pdfDoc: PDFDocument,
  ref: PDFRef,
  rawStream: PDFRawStream,
  nuevosBytes: Uint8Array
): void {
  const nuevoStream = pdfDoc.context.flateStream(nuevosBytes);
  for (const [clave, valor] of rawStream.dict.entries()) {
    if (
      clave === PDFName.of('Length') ||
      clave === PDFName.of('Filter') ||
      clave === PDFName.of('DecodeParms')
    ) {
      continue;
    }
    nuevoStream.dict.set(clave, valor);
  }
  const grupo = nuevoStream.dict.lookup(PDFName.of('Group'));
  if (grupo instanceof PDFDict) {
    const tipoCsGrupo = resolverTipoEspacioColorPdf(pdfDoc, grupo.get(PDFName.of('CS')));
    if (tipoCsGrupo === 'RGB' || tipoCsGrupo === 'CMYK') {
      grupo.set(PDFName.of('CS'), PDFName.of('DeviceGray'));
    }
  }
  pdfDoc.context.assign(ref, nuevoStream);
}

/**
 * Convierte todos los colores vectoriales, tablas, bordes, encabezados, Form XObjects
 * y anotaciones a escala de grises sin rasterizar páginas ni alterar fuentes u OCR.
 */
function convertirVectoresYTextoAGrises(pdfDoc: PDFDocument): void {
  const procesados = new Set<string>();

  const procesarStreamPorRef = (
    ref: PDFRef,
    mapaCsRecursos: Map<string, 'RGB' | 'CMYK'>
  ) => {
    const claveRef = ref.toString();
    if (procesados.has(claveRef)) return;
    procesados.add(claveRef);

    const obj = pdfDoc.context.lookup(ref);
    if (!(obj instanceof PDFRawStream)) return;
    try {
      const decodificado = decodePDFRawStream(obj).decode();
      const convertido = reescribirBytesContenidoAGrises(decodificado, mapaCsRecursos);
      if (convertido) {
        reemplazarContenidoRawStream(pdfDoc, ref, obj, convertido);
      }
    } catch {
      // Si un content stream usa filtro propietario, se conserva intacto
    }
  };

  // 1. Streams de contenido y anotaciones de cada página
  for (const pagina of pdfDoc.getPages()) {
    const mapaCsPagina = obtenerMapaColorSpaceRecursos(
      pdfDoc,
      pagina.node.get(PDFName.of('Resources'))
    );
    const contentsRaw = pagina.node.get(PDFName.of('Contents'));
    if (contentsRaw instanceof PDFRef) {
      procesarStreamPorRef(contentsRaw, mapaCsPagina);
    } else {
      const contentsLookup = pagina.node.Contents();
      if (contentsLookup instanceof PDFArray) {
        for (let idx = 0; idx < contentsLookup.size(); idx++) {
          const item = contentsLookup.get(idx);
          if (item instanceof PDFRef) {
            procesarStreamPorRef(item, mapaCsPagina);
          }
        }
      }
    }

    const grupoPag = pagina.node.lookup(PDFName.of('Group'));
    if (grupoPag instanceof PDFDict) {
      const tipoCsGrupo = resolverTipoEspacioColorPdf(pdfDoc, grupoPag.get(PDFName.of('CS')));
      if (tipoCsGrupo === 'RGB' || tipoCsGrupo === 'CMYK') {
        grupoPag.set(PDFName.of('CS'), PDFName.of('DeviceGray'));
      }
    }

    const annots = pagina.node.Annots();
    if (annots) {
      for (let i = 0; i < annots.size(); i++) {
        const annot = annots.lookup(i);
        if (!(annot instanceof PDFDict)) continue;
        for (const llaveColor of ['C', 'IC']) {
          const colArr = annot.lookup(PDFName.of(llaveColor));
          if (colArr instanceof PDFArray && (colArr.size() === 3 || colArr.size() === 4)) {
            const nums: number[] = [];
            for (let cIdx = 0; cIdx < colArr.size(); cIdx++) {
              const nObj = colArr.lookup(cIdx);
              if (nObj instanceof PDFNumber) nums.push(nObj.asNumber());
            }
            if (nums.length === 3) {
              annot.set(
                PDFName.of(llaveColor),
                pdfDoc.context.obj([rgbAGrisPdf(nums[0], nums[1], nums[2])])
              );
            } else if (nums.length === 4) {
              annot.set(
                PDFName.of(llaveColor),
                pdfDoc.context.obj([cmykAGrisPdf(nums[0], nums[1], nums[2], nums[3])])
              );
            }
          }
        }
      }
    }
  }

  // 2. Form XObjects (encabezados, sellos vectoriales, apariencias /AP) y Tiling Patterns
  for (const [ref, obj] of pdfDoc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const subtype = obj.dict.lookup(PDFName.of('Subtype'));
    const patternType = obj.dict.lookup(PDFName.of('PatternType'));
    const esFormOPattern =
      subtype === PDFName.of('Form') ||
      (patternType instanceof PDFNumber && patternType.asNumber() === 1);
    if (!esFormOPattern) continue;

    const mapaCsForm = obtenerMapaColorSpaceRecursos(
      pdfDoc,
      obj.dict.get(PDFName.of('Resources'))
    );
    procesarStreamPorRef(ref, mapaCsForm);
  }
}

function formatearNumeroPdf(valor: number): string {
  const redondeado = Math.round(valor * 10000) / 10000;
  return Object.is(redondeado, -0) ? '0' : String(redondeado);
}

/**
 * Normaliza geométricamente cualquier página PDF (escaneos a alta resolución,
 * recibos pequeños, páginas Oficio/A4/Legal o páginas con /Rotate 90/180/270)
 * para encajarla centrada y sin deformación dentro de una hoja uniforme exacta.
 * Conserva el 100% del texto vectorial, capas OCR, sellos y anotaciones.
 */
function normalizarPaginaATamanoUniforme(
  pdfDoc: PDFDocument,
  pagina: PDFPage,
  tamanoObjetivo: TamanoHojaUnificacionPdf = 'CARTA'
): void {
  const spec = DIMENSIONES_HOJA_PDF[tamanoObjetivo] || DIMENSIONES_HOJA_PDF.CARTA;
  const TW = spec.anchoPt;
  const TH = spec.altoPt;

  const media = pagina.getMediaBox();
  const crop = pagina.getCropBox();
  const cajaVisible = crop.width > 1 && crop.height > 1 ? crop : media;
  const vx = cajaVisible.x;
  const vy = cajaVisible.y;
  const vw = cajaVisible.width;
  const vh = cajaVisible.height;

  // Limpiar UserUnit atípicos de escáneres para garantizar escala física uniforme (1/72 in)
  pagina.node.delete(PDFName.of('UserUnit'));

  if (vw <= 1 || vh <= 1) {
    pagina.setRotation(degrees(0));
    pagina.setMediaBox(0, 0, TW, TH);
    pagina.node.delete(PDFName.of('CropBox'));
    pagina.node.delete(PDFName.of('BleedBox'));
    pagina.node.delete(PDFName.of('TrimBox'));
    pagina.node.delete(PDFName.of('ArtBox'));
    return;
  }

  const anguloOriginal = pagina.getRotation().angle || 0;
  const rot = (((Math.round(anguloOriginal / 90) * 90) % 360) + 360) % 360;
  const visW = rot === 90 || rot === 270 ? vh : vw;
  const visH = rot === 90 || rot === 270 ? vw : vh;

  const yaEsExacta =
    rot === 0 &&
    Math.abs(vx) < 0.5 &&
    Math.abs(vy) < 0.5 &&
    Math.abs(vw - TW) < 1.0 &&
    Math.abs(vh - TH) < 1.0;

  if (yaEsExacta) {
    pagina.setMediaBox(0, 0, TW, TH);
    pagina.node.delete(PDFName.of('CropBox'));
    pagina.node.delete(PDFName.of('BleedBox'));
    pagina.node.delete(PDFName.of('TrimBox'));
    pagina.node.delete(PDFName.of('ArtBox'));
    return;
  }

  // Escala proporcional sin deformar: reduce páginas gigantes y ajusta páginas menores
  // (con tope prudente 2.2x para no pixelar recortes diminutos como sellos sueltos)
  const escalaBruta = Math.min(TW / visW, TH / visH);
  const s = Math.min(escalaBruta, 2.2);
  const ox = (TW - visW * s) / 2;
  const oy = (TH - visH * s) / 2;

  let a = s;
  let b = 0;
  let c = 0;
  let d = s;
  let e = ox - s * vx;
  let f = oy - s * vy;

  if (rot === 90) {
    a = 0;
    b = -s;
    c = s;
    d = 0;
    e = ox - s * vy;
    f = oy + s * (vx + vw);
  } else if (rot === 180) {
    a = -s;
    b = 0;
    c = 0;
    d = -s;
    e = ox + s * (vx + vw);
    f = oy + s * (vy + vh);
  } else if (rot === 270) {
    a = 0;
    b = s;
    c = -s;
    d = 0;
    e = ox + s * (vy + vh);
    f = oy - s * vx;
  }

  // Envolver el contenido existente aplicando la matriz afín + recorte del área visible original
  if (pagina.node.Contents()) {
    pagina.node.normalize();
    const cmdInicio = `q ${formatearNumeroPdf(a)} ${formatearNumeroPdf(b)} ${formatearNumeroPdf(c)} ${formatearNumeroPdf(d)} ${formatearNumeroPdf(e)} ${formatearNumeroPdf(f)} cm ${formatearNumeroPdf(vx)} ${formatearNumeroPdf(vy)} ${formatearNumeroPdf(vw)} ${formatearNumeroPdf(vh)} re W n\n`;
    const cmdFin = '\nQ\n';
    const refInicio = pdfDoc.context.register(
      pdfDoc.context.flateStream(new TextEncoder().encode(cmdInicio))
    );
    const refFin = pdfDoc.context.register(
      pdfDoc.context.flateStream(new TextEncoder().encode(cmdFin))
    );
    pagina.node.wrapContentStreams(refInicio, refFin);
  }

  // Ajustar rectángulos de anotaciones/sellos si la página los contiene
  const annots = pagina.node.Annots();
  if (annots) {
    for (let i = 0; i < annots.size(); i++) {
      const annot = annots.lookup(i);
      if (!(annot instanceof PDFDict)) continue;
      const rectObj = annot.lookup(PDFName.of('Rect'));
      if (rectObj instanceof PDFArray && rectObj.size() >= 4) {
        const n0 = rectObj.lookup(0);
        const n1 = rectObj.lookup(1);
        const n2 = rectObj.lookup(2);
        const n3 = rectObj.lookup(3);
        if (
          n0 instanceof PDFNumber &&
          n1 instanceof PDFNumber &&
          n2 instanceof PDFNumber &&
          n3 instanceof PDFNumber
        ) {
          const x1 = n0.asNumber();
          const y1 = n1.asNumber();
          const x2 = n2.asNumber();
          const y2 = n3.asNumber();
          const tx1 = a * x1 + c * y1 + e;
          const ty1 = b * x1 + d * y1 + f;
          const tx2 = a * x2 + c * y2 + e;
          const ty2 = b * x2 + d * y2 + f;
          annot.set(
            PDFName.of('Rect'),
            pdfDoc.context.obj([
              Math.min(tx1, tx2),
              Math.min(ty1, ty2),
              Math.max(tx1, tx2),
              Math.max(ty1, ty2),
            ])
          );
        }
      }
    }
  }

  // Fijar orientación vertical estándar y tamaño de hoja uniforme exacto
  pagina.setRotation(degrees(0));
  pagina.setMediaBox(0, 0, TW, TH);
  pagina.node.delete(PDFName.of('CropBox'));
  pagina.node.delete(PDFName.of('BleedBox'));
  pagina.node.delete(PDFName.of('TrimBox'));
  pagina.node.delete(PDFName.of('ArtBox'));
}

/**
 * Une en estricto orden una colección de buffers PDF, unifica todas las páginas
 * a un único tamaño de hoja estándar (Carta por defecto) y aplica compresión
 * estructural y de escaneos optimizada para lectura humana y motores OCR.
 */
export async function unirYComprimirPdfsPdx(
  archivosEnOrden: { nombre: string; bytes: Uint8Array }[],
  nivelCompresion: NivelCompresionPdx = 'equilibrada',
  tamanoHoja: TamanoHojaUnificacionPdf = 'CARTA',
  escalaGrises: boolean = false
): Promise<Uint8Array> {
  if (archivosEnOrden.length === 0) {
    throw new Error('No hay archivos PDF para unir en el documento PDX.');
  }

  const pdfUnificado = await PDFDocument.create();

  for (const archivo of archivosEnOrden) {
    const docOrigen = await PDFDocument.load(archivo.bytes, {
      ignoreEncryption: true,
    });
    const indices = docOrigen.getPageIndices();
    if (indices.length > 0) {
      const paginasCopiadas = await pdfUnificado.copyPages(docOrigen, indices);
      for (const pagina of paginasCopiadas) {
        normalizarPaginaATamanoUniforme(pdfUnificado, pagina, tamanoHoja);
        pdfUnificado.addPage(pagina);
      }
    }
  }

  // Limpiar metadatos innecesarios para aligerar estructura
  pdfUnificado.setTitle('');
  pdfUnificado.setAuthor('');
  pdfUnificado.setSubject('');
  pdfUnificado.setCreator('');
  pdfUnificado.setProducer('');

  // Si está activo escala de grises, convertir vectores/colores nativos sin tocar fuentes ni OCR
  if (escalaGrises) {
    convertirVectoresYTextoAGrises(pdfUnificado);
  }

  // Optimizar imágenes escaneadas (y convertir imágenes a escala de grises si aplica) preservando nitidez OCR
  await optimizarImagenesEscaneadasEnPdf(pdfUnificado, nivelCompresion, escalaGrises);

  // Guardar activando Object Streams comprimidos (PDF 1.5+)
  return await pdfUnificado.save({
    useObjectStreams: true,
    addDefaultPage: false,
    objectsPerTick: 50,
  });
}
