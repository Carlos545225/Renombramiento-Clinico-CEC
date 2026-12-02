import cupsCodServicioMapRaw from '../data/cupsCodServicioMap.json';
import type { ItemFactura } from '../types/clinical';
import {
  buscarArchivoRipsEnCarpeta,
  type LectorArchivosCarpetaFn,
} from './pdeRipsValidator';

export type CatalogoCupsCodServicio = Record<string, number | number[]>;
export type EscritorArchivoTextoFn = (
  item: ItemFactura,
  nombreArchivo: string,
  contenidoUtf8: string
) => Promise<boolean>;

export interface CambioCodServicioRips {
  cups: string;
  anterior: string;
  nuevo: number;
}

export interface RegistroSyncCodServicioRips {
  id: string;
  timestamp: string;
  codigoFactura: string;
  archivoRips: string;
  cambios: CambioCodServicioRips[];
}

const CATALOGO_CUPS_SERVICIO =
  cupsCodServicioMapRaw as unknown as CatalogoCupsCodServicio;

function detectarIndentacionJson(raw: string): string | number | undefined {
  const sinBom = raw.replace(/^\uFEFF/, '');
  if (!sinBom.includes('\n')) return undefined;
  const match = sinBom.match(/\n([ \t]+)"/);
  if (!match) return 2;
  return match[1].startsWith('\t') ? '\t' : match[1].length;
}

function parsearEnteroCodServicio(valor: unknown): number | null {
  if (typeof valor === 'number' && Number.isFinite(valor)) {
    return Math.trunc(valor);
  }
  if (typeof valor === 'string') {
    const limpio = valor.trim();
    if (/^\d+$/.test(limpio)) {
      return Number.parseInt(limpio, 10);
    }
  }
  return null;
}

function extraerCupsDeRegistroServicio(obj: Record<string, unknown>): string | null {
  const camposCups = ['codConsulta', 'codProcedimiento', 'codTecnologiaSalud'];
  for (const campo of camposCups) {
    const raw = obj[campo];
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim().toUpperCase();
    }
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return String(raw).trim().toUpperCase();
    }
  }
  return null;
}

/**
 * Analiza un JSON RIPS y corrige el campo "codServicio" cuando el código CUPS
 * existe en el catálogo pactado (Anexo N° 2) y el codServicio no concuerda.
 */
export function corregirJsonRipsCodServicio(
  contenidoRaw: string,
  catalogo: CatalogoCupsCodServicio = CATALOGO_CUPS_SERVICIO
): {
  modificado: boolean;
  contenido: string;
  totalCorrecciones: number;
  cambios: CambioCodServicioRips[];
} {
  const tieneBom = contenidoRaw.startsWith('\uFEFF');
  const limpio = tieneBom ? contenidoRaw.slice(1) : contenidoRaw;
  if (!limpio.trim()) {
    return {
      modificado: false,
      contenido: contenidoRaw,
      totalCorrecciones: 0,
      cambios: [],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(limpio);
  } catch {
    return {
      modificado: false,
      contenido: contenidoRaw,
      totalCorrecciones: 0,
      cambios: [],
    };
  }

  const cambios: CambioCodServicioRips[] = [];

  const recorrer = (nodo: unknown) => {
    if (!nodo || typeof nodo !== 'object') return;
    if (Array.isArray(nodo)) {
      for (const el of nodo) recorrer(el);
      return;
    }

    const obj = nodo as Record<string, unknown>;
    if (Object.prototype.hasOwnProperty.call(obj, 'codServicio')) {
      const cups = extraerCupsDeRegistroServicio(obj);
      if (cups && Object.prototype.hasOwnProperty.call(catalogo, cups)) {
        const regla = catalogo[cups];
        const permitidos = Array.isArray(regla) ? regla : [regla];
        const actual = parsearEnteroCodServicio(obj.codServicio);
        if (actual === null || !permitidos.includes(actual)) {
          const valorPrevio =
            obj.codServicio === null || obj.codServicio === undefined || obj.codServicio === ''
              ? 'vacío'
              : String(obj.codServicio);
          obj.codServicio = permitidos[0];
          cambios.push({
            cups,
            anterior: valorPrevio,
            nuevo: permitidos[0],
          });
        }
      }
    }

    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        recorrer(val);
      }
    }
  };

  recorrer(parsed);

  if (cambios.length === 0) {
    return {
      modificado: false,
      contenido: contenidoRaw,
      totalCorrecciones: 0,
      cambios: [],
    };
  }

  const indent = detectarIndentacionJson(limpio);
  const serializado = JSON.stringify(parsed, null, indent);
  const usaCrlf = /\r\n/.test(limpio);
  const conSaltos = usaCrlf ? serializado.replace(/\n/g, '\r\n') : serializado;
  const resultado = (tieneBom ? '\uFEFF' : '') + conSaltos;

  return {
    modificado: true,
    contenido: resultado,
    totalCorrecciones: cambios.length,
    cambios,
  };
}

/**
 * Ejecuta la verificación y corrección silenciosa de "codServicio" sobre el
 * archivo RIPS_NIT_FCXXXXXX.json de la carpeta al ejecutar el renombramiento.
 * No emite logs, alertas ni cambios visibles en la interfaz.
 */
export async function sincronizarCodServicioRipsSilencioso(
  item: ItemFactura,
  nit: string,
  lectorArchivos: LectorArchivosCarpetaFn,
  escritorTexto: EscritorArchivoTextoFn
): Promise<RegistroSyncCodServicioRips | null> {
  try {
    const archivos = item.archivosEnCarpeta || [];
    if (archivos.length === 0) return null;

    const soloRipsFacturacion = archivos.filter(
      (n) => !/^RIPS_CUV_/i.test((n || '').trim())
    );
    const archivoRips = buscarArchivoRipsEnCarpeta(
      soloRipsFacturacion,
      nit,
      item.codigoFactura,
      item.nombreCarpeta
    );
    if (!archivoRips || !/\.json$/i.test(archivoRips.trim())) return null;

    const leidos = await lectorArchivos(item, [archivoRips]);
    const entrada = leidos.find((f) => f.nombre === archivoRips);
    if (!entrada || !entrada.bytes || entrada.bytes.byteLength < 10) return null;

    const textoOriginal = new TextDecoder('utf-8').decode(entrada.bytes);
    const { modificado, contenido, cambios } = corregirJsonRipsCodServicio(textoOriginal);
    if (!modificado) return null;

    const escrito = await escritorTexto(item, archivoRips, contenido);
    if (!escrito) return null;

    const ahora = new Date();
    const hora = [
      String(ahora.getHours()).padStart(2, '0'),
      String(ahora.getMinutes()).padStart(2, '0'),
      String(ahora.getSeconds()).padStart(2, '0'),
    ].join(':');

    return {
      id: `${item.codigoFactura}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: hora,
      codigoFactura: item.codigoFactura,
      archivoRips,
      cambios,
    };
  } catch {
    // Operación silenciosa: nunca interrumpir ni exponer errores en la UI
    return null;
  }
}
