/**
 * ============================================================================
 * SERVICIO DE IA LOCAL GRATUITA (OLLAMA) PARA CLASIFICACIÓN DE SOPORTES PDE
 * ============================================================================
 * 100% local en el equipo del usuario (http://127.0.0.1:11434):
 * - Cero costo, sin API keys y privacidad total (ningún dato clínico sale del PC).
 * - Actúa únicamente como apoyo cuando el motor determinista/OCR tiene dudas
 *   sobre un soporte del PDE (Autorización vs ADRES vs Cédula/Registro Civil).
 * - Si Ollama no está encendido, cede silenciosamente al motor local sin fallar.
 */

import type { CategoriaSoportePde } from '../types/clinical';

export const OLLAMA_URL_POR_DEFECTO = 'http://127.0.0.1:11434';
export const OLLAMA_MODELO_POR_DEFECTO = 'qwen2.5:3b';

export interface EstadoOllamaLocal {
  disponible: boolean;
  modelos: string[];
  error?: string;
}

export type EstadoAprovisionamientoOllama =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'installing'
  | 'starting'
  | 'needs_model'
  | 'pulling'
  | 'ready'
  | 'error';

export interface ResultadoAprovisionamientoOllama {
  ok: boolean;
  state: EstadoAprovisionamientoOllama;
  message: string;
  activeModel: string;
  models: string[];
}

export interface OpcionesIaLocalPde {
  baseUrl?: string;
  modelo?: string;
}

const CATEGORIAS_VALIDAS = new Set<CategoriaSoportePde>([
  'AUTORIZACION_RIPS',
  'AUTORIZACION',
  'ADRES',
  'CEDULA',
  'OTRO',
]);

/**
 * Extrae y valida la categoría devuelta por Ollama (JSON estricto o envuelto).
 */
export function parsearCategoriaRespuestaIa(
  rawResponse: string
): CategoriaSoportePde | null {
  const limpio = (rawResponse || '').trim();
  if (!limpio) return null;

  const sinFences = limpio
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(sinFences) as { categoria?: unknown };
    const cat = String(parsed?.categoria || '')
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');

    if (CATEGORIAS_VALIDAS.has(cat as CategoriaSoportePde)) {
      return cat as CategoriaSoportePde;
    }
    if (cat === 'REGISTRO_CIVIL' || cat === 'DOCUMENTO_IDENTIDAD' || cat === 'IDENTIDAD') {
      return 'CEDULA';
    }
  } catch {
    const upper = sinFences.toUpperCase();
    for (const c of ['AUTORIZACION_RIPS', 'AUTORIZACION', 'ADRES', 'CEDULA', 'OTRO'] as const) {
      if (upper.includes(c)) return c;
    }
    if (upper.includes('REGISTRO_CIVIL') || upper.includes('REGISTRO CIVIL')) {
      return 'CEDULA';
    }
  }
  return null;
}

/**
 * Consulta los modelos instalados en Ollama local a través del puente local
 * (evitando bloqueos CORS en WebView2 / navegador).
 */
export async function verificarEstadoOllama(
  baseUrl: string = OLLAMA_URL_POR_DEFECTO
): Promise<EstadoOllamaLocal> {
  const urlLimpia = (baseUrl || OLLAMA_URL_POR_DEFECTO).trim().replace(/\/+$/, '');
  try {
    const resp = await fetch('./__cec_fs/ollama', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'tags', baseUrl: urlLimpia }),
    });
    if (resp.ok) {
      const data = (await resp.json()) as {
        ok?: boolean;
        models?: string[];
        error?: string;
      };
      if (data.ok) {
        return {
          disponible: true,
          modelos: Array.isArray(data.models) ? data.models : [],
        };
      }
      return {
        disponible: false,
        modelos: [],
        error: data.error || 'Ollama no respondió en este equipo.',
      };
    }
  } catch {
    // Intentar directo si se corre sin puente local
  }

  try {
    const direct = await fetch(`${urlLimpia}/api/tags`);
    if (!direct.ok) {
      return { disponible: false, modelos: [], error: `HTTP ${direct.status}` };
    }
    const data = (await direct.json()) as { models?: { name?: string }[] };
    const modelos = (data.models || [])
      .map((m) => String(m.name || '').trim())
      .filter(Boolean);
    return { disponible: true, modelos };
  } catch (err) {
    return {
      disponible: false,
      modelos: [],
      error: err instanceof Error ? err.message : 'Ollama no está encendido.',
    };
  }
}

/**
 * Inicia (una sola vez en segundo plano) la instalación silenciosa, arranque y
 * descarga del modelo local de Ollama desde el ejecutable .exe.
 */
export async function iniciarAprovisionamientoOllama(
  baseUrl: string = OLLAMA_URL_POR_DEFECTO,
  modelo: string = OLLAMA_MODELO_POR_DEFECTO
): Promise<ResultadoAprovisionamientoOllama> {
  const urlLimpia = (baseUrl || OLLAMA_URL_POR_DEFECTO).trim().replace(/\/+$/, '');
  const modeloLimpio = (modelo || OLLAMA_MODELO_POR_DEFECTO).trim() || OLLAMA_MODELO_POR_DEFECTO;
  try {
    const resp = await fetch('./__cec_fs/ollama', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'ensure', baseUrl: urlLimpia, model: modeloLimpio }),
    });
    if (resp.ok) {
      return (await resp.json()) as ResultadoAprovisionamientoOllama;
    }
  } catch {
    // Sin puente local
  }
  return {
    ok: false,
    state: 'error',
    message: 'Puente local no disponible.',
    activeModel: modeloLimpio,
    models: [],
  };
}

/**
 * Inicia la descarga/configuración del modelo de Ollama cuando el usuario acepta
 * en la notificación ("¿Deseas configurar la IA local?").
 */
export async function descargarModeloOllama(
  baseUrl: string = OLLAMA_URL_POR_DEFECTO,
  modelo: string = OLLAMA_MODELO_POR_DEFECTO
): Promise<ResultadoAprovisionamientoOllama> {
  const urlLimpia = (baseUrl || OLLAMA_URL_POR_DEFECTO).trim().replace(/\/+$/, '');
  const modeloLimpio = (modelo || OLLAMA_MODELO_POR_DEFECTO).trim() || OLLAMA_MODELO_POR_DEFECTO;
  try {
    const resp = await fetch('./__cec_fs/ollama', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'pull-model', baseUrl: urlLimpia, model: modeloLimpio }),
    });
    if (resp.ok) {
      return (await resp.json()) as ResultadoAprovisionamientoOllama;
    }
  } catch {
    // Sin puente local
  }
  return {
    ok: false,
    state: 'error',
    message: 'Puente local no disponible.',
    activeModel: modeloLimpio,
    models: [],
  };
}

/**
 * Consulta el progreso actual de la instalación/descarga automática de Ollama.
 */
export async function consultarEstadoAprovisionamientoOllama(): Promise<ResultadoAprovisionamientoOllama> {
  try {
    const resp = await fetch('./__cec_fs/ollama', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'setup-status' }),
    });
    if (resp.ok) {
      return (await resp.json()) as ResultadoAprovisionamientoOllama;
    }
  } catch {
    // Ignorar error de red transitorio
  }
  return {
    ok: false,
    state: 'error',
    message: '',
    activeModel: OLLAMA_MODELO_POR_DEFECTO,
    models: [],
  };
}

/**
 * Usa el modelo local de Ollama para clasificar un soporte PDE cuyo texto OCR
 * resultó ambiguo o con mucho ruido.
 */
export async function clasificarSoportePdeConOllama(
  nombreArchivo: string,
  textoPdf: string,
  numAutorizacionesRips: string[],
  opciones: OpcionesIaLocalPde = {}
): Promise<CategoriaSoportePde | null> {
  const textoRecortado = (textoPdf || '').replace(/\s+/g, ' ').trim().slice(0, 2200);
  if (textoRecortado.length < 10) return null;

  const baseUrl = (opciones.baseUrl || OLLAMA_URL_POR_DEFECTO).trim().replace(/\/+$/, '');
  const modelo = (opciones.modelo || OLLAMA_MODELO_POR_DEFECTO).trim() || OLLAMA_MODELO_POR_DEFECTO;
  const authsTxt =
    numAutorizacionesRips.length > 0 ? numAutorizacionesRips.join(', ') : 'NINGUNO';

  const prompt = [
    'Eres un clasificador estricto de documentos clínicos de facturación en Colombia (soportes PDE).',
    'Clasifica el siguiente texto extraído por OCR (puede tener errores de escaneo) en EXACTAMENTE una categoría:',
    '- "AUTORIZACION_RIPS": si el documento es una autorización de servicios y contiene alguno de estos números del RIPS: ' + authsTxt,
    '- "AUTORIZACION": si es una autorización, orden o volante de autorización de servicios médicos.',
    '- "ADRES": si es una consulta o certificado ADRES / BDUA / estado de afiliación en salud.',
    '- "CEDULA": si es una cédula de ciudadanía, tarjeta de identidad, registro civil de nacimiento, cédula de extranjería o PPT.',
    '- "OTRO": cualquier otro documento clínico (epicrisis, historia, remisión, laboratorio, etc.).',
    '',
    'Responde ÚNICAMENTE un objeto JSON válido con la clave "categoria", por ejemplo: {"categoria":"CEDULA"}',
    '',
    `Archivo: ${nombreArchivo}`,
    `Texto OCR:\n${textoRecortado}`,
  ].join('\n');

  try {
    const resp = await fetch('./__cec_fs/ollama', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'generate',
        baseUrl,
        model: modelo,
        prompt,
      }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { ok?: boolean; response?: string };
    if (!data.ok || !data.response) return null;
    return parsearCategoriaRespuestaIa(data.response);
  } catch {
    return null;
  }
}
