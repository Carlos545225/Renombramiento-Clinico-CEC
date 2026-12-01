/**
 * ============================================================================
 * MOTOR DE RENOMBRAMIENTO: REGLAS Y TRANSFORMACIONES CLÍNICAS
 * ============================================================================
 * Contiene la lógica pura de procesamiento de nombres, validación estricta de
 * facturas FCXXXXXX y sus archivos exactos FCXXXXXX.pdf, interpolación de
 * máscaras y cálculos estadísticos de auditoría.
 */

import type { ItemFactura, ModoRenombradoXml, ResumenSesion } from '../types/clinical';

/**
 * Patrón estricto de código de factura clínica: FC seguido de dígitos (ej: FC729401)
 */
export const PATRON_FACTURA_FC = /^FC\d+$/i;

/**
 * Extrae un código FCXXXXXX válido del nombre de una carpeta (ej: "FC729401" o "Carpeta_FC729401")
 * sin confundirlo con palabras comunes que inicien por FC.
 */
export const REGEX_BUSCADOR_FC = /(?:^|[\s_-])(FC\d+)(?:$|[\s_-])/i;

/**
 * Evalúa estrictamente si un archivo tiene exactamente el nombre FCXXXXXX.pdf o FEV_FCXXXXXX.pdf
 * (Ignora soportes como HC_FC729401.pdf, Autorizacion.pdf, Epicrisis.pdf, etc.)
 */
export const REGEX_PDF_EXACTO_FC = /^(?:FEV_)?(FC\d+)\.pdf$/i;

/**
 * Evalúa si una carpeta coincide con el código de factura FCXXXXXX
 */
export function esCarpetaFactura(nombre: string): boolean {
  if (!nombre) return false;
  return PATRON_FACTURA_FC.test(nombre.trim()) || REGEX_BUSCADOR_FC.test(nombre.trim());
}

/**
 * Extrae el código de factura FCXXXXXX del nombre de una carpeta
 */
export function extraerCodigoFactura(texto: string): string | null {
  if (!texto) return null;
  const limpio = texto.trim();
  if (PATRON_FACTURA_FC.test(limpio)) {
    return limpio.toUpperCase();
  }
  const match = limpio.match(REGEX_BUSCADOR_FC);
  return match ? match[1].toUpperCase() : null;
}

export function normalizarNombrePdfComparacion(nombre: string): string {
  return (nombre || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\t]+/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s+\.pdf$/i, '.pdf')
    .toUpperCase();
}

/**
 * Si el archivo se llama exactamente FCXXXXXX.pdf, devuelve su código FCXXXXXX;
 * si es cualquier otro PDF (soportes, historias, anexos), devuelve null.
 */
export function extraerCodigoDePdfExacto(nombreArchivo: string): string | null {
  if (!nombreArchivo) return null;
  const match = normalizarNombrePdfComparacion(nombreArchivo).match(REGEX_PDF_EXACTO_FC);
  return match ? match[1].toUpperCase() : null;
}

/**
 * Verifica estrictamente si un archivo corresponde a FCXXXXXX.pdf
 */
export function esArchivoPdfFactura(nombreArchivo: string): boolean {
  return extraerCodigoDePdfExacto(nombreArchivo) !== null;
}

/**
 * Busca dentro de una carpeta de factura (ej. carpeta FC729401) ÚNICAMENTE el PDF
 * de la factura (FC729401.pdf), nunca el primer PDF que encuentre ni otros soportes.
 * Si FC729401.pdf ya fue renombrado previamente con alguno de los prefijos válidos
 * (ej. FVS_NIT_FC729401.pdf o FEV_NIT_FC729401.pdf), también lo identifica con exactitud.
 */
export function buscarNombrePdfFacturaEnCarpeta(
  nombresArchivos: string[],
  codigoFactura: string,
  prefijosDisponibles: string[],
  nit: string,
  mascara: string,
  prefijoActivo: string = 'FVS',
  archivosReservadosSoportes: string[] = []
): string | null {
  const objetivoOriginal = normalizarNombrePdfComparacion(`${codigoFactura.trim()}.PDF`);

  // 1. Prioridad absoluta: archivo exacto FCXXXXXX.pdf
  const exactoOriginal = nombresArchivos.find(
    (nombre) => normalizarNombrePdfComparacion(nombre) === objetivoOriginal
  );
  if (exactoOriginal) {
    return exactoOriginal;
  }

  const reservadosUpper = new Set(
    archivosReservadosSoportes.filter(Boolean).map((n) => normalizarNombrePdfComparacion(n))
  );

  // 2. Prioridad al prefijo activo y prefijos de factura reglamentarios (FVS, FEV, FEV_FC),
  // evitando tomar como factura un soporte parametrizado en PDX/PDE/CRC (ej. ADC_NIT_FCXXXXXX.pdf).
  const ordenPrefijos = Array.from(
    new Set([prefijoActivo, 'FVS', 'FEV', 'FEV_FC', ...prefijosDisponibles])
  );

  for (const pref of ordenPrefijos) {
    const candidatoUpper = normalizarNombrePdfComparacion(
      construirNuevoNombreFactura(pref, nit, codigoFactura, mascara)
    );
    const esPrefijoFacturaBase =
      pref.trim().toUpperCase() === prefijoActivo.trim().toUpperCase() ||
      pref.trim().toUpperCase() === 'FVS' ||
      pref.trim().toUpperCase() === 'FEV' ||
      pref.trim().toUpperCase() === 'FEV_FC';

    const coincidencia = nombresArchivos.find((nombre) => {
      const up = normalizarNombrePdfComparacion(nombre);
      if (up !== candidatoUpper) return false;
      if (!esPrefijoFacturaBase && reservadosUpper.has(up)) return false;
      return true;
    });

    if (coincidencia) {
      return coincidencia;
    }
  }

  return null;
}

/**
 * Genera el nuevo nombre de factura según la regla parametrizada:
 * Por ejemplo: "{PREFIJO}_{NIT}_{FACTURA}.pdf" -> "FVS_900123456-1_FC729401.pdf"
 */
export function construirNuevoNombreFactura(
  prefijo: string,
  nit: string,
  codigoFactura: string,
  mascara: string = '{PREFIJO}_{NIT}_{FACTURA}.pdf'
): string {
  const nitLimpio = (nit || '').trim();
  const prefijoLimpio = (prefijo || 'FVS').trim().toUpperCase();
  const facturaLimpia = (codigoFactura || '').trim().toUpperCase();

  if (prefijoLimpio === 'FEV_FC' || prefijoLimpio === 'FEV_FCXXXXXX') {
    return `FEV_${facturaLimpia}.pdf`;
  }

  let resultado = mascara
    .replace(/\{PREFIJO\}/gi, prefijoLimpio)
    .replace(/\{NIT\}/gi, nitLimpio)
    .replace(/\{FACTURA\}/gi, facturaLimpia);

  if (!resultado.toLowerCase().endsWith('.pdf')) {
    resultado += '.pdf';
  }

  return resultado;
}

/**
 * Genera el nombre reglamentario del anexo LDP al copiarse en cada carpeta:
 * Formato estricto: LDP_{NIT}_{FACTURA}.pdf (ej: LDP_900543210-9_FC729401.pdf)
 */
export function construirNombreLdp(nit: string, codigoFactura: string): string {
  const nitLimpio = (nit || '').trim();
  const facturaLimpia = (codigoFactura || '').trim().toUpperCase();
  return `LDP_${nitLimpio}_${facturaLimpia}.pdf`;
}

/**
 * Verifica si un archivo tiene extensión .xml
 */
export function esArchivoXml(nombreArchivo: string): boolean {
  return Boolean(nombreArchivo && nombreArchivo.trim().toLowerCase().endsWith('.xml'));
}

/**
 * Extrae un código FCXXXXXX contenido en el nombre de un archivo .xml suelto
 * (ej: "FC729401.xml", "XML_830510991_FC729401.xml", "FEV_830510991_FC729401.xml")
 */
export function extraerCodigoFacturaDeXml(nombreArchivo: string): string | null {
  if (!esArchivoXml(nombreArchivo)) return null;
  const sinExt = nombreArchivo.trim().slice(0, -4);
  if (PATRON_FACTURA_FC.test(sinExt)) {
    return sinExt.toUpperCase();
  }
  const match = sinExt.match(/(?:^|[^A-Z0-9])(FC\d+)(?:$|[^A-Z0-9])/i);
  return match ? match[1].toUpperCase() : null;
}

/**
 * Genera el nuevo nombre del archivo .xml según las dos opciones disponibles:
 * - 'FC'         -> FCXXXXXX.xml
 * - 'XML_NIT_FC' -> XML_{NIT}_FCXXXXXX.xml
 */
export function construirNuevoNombreXml(
  modoXml: ModoRenombradoXml,
  nit: string,
  codigoFactura: string,
  indiceExtra: number = 0
): string {
  const nitLimpio = (nit || '').trim();
  const facturaLimpia = (codigoFactura || '').trim().toUpperCase();
  const base =
    modoXml === 'XML_NIT_FC'
      ? `XML_${nitLimpio}_${facturaLimpia}`
      : facturaLimpia;
  const sufijo = indiceExtra > 0 ? `_${indiceExtra + 1}` : '';
  return `${base}${sufijo}.xml`;
}

/**
 * Planifica el renombrado seguro de todos los archivos .xml de una carpeta FCXXXXXX.
 * Si un .xml ya coincide con el nombre objetivo principal, mantiene ese lugar primero
 * para evitar colisiones si hubiera más de un .xml en la misma subcarpeta.
 */
export function planificarRenombradoXmlEnCarpeta(
  archivosXml: string[],
  modoXml: ModoRenombradoXml,
  nit: string,
  codigoFactura: string
): { origen: string; destino: string }[] {
  const limpios = (archivosXml || []).filter(esArchivoXml);
  if (limpios.length === 0) return [];

  const objetivoPrincipalUpper = construirNuevoNombreXml(
    modoXml,
    nit,
    codigoFactura,
    0
  ).toUpperCase();

  const ordenados = [...limpios].sort((a, b) => {
    const aEsPrincipal = a.trim().toUpperCase() === objetivoPrincipalUpper ? 0 : 1;
    const bEsPrincipal = b.trim().toUpperCase() === objetivoPrincipalUpper ? 0 : 1;
    if (aEsPrincipal !== bEsPrincipal) return aEsPrincipal - bEsPrincipal;
    return a.localeCompare(b, 'es', { numeric: true });
  });

  return ordenados.map((origen, idx) => ({
    origen,
    destino: construirNuevoNombreXml(modoXml, nit, codigoFactura, idx),
  }));
}

/**
 * Determina si el archivo ya posee el formato de nombre final
 */
export function yaTieneNombreFinal(nombreActual: string, nombreProyectado: string): boolean {
  return nombreActual.trim().toLowerCase() === nombreProyectado.trim().toLowerCase();
}

/**
 * Formatea tamaños en bytes a unidades legibles (KB, MB)
 */
export function formatearBytes(bytes: number = 0): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

/**
 * Obtiene la hora actual formateada para logs en formato HH:mm:ss
 */
export function obtenerTimestampLog(): string {
  const ahora = new Date();
  return ahora.toTimeString().split(' ')[0];
}

/**
 * Calcula los totales de la sesión actual
 */
export function calcularResumenSesion(items: ItemFactura[]): ResumenSesion {
  return {
    totalDetectadas: items.length,
    pendientes: items.filter((i) => i.estado === 'PENDIENTE').length,
    exitosas: items.filter((i) => i.estado === 'EXITOSO').length,
    omitidas: items.filter((i) => i.estado === 'OMITIDO').length,
    errores: items.filter((i) => i.estado === 'ERROR').length,
    fomagInsertados: items.filter((i) => i.fomagCopiado).length,
    xmlRenombrados: items.filter((i) => i.xmlRenombrado).length,
    pdxGenerados: items.filter((i) => i.pdxUnido).length,
    pdeGenerados: items.filter((i) => i.pdeUnido).length,
    crcGenerados: items.filter((i) => i.crcUnido).length,
    opfGenerados: items.filter((i) => i.opfUnido).length,
  };
}
