/**
 * ============================================================================
 * AUDITORÍA DE ARCHIVOS SUELTOS, PENDIENTES Y ESTRUCTURA REGLAMENTARIA
 * ============================================================================
 * Verifica en cada carpeta de factura (excluyendo siempre .xml, .json y .txt):
 * 1. Que ningún archivo parametrizado (PDX, PDE, CRC, OPF o LDP) haya quedado
 *    suelto o pendiente de procesar.
 * 2. Que absolutamente todos los archivos de la carpeta cumplan la estructura:
 *      - SIGLA_NIT_FACTURA.ext   (ej. FVS_900543210-9_FC729401.pdf)
 *      - SIGLA_FACTURA.ext       (ej. FEV_FC729401.pdf)
 */

import type {
  ItemFactura,
  NovedadArchivoCarpeta,
  TipoConsolidadoClinico,
} from '../types/clinical';
import {
  construirNombreLdp,
  esArchivoXml,
  esCarpetaFactura,
} from './renameEngine';
import { obtenerOrdenSufijoPdx } from './pdxEngine';

export interface OpcionesAuditoriaCarpeta {
  nit: string;
  prefijo: string;
  listaNombresPdx: string[];
  listaNombresPde: string[];
  listaNombresCrc: string[];
  listaNombresOpf: string[];
  conservarOriginalesPdx: boolean;
  fomagActivo: boolean;
  pdeActivo?: boolean;
}

export interface ResultadoAuditoriaLote {
  totalCarpetasRevisadas: number;
  carpetasConNovedades: ItemFactura[];
  totalArchivosConNovedad: number;
}

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function esArchivoExentoValidacion(nombre: string): boolean {
  const limpio = (nombre || '').trim();
  return esArchivoXml(limpio) || /\.(?:json|txt)$/i.test(limpio);
}

function esArchivoSistemaOTemporal(nombre: string): boolean {
  const lower = nombre.trim().toLowerCase();
  return (
    lower === 'thumbs.db' ||
    lower === 'desktop.ini' ||
    lower === '.ds_store' ||
    lower.startsWith('~$') ||
    lower.startsWith('__cec_tmp_')
  );
}

/**
 * Verifica si un archivo cumple estrictamente la nomenclatura:
 *   SIGLA_NIT_FACTURA.<ext>   ó   SIGLA_FACTURA.<ext>
 * donde SIGLA es un prefijo alfanumérico (ej. FVS, FEV, PDX, PDE, CRC, OPF, LDP, EPI, etc.).
 */
export function cumpleEstructuraSiglaFactura(
  nombreArchivo: string,
  nit: string,
  codigoFactura: string
): boolean {
  const limpio = (nombreArchivo || '').trim();
  const idxPunto = limpio.lastIndexOf('.');
  if (idxPunto <= 0 || idxPunto === limpio.length - 1) return false;

  const baseSinExt = limpio.slice(0, idxPunto).trim();
  const ext = limpio.slice(idxPunto + 1).trim();
  if (!/^[A-Za-z0-9]+$/.test(ext)) return false;

  const facturaLimpia = (codigoFactura || '').trim().toUpperCase();
  if (!facturaLimpia) return false;

  const nitLimpio = (nit || '').trim();
  if (nitLimpio) {
    const rxSiglaNitFactura = new RegExp(
      `^[A-Z0-9]+_${escaparRegex(nitLimpio)}_${escaparRegex(facturaLimpia)}$`,
      'i'
    );
    if (rxSiglaNitFactura.test(baseSinExt)) {
      return true;
    }
  }

  const rxSiglaFactura = new RegExp(
    `^[A-Z0-9]+_${escaparRegex(facturaLimpia)}$`,
    'i'
  );
  return rxSiglaFactura.test(baseSinExt);
}

function detectarListaParametrizadaCoincidente(
  nombreArchivo: string,
  codigoFactura: string,
  opciones: OpcionesAuditoriaCarpeta
): TipoConsolidadoClinico | null {
  const contexto = {
    codigoFactura,
    nit: opciones.nit,
    prefijo: opciones.prefijo,
  };

  const grupos: { tipo: TipoConsolidadoClinico; lista: string[] }[] = [
    { tipo: 'PDX', lista: opciones.listaNombresPdx || [] },
    { tipo: 'PDE', lista: opciones.listaNombresPde || [] },
    { tipo: 'CRC', lista: opciones.listaNombresCrc || [] },
    { tipo: 'OPF', lista: opciones.listaNombresOpf || [] },
  ];

  // 1ra pasada: coincidencia exacta tiene prioridad sin importar el orden del grupo
  for (const grupo of grupos) {
    for (const patron of grupo.lista) {
      if (!patron || !patron.trim()) continue;
      if (obtenerOrdenSufijoPdx(nombreArchivo, patron, contexto) === -1) {
        return grupo.tipo;
      }
    }
  }

  // 2da pasada: coincidencia por sufijo numérico
  for (const grupo of grupos) {
    for (const patron of grupo.lista) {
      if (!patron || !patron.trim()) continue;
      if (obtenerOrdenSufijoPdx(nombreArchivo, patron, contexto) !== null) {
        return grupo.tipo;
      }
    }
  }
  return null;
}

/**
 * Audita los archivos actuales de una carpeta de factura (ignorando siempre .xml)
 * para detectar archivos sueltos, pendientes según parametrización o nombres inválidos.
 */
export function auditarArchivosCarpetaFactura(
  item: ItemFactura,
  opciones: OpcionesAuditoriaCarpeta
): NovedadArchivoCarpeta[] {
  const archivos = item.archivosEnCarpeta;
  if (!archivos || archivos.length === 0) {
    return [];
  }

  const novedades: NovedadArchivoCarpeta[] = [];
  const codigoUpper = (item.codigoFactura || '').trim().toUpperCase();
  const esSubcarpetaFc = esCarpetaFactura(item.nombreCarpeta);

  const objetivosConsolidadosUpper = new Set(
    [
      item.nuevoNombrePdf,
      item.nombrePdxObjetivo,
      item.nombrePdeObjetivo,
      item.nombreCrcObjetivo,
      item.nombreOpfObjetivo,
      item.nombreLdpObjetivo || construirNombreLdp(opciones.nit, codigoUpper),
    ]
      .filter(Boolean)
      .map((s) => s!.trim().toUpperCase())
  );

  for (const rawNombre of archivos) {
    const nombre = (rawNombre || '').trim();
    if (!nombre) continue;

    // Regla explícita: los archivos .xml, .json y .txt están exentos de esta validación
    if (esArchivoExentoValidacion(nombre)) continue;
    if (esArchivoSistemaOTemporal(nombre)) continue;

    // En carpetas planas compartidas, ignorar reportes globales y archivos de otras facturas
    if (!esSubcarpetaFc) {
      if (
        /^Reporte_Facturas_.*\.xlsx$/i.test(nombre) ||
        /^Relacion_Facturas_.*\.pdf$/i.test(nombre)
      ) {
        continue;
      }
      const matchesFc = Array.from(
        nombre.matchAll(/(?:^|[^A-Z0-9])(FC\d+)(?:$|[^A-Z0-9])/gi)
      ).map((m) => m[1].toUpperCase());
      if (matchesFc.length > 0 && !matchesFc.includes(codigoUpper)) {
        continue;
      }
      if (matchesFc.length === 0) {
        const listaMatchPlano = detectarListaParametrizadaCoincidente(
          nombre,
          codigoUpper,
          opciones
        );
        if (!listaMatchPlano) continue;
      }
    }

    const nombreUpper = nombre.toUpperCase();

    // 1. Verificar si la propia factura FCXXXXXX.pdf quedó sin renombrar
    if (nombreUpper === `${codigoUpper}.PDF`) {
      novedades.push({
        archivo: nombre,
        tipo: 'FACTURA_SIN_RENOMBRAR',
        detalle: 'Factura sin renombrar (debe quedar SIGLA_NIT_FACTURA o SIGLA_FACTURA)',
      });
      continue;
    }

    // 2. Verificar si es un soporte parametrizado en PDX/PDE/CRC/OPF que quedó suelto sin unir
    if (!objetivosConsolidadosUpper.has(nombreUpper)) {
      const grupoPendiente = detectarListaParametrizadaCoincidente(
        nombre,
        codigoUpper,
        opciones
      );
      if (grupoPendiente && !opciones.conservarOriginalesPdx) {
        novedades.push({
          archivo: nombre,
          tipo: 'PENDIENTE_PARAMETRIZACION',
          detalle: `Quedó suelto o pendiente de unir en ${grupoPendiente} según parametrización`,
        });
        continue;
      }
    }

    // 3. Verificar estructura obligatoria SIGLA_NIT_FACTURA o SIGLA_FACTURA
    if (!cumpleEstructuraSiglaFactura(nombre, opciones.nit, codigoUpper)) {
      novedades.push({
        archivo: nombre,
        tipo: 'SUELTO_ESTRUCTURA',
        detalle: 'No cumple estructura SIGLA_NIT_FACTURA ni SIGLA_FACTURA',
      });
    }
  }

  // 4. Si el check LDP está activo, verificar que exista LDP_NIT_FACTURA.pdf en la carpeta
  if (opciones.fomagActivo) {
    const ldpEsperado =
      item.nombreLdpObjetivo || construirNombreLdp(opciones.nit, codigoUpper);
    const existeLdp = archivos.some(
      (a) => a.trim().toUpperCase() === ldpEsperado.trim().toUpperCase()
    );
    if (!existeLdp) {
      novedades.push({
        archivo: ldpEsperado,
        tipo: 'FALTA_LDP',
        detalle: 'Falta copiar el anexo LDP parametrizado en la carpeta',
      });
    }
  }

  // 5. Si el check PDE está activo, incluir alertas de validación RIPS (numAutorizacion)
  if (opciones.pdeActivo && item.validacionPdeRips?.novedades?.length) {
    for (const novRips of item.validacionPdeRips.novedades) {
      novedades.push(novRips);
    }
  }

  return novedades;
}

export function resumirAuditoriaLote(items: ItemFactura[]): ResultadoAuditoriaLote {
  const carpetasConNovedades = items.filter(
    (i) => (i.novedadesAuditoria?.length || 0) > 0
  );
  const totalArchivosConNovedad = carpetasConNovedades.reduce(
    (acc, i) => acc + (i.novedadesAuditoria?.length || 0),
    0
  );
  return {
    totalCarpetasRevisadas: items.length,
    carpetasConNovedades,
    totalArchivosConNovedad,
  };
}
