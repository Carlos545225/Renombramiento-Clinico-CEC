/**
 * ============================================================================
 * VALIDADOR Y ORDENADOR PDE CON RIPS (numAutorizacion)
 * ============================================================================
 * Exclusivo para PDE cuando su check está activo durante el escaneo:
 * 1. Ubica el archivo RIPS_NIT_FCXXXXXX (.json / .txt) de la carpeta.
 * 2. Extrae los valores válidos del campo "numAutorizacion".
 * 3. Valida que el número de autorización aparezca en la factura PDF y en los
 *    soportes ADC_NIT_FCXXXXXX (o archivos PDE de la carpeta).
 * 4. Reordena los archivos del PDE colocando:
 *    - DE PRIMERO: todo soporte que sea Autorización (prioridad máxima los que
 *      coinciden exactamente con el numAutorizacion del RIPS).
 *    - EN MEDIO: otros soportes distintos a autorización, ADRES y cédula.
 *    - DE ÚLTIMO: soportes como ADRES y Cédula / documento de identidad.
 * 5. Registra novedades de auditoría si no coincide o no se encuentra.
 */

import { PDFDocument } from 'pdf-lib';
import type {
  CategoriaSoportePde,
  ItemFactura,
  NovedadArchivoCarpeta,
  ValidacionPdeRips,
} from '../types/clinical';
import { esCarpetaFactura } from './renameEngine';

export type ExtractorTextoPdfFn = (bytes: Uint8Array) => Promise<string>;
export type ExtractorTextoPorPaginasPdfFn = (bytes: Uint8Array) => Promise<string[]>;
export type LectorArchivosCarpetaFn = (
  item: ItemFactura,
  nombres: string[]
) => Promise<{ nombre: string; bytes: Uint8Array }[]>;
export type ClasificadorIaPdeFn = (
  nombreArchivo: string,
  textoPdf: string,
  numAutorizacionesRips: string[]
) => Promise<CategoriaSoportePde | null>;

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Normaliza texto extraído de PDF o nombres para búsquedas precisas:
 * elimina caracteres invisibles, tildes, unifica guiones Unicode y espacios.
 */
export function normalizarTextoBusqueda(texto: string): string {
  return (texto || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\r\n\t]+/g, ' ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

const VALORES_AUTORIZACION_VACIOS = new Set([
  '',
  '0',
  '00',
  '000',
  'NULL',
  'NONE',
  'NA',
  'N/A',
  'NO APLICA',
  'SIN AUTORIZACION',
  'NO',
  '-',
  '--',
]);

function limpiarValorAutorizacion(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  if (typeof valor !== 'string' && typeof valor !== 'number') return null;
  const limpio = normalizarTextoBusqueda(String(valor));
  if (!limpio || VALORES_AUTORIZACION_VACIOS.has(limpio)) return null;
  const soloAlnum = limpio.replace(/[^A-Z0-9]/g, '');
  if (soloAlnum.length < 2 || /^0+$/.test(soloAlnum)) return null;
  return limpio;
}

/**
 * Localiza el archivo RIPS_NIT_FCXXXXXX (.json o .txt) correspondiente a la factura.
 */
export function buscarArchivoRipsEnCarpeta(
  archivosEnCarpeta: string[],
  nit: string,
  codigoFactura: string,
  nombreCarpeta?: string
): string | undefined {
  if (!archivosEnCarpeta || archivosEnCarpeta.length === 0) return undefined;

  const nitLimpio = (nit || '').trim();
  const fcUpper = (codigoFactura || '').trim().toUpperCase();
  const candidatosRips = archivosEnCarpeta.filter((n) =>
    /^RIPS_.*\.(?:json|txt)$/i.test(normalizarTextoBusqueda(n))
  );
  if (candidatosRips.length === 0) return undefined;

  // 1. Coincidencia exacta RIPS_NIT_FCXXXXXX.json (o .txt)
  if (nitLimpio && fcUpper) {
    const rxExacto = new RegExp(
      `^RIPS_${escaparRegex(nitLimpio)}_${escaparRegex(fcUpper)}\\.(?:json|txt)$`,
      'i'
    );
    const exacto = candidatosRips.find((n) =>
      rxExacto.test(normalizarTextoBusqueda(n))
    );
    if (exacto) return exacto;
  }

  // 2. Coincidencia RIPS_...FCXXXXXX...(.json/.txt)
  if (fcUpper) {
    const rxConFc = new RegExp(
      `^RIPS_.*(?:^|[^A-Z0-9])${escaparRegex(fcUpper)}(?:$|[^A-Z0-9]).*\\.(?:json|txt)$`,
      'i'
    );
    const porFc = candidatosRips.find((n) =>
      rxConFc.test(normalizarTextoBusqueda(n))
    );
    if (porFc) return porFc;
  }

  // 3. Si es una subcarpeta dedicada de factura (FCXXXXXX), aceptar el único/primer RIPS_*.json
  if (nombreCarpeta && esCarpetaFactura(nombreCarpeta)) {
    const soloJson = candidatosRips.find((n) => /\.json$/i.test(n.trim()));
    return soloJson || candidatosRips[0];
  }

  return undefined;
}

/**
 * Extrae todos los valores únicos y válidos del campo "numAutorizacion" de un RIPS
 * (JSON Resolución 2275 o texto JSON-like).
 */
export function extraerNumAutorizacionesDeRips(contenidoRaw: string): string[] {
  const limpio = (contenidoRaw || '').replace(/^\uFEFF/, '').trim();
  if (!limpio) return [];

  const encontrados: string[] = [];
  const vistos = new Set<string>();

  const registrar = (valor: unknown) => {
    const normalizado = limpiarValorAutorizacion(valor);
    if (normalizado && !vistos.has(normalizado)) {
      vistos.add(normalizado);
      encontrados.push(normalizado);
    }
  };

  try {
    const parsed: unknown = JSON.parse(limpio);
    const recorrer = (nodo: unknown) => {
      if (!nodo || typeof nodo !== 'object') return;
      if (Array.isArray(nodo)) {
        for (const el of nodo) recorrer(el);
        return;
      }
      const obj = nodo as Record<string, unknown>;
      for (const [clave, valor] of Object.entries(obj)) {
        if (clave.trim().toLowerCase() === 'numautorizacion') {
          registrar(valor);
        } else if (valor && typeof valor === 'object') {
          recorrer(valor);
        }
      }
    };
    recorrer(parsed);
  } catch {
    // Respaldo regex si el archivo no es JSON estricto
    const rxStr = /"numAutorizacion"\s*:\s*"([^"]+)"/gi;
    let m: RegExpExecArray | null;
    while ((m = rxStr.exec(limpio)) !== null) {
      registrar(m[1]);
    }
    const rxNum = /"numAutorizacion"\s*:\s*(\d{2,})/gi;
    while ((m = rxNum.exec(limpio)) !== null) {
      registrar(m[1]);
    }
  }

  return encontrados;
}

/**
 * Verifica con precisión (respetando límites alfanuméricos) si el texto de un PDF
 * contiene alguno de los números de autorización del RIPS.
 */
export function textoContieneAutorizacion(
  textoPdf: string,
  numAutorizaciones: string[]
): string | null {
  if (!textoPdf || !numAutorizaciones || numAutorizaciones.length === 0) {
    return null;
  }

  const textoNorm = normalizarTextoBusqueda(textoPdf);
  if (!textoNorm) return null;

  for (const auth of numAutorizaciones) {
    const authNorm = normalizarTextoBusqueda(auth);
    if (!authNorm) continue;

    // 1. Coincidencia exacta con fronteras no alfanuméricas
    const rxExacta = new RegExp(
      `(?:^|[^A-Z0-9])${escaparRegex(authNorm)}(?:$|[^A-Z0-9])`
    );
    if (rxExacta.test(textoNorm)) {
      return auth;
    }

    // 2. Si el código tiene guiones o espacios internos (ej. AUT-12345), permitir
    // equivalencia entre guion, espacio o compacto manteniendo fronteras estrictas
    const partes = authNorm.split(/[\s-]+/).filter(Boolean);
    if (partes.length > 1) {
      const patronFlexible = partes.map(escaparRegex).join('[\\s-]?');
      const rxFlex = new RegExp(
        `(?:^|[^A-Z0-9])${patronFlexible}(?:$|[^A-Z0-9])`
      );
      if (rxFlex.test(textoNorm)) {
        return auth;
      }
    }
  }

  return null;
}

/**
 * Clasifica un soporte PDF del PDE según su texto extraído:
 * 1. AUTORIZACION_RIPS: contiene exactamente el numAutorizacion del RIPS (máxima prioridad).
 * 2. AUTORIZACION: documento de autorización de servicios médicos (va de primero junto a 1).
 * 3. ADRES: certificado/consulta ADRES o BDUA (va de último).
 * 4. CEDULA: cédula de ciudadanía / documento de identidad (va de último).
 * 5. OTRO: demás soportes (quedan en medio).
 */
export function clasificarSoportePdePorTexto(
  textoPdf: string,
  numAutorizacionesRips: string[]
): CategoriaSoportePde {
  if (textoContieneAutorizacion(textoPdf, numAutorizacionesRips)) {
    return 'AUTORIZACION_RIPS';
  }

  const norm = normalizarTextoBusqueda(textoPdf);
  if (!norm) return 'OTRO';

  // Detectar soportes de ADRES (BDUA / consulta de afiliados) tolerando ruido OCR
  const esAdres =
    /\bADRES\b/.test(norm) ||
    /\bBDUA\b/.test(norm) ||
    /BASE DE DATOS UNICA DE AFILIADOS/.test(norm) ||
    /ADMINISTRADORA DE LOS RECURSOS/.test(norm) ||
    (/CONSULTA DE AFILIADOS/.test(norm) && /REGIMEN|ENTIDAD|AFILIACION|ESTADO/.test(norm)) ||
    (/SEGURIDAD SOCIAL EN SALUD/.test(norm) &&
      /ESTADO\s*(?:DE\s*)?AFILIACION|REGIMEN\s*(?:SUBSIDIADO|CONTRIBUTIVO)/.test(norm));

  // Detectar Cédula, Tarjeta de Identidad, Registro Civil y documentos de identidad (tolerante a ruido OCR)
  const indicadoresIdFuerte =
    /IDENTIFICACION\s*PERSONAL/.test(norm) ||
    /INDICE\s*(?:DERECHO|IZQUIERDO)/.test(norm) ||
    /REGISTRADURIA\s*NACIONAL/.test(norm) ||
    /REGISTRADOR\s*NACIO/.test(norm) ||
    /REGISTRADORNACIO/.test(norm) ||
    /REGISTRO\s*CIVIL(?:\s*DE\s*NACIMIENTO)?/.test(norm) ||
    /INDICATIVO\s*SERIAL/.test(norm) ||
    /TARJETA\s*DE\s*IDENTIDAD/.test(norm) ||
    /CEDULA\s*DE\s*EXTRANJERIA/.test(norm) ||
    /PERMISO\s*POR\s*PROTECCION\s*TEMPORAL/.test(norm);

  let puntosDocumentoIdentidad = 0;
  if (/FECHA\s*DE\s*NACIMIENTO/.test(norm)) puntosDocumentoIdentidad++;
  if (/LUGAR\s*(?:DE|PE)\s*NACIMIENTO/.test(norm)) puntosDocumentoIdentidad++;
  if (/ESTATURA/.test(norm)) puntosDocumentoIdentidad++;
  if (/G\.?\s*S\.?\s*RH/.test(norm)) puntosDocumentoIdentidad++;
  if (/FECHA\s*(?:Y\s*LUGAR\s*DE\s*)?EXPEDICION|FECHA\s*Y\s*EXPEDICION/.test(norm)) {
    puntosDocumentoIdentidad++;
  }
  if (/REPUBLICA.{0,8}COLOMBIA/.test(norm)) puntosDocumentoIdentidad++;
  if (/CEDULA\s*(?:DE|OE|PE)\s*CIUDADAN|\bCIUDADAN(?:IA|A)\b/.test(norm)) {
    puntosDocumentoIdentidad++;
  }
  if (/\bNUIP\b/.test(norm)) puntosDocumentoIdentidad++;

  const esCedulaORegistro =
    !esAdres && (indicadoresIdFuerte || puntosDocumentoIdentidad >= 3);

  // Detectar documentos de Autorización de servicios (para asegurar "todo lo que sea autorización de primero")
  const esAutorizacion =
    !esAdres &&
    !esCedulaORegistro &&
    (/AUTORIZACION DE SERVICIOS/.test(norm) ||
      /ORDEN DE AUTORIZACION/.test(norm) ||
      /VOLANTE DE AUTORIZACION/.test(norm) ||
      /AUTORIZACION MEDICA/.test(norm) ||
      /AUTORIZACION DE PROCEDIMIENTOS/.test(norm) ||
      /AUTORIZACION NO\.?\s*[:#-]?\s*[A-Z0-9]/.test(norm) ||
      /N(?:U|O|°|º)?\.?\s*(?:DE\s+)?AUTORIZACION\s*[:#-]/.test(norm));

  if (esAutorizacion) {
    return 'AUTORIZACION';
  }

  if (esAdres) {
    return 'ADRES';
  }

  if (esCedulaORegistro) {
    return 'CEDULA';
  }

  return 'OTRO';
}

const PRIORIDAD_CATEGORIA_PDE: Record<CategoriaSoportePde, number> = {
  AUTORIZACION_RIPS: 0,
  AUTORIZACION: 1,
  OTRO: 2,
  ADRES: 3,
  CEDULA: 4,
};

/**
 * Reordena los archivos del PDE colocando toda Autorización de primero
 * (empezando por la que coincide con el numAutorizacion del RIPS) y dejando
 * ADRES y Cédula de último, preservando el orden relativo dentro de cada grupo.
 */
export function ordenarArchivosPdePorContenido(
  archivosPde: string[],
  textosPorArchivo: Record<string, string>,
  numAutorizacionesRips: string[]
): {
  archivosOrdenados: string[];
  clasificacionPorArchivo: Record<string, CategoriaSoportePde>;
  archivosAutorizacion: string[];
  archivosSoporteFinal: string[];
  algunoCoincideConRips: boolean;
} {
  const clasificacionPorArchivo: Record<string, CategoriaSoportePde> = {};
  const indexados = archivosPde.map((nombre, idx) => {
    const texto = textosPorArchivo[nombre] || '';
    const categoria = clasificarSoportePdePorTexto(texto, numAutorizacionesRips);
    clasificacionPorArchivo[nombre] = categoria;
    return { nombre, idx, categoria };
  });

  indexados.sort((a, b) => {
    const pa = PRIORIDAD_CATEGORIA_PDE[a.categoria];
    const pb = PRIORIDAD_CATEGORIA_PDE[b.categoria];
    if (pa !== pb) return pa - pb;
    return a.idx - b.idx;
  });

  const archivosOrdenados = indexados.map((x) => x.nombre);
  const archivosAutorizacion = indexados
    .filter(
      (x) =>
        x.categoria === 'AUTORIZACION_RIPS' || x.categoria === 'AUTORIZACION'
    )
    .map((x) => x.nombre);
  const archivosSoporteFinal = indexados
    .filter((x) => x.categoria === 'ADRES' || x.categoria === 'CEDULA')
    .map((x) => x.nombre);
  const algunoCoincideConRips = indexados.some(
    (x) => x.categoria === 'AUTORIZACION_RIPS'
  );

  return {
    archivosOrdenados,
    clasificacionPorArchivo,
    archivosAutorizacion,
    archivosSoporteFinal,
    algunoCoincideConRips,
  };
}

/**
 * Ejecuta la validación completa RIPS + Factura + ADC para una factura en modo PDE.
 * Solo debe invocarse cuando el check de PDE esté activo durante el escaneo.
 */
export async function validarYOrdenarPdeConRips(
  item: ItemFactura,
  nit: string,
  lectorArchivos: LectorArchivosCarpetaFn,
  extractorTextoPdf: ExtractorTextoPdfFn,
  clasificadorIaFallback?: ClasificadorIaPdeFn
): Promise<{
  archivosPdeOrdenados: string[];
  validacionPdeRips: ValidacionPdeRips;
}> {
  const archivosPde = item.archivosPdeOrdenados || [];
  const archivosEnCarpeta = item.archivosEnCarpeta || [];
  const novedades: NovedadArchivoCarpeta[] = [];

  const archivoRips = buscarArchivoRipsEnCarpeta(
    archivosEnCarpeta,
    nit,
    item.codigoFactura,
    item.nombreCarpeta
  );

  // Construir lista mínima de archivos a leer en una sola llamada por carpeta
  const nombresALeer: string[] = [];
  if (archivoRips) nombresALeer.push(archivoRips);
  if (item.archivoPdfOriginal) nombresALeer.push(item.archivoPdfOriginal);
  for (const adc of archivosPde) {
    if (!nombresALeer.includes(adc)) nombresALeer.push(adc);
  }

  let archivosLeidos: { nombre: string; bytes: Uint8Array }[] = [];
  try {
    archivosLeidos = await lectorArchivos(item, nombresALeer);
  } catch (err) {
    novedades.push({
      archivo: archivoRips || item.nombrePdeObjetivo,
      tipo: 'VALIDACION_PDE_RIPS',
      detalle: `No se pudieron leer los archivos para validar RIPS/PDE: ${
        err instanceof Error ? err.message : String(err)
      }`,
    });
    return {
      archivosPdeOrdenados: archivosPde,
      validacionPdeRips: {
        ejecutada: true,
        archivoRips,
        numAutorizacionesRips: [],
        encontradaEnFactura: false,
        archivosAutorizacion: [],
        archivosSoporteFinal: [],
        clasificacionPorArchivo: {},
        novedades,
      },
    };
  }

  const mapaBytes = new Map<string, Uint8Array>();
  for (const f of archivosLeidos) {
    mapaBytes.set(f.nombre, f.bytes);
  }

  // 1. Leer numAutorizacion desde RIPS_NIT_FCXXXXXX
  let numAutorizacionesRips: string[] = [];
  if (!archivoRips) {
    novedades.push({
      archivo: `RIPS_${(nit || '').trim()}_${item.codigoFactura}.json`,
      tipo: 'VALIDACION_PDE_RIPS',
      detalle: `No se encontró el archivo RIPS para validar numAutorizacion en PDE (${item.codigoFactura}).`,
    });
  } else {
    const bytesRips = mapaBytes.get(archivoRips);
    if (bytesRips) {
      const textoRips = new TextDecoder('utf-8').decode(bytesRips);
      numAutorizacionesRips = extraerNumAutorizacionesDeRips(textoRips);
    }
    if (numAutorizacionesRips.length === 0) {
      novedades.push({
        archivo: archivoRips,
        tipo: 'VALIDACION_PDE_RIPS',
        detalle: `El archivo ${archivoRips} no contiene un valor válido en el campo "numAutorizacion".`,
      });
    }
  }

  const extraerTexto: ExtractorTextoPdfFn = extractorTextoPdf;

  // 2. Validar numAutorizacion en el PDF de la factura
  let encontradaEnFactura = false;
  if (item.archivoPdfOriginal && numAutorizacionesRips.length > 0) {
    const bytesFactura = mapaBytes.get(item.archivoPdfOriginal);
    if (bytesFactura) {
      try {
        const textoFactura = await extraerTexto(bytesFactura);
        encontradaEnFactura = Boolean(
          textoContieneAutorizacion(textoFactura, numAutorizacionesRips)
        );
      } catch {
        encontradaEnFactura = false;
      }
    }
    if (!encontradaEnFactura) {
      novedades.push({
        archivo: item.archivoPdfOriginal,
        tipo: 'VALIDACION_PDE_RIPS',
        detalle: `La factura no contiene el numAutorizacion del RIPS (${numAutorizacionesRips.join(', ')}).`,
      });
    }
  }

  // 3. Extraer texto de todos los ADC_NIT_FCXXXXXX (archivos PDE) y reordenar
  const textosPorArchivo: Record<string, string> = {};
  for (const adc of archivosPde) {
    const bytesAdc = mapaBytes.get(adc);
    if (!bytesAdc) continue;
    try {
      textosPorArchivo[adc] = await extraerTexto(bytesAdc);
    } catch {
      textosPorArchivo[adc] = '';
    }
  }

  let ordenResultado = ordenarArchivosPdePorContenido(
    archivosPde,
    textosPorArchivo,
    numAutorizacionesRips
  );

  // Si la IA local (Ollama) está activa, apoyar únicamente los archivos ambiguos ('OTRO')
  if (clasificadorIaFallback && archivosPde.length > 0) {
    let huboRefinamientoIa = false;
    const clasificacionRefinada: Record<string, CategoriaSoportePde> = {
      ...ordenResultado.clasificacionPorArchivo,
    };

    for (const adc of archivosPde) {
      if (clasificacionRefinada[adc] !== 'OTRO') continue;
      const texto = textosPorArchivo[adc] || '';
      if (texto.trim().length < 10) continue;
      try {
        const catIa = await clasificadorIaFallback(adc, texto, numAutorizacionesRips);
        if (catIa && catIa !== 'OTRO') {
          clasificacionRefinada[adc] = catIa;
          huboRefinamientoIa = true;
        }
      } catch {
        // Ignorar fallos puntuales de IA local y mantener clasificación determinista
      }
    }

    if (huboRefinamientoIa) {
      const reordenados = archivosPde
        .map((nombre, idx) => ({
          nombre,
          idx,
          categoria: clasificacionRefinada[nombre] || 'OTRO',
        }))
        .sort((a, b) => {
          const pa = PRIORIDAD_CATEGORIA_PDE[a.categoria];
          const pb = PRIORIDAD_CATEGORIA_PDE[b.categoria];
          if (pa !== pb) return pa - pb;
          return a.idx - b.idx;
        });

      ordenResultado = {
        archivosOrdenados: reordenados.map((x) => x.nombre),
        clasificacionPorArchivo: clasificacionRefinada,
        archivosAutorizacion: reordenados
          .filter(
            (x) =>
              x.categoria === 'AUTORIZACION_RIPS' || x.categoria === 'AUTORIZACION'
          )
          .map((x) => x.nombre),
        archivosSoporteFinal: reordenados
          .filter((x) => x.categoria === 'ADRES' || x.categoria === 'CEDULA')
          .map((x) => x.nombre),
        algunoCoincideConRips: reordenados.some(
          (x) => x.categoria === 'AUTORIZACION_RIPS'
        ),
      };
    }
  }

  if (
    archivosPde.length > 0 &&
    numAutorizacionesRips.length > 0 &&
    !ordenResultado.algunoCoincideConRips
  ) {
    novedades.push({
      archivo: item.nombrePdeObjetivo,
      tipo: 'VALIDACION_PDE_RIPS',
      detalle: `Ningún soporte ADC del PDE contiene el numAutorizacion del RIPS (${numAutorizacionesRips.join(', ')}).`,
    });
  }

  return {
    archivosPdeOrdenados: ordenResultado.archivosOrdenados,
    validacionPdeRips: {
      ejecutada: true,
      archivoRips,
      numAutorizacionesRips,
      encontradaEnFactura,
      archivosAutorizacion: ordenResultado.archivosAutorizacion,
      archivosSoporteFinal: ordenResultado.archivosSoporteFinal,
      clasificacionPorArchivo: ordenResultado.clasificacionPorArchivo,
      novedades,
    },
  };
}

/**
 * Reordena TODAS LAS PÁGINAS INDIVIDUALES del PDF PDE consolidado final:
 * - Páginas de Autorización (primero las que contienen numAutorizacion del RIPS) -> DE PRIMERO
 * - Demás páginas de soportes -> EN MEDIO (preservando orden relativo)
 * - Páginas de ADRES, Cédula, Tarjeta de Identidad y Registro Civil -> SIEMPRE DE ÚLTIMO
 *
 * Esto resuelve también los ADC multipágina donde venían mezclados soportes con
 * cédula, registro civil o ADRES en páginas internas del mismo archivo.
 */
export async function reordenarPaginasPdfPde(
  pdfBytes: Uint8Array,
  numAutorizacionesRips: string[],
  extractorPorPaginas: ExtractorTextoPorPaginasPdfFn,
  clasificadorIaFallback?: ClasificadorIaPdeFn
): Promise<{
  bytes: Uint8Array;
  ordenPaginas: number[];
  categoriasPorPagina: CategoriaSoportePde[];
  reordenado: boolean;
}> {
  if (!pdfBytes || pdfBytes.byteLength < 64) {
    return {
      bytes: pdfBytes,
      ordenPaginas: [],
      categoriasPorPagina: [],
      reordenado: false,
    };
  }

  const textosPaginas = await extractorPorPaginas(pdfBytes);
  if (textosPaginas.length <= 1) {
    return {
      bytes: pdfBytes,
      ordenPaginas: textosPaginas.map((_, idx) => idx),
      categoriasPorPagina: textosPaginas.map((t) =>
        clasificarSoportePdePorTexto(t, numAutorizacionesRips)
      ),
      reordenado: false,
    };
  }

  const categorias: CategoriaSoportePde[] = [];
  for (let i = 0; i < textosPaginas.length; i++) {
    const txt = textosPaginas[i] || '';
    let cat = clasificarSoportePdePorTexto(txt, numAutorizacionesRips);
    if (cat === 'OTRO' && clasificadorIaFallback && txt.trim().length >= 10) {
      try {
        const catIa = await clasificadorIaFallback(
          `pagina_${i + 1}.pdf`,
          txt,
          numAutorizacionesRips
        );
        if (catIa && catIa !== 'OTRO') {
          cat = catIa;
        }
      } catch {
        // Mantener clasificación determinista si Ollama falla
      }
    }
    categorias.push(cat);
  }

  const ordenPaginas = categorias
    .map((cat, idx) => ({ cat, idx }))
    .sort((a, b) => {
      const pa = PRIORIDAD_CATEGORIA_PDE[a.cat];
      const pb = PRIORIDAD_CATEGORIA_PDE[b.cat];
      if (pa !== pb) return pa - pb;
      return a.idx - b.idx;
    })
    .map((x) => x.idx);

  const cambioOrden = ordenPaginas.some((origIdx, nuevaPos) => origIdx !== nuevaPos);
  if (!cambioOrden) {
    return {
      bytes: pdfBytes,
      ordenPaginas,
      categoriasPorPagina: categorias,
      reordenado: false,
    };
  }

  const srcDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const totalReal = srcDoc.getPageCount();
  if (totalReal !== ordenPaginas.length) {
    return {
      bytes: pdfBytes,
      ordenPaginas: Array.from({ length: totalReal }, (_, i) => i),
      categoriasPorPagina: categorias,
      reordenado: false,
    };
  }

  const outDoc = await PDFDocument.create();
  const paginasCopiadas = await outDoc.copyPages(srcDoc, ordenPaginas);
  for (const pagina of paginasCopiadas) {
    outDoc.addPage(pagina);
  }
  const bytesReordenados = await outDoc.save({ useObjectStreams: true });

  return {
    bytes: new Uint8Array(bytesReordenados),
    ordenPaginas,
    categoriasPorPagina: ordenPaginas.map((idx) => categorias[idx]),
    reordenado: true,
  };
}
