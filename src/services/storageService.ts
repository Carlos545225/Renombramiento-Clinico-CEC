/**
 * ============================================================================
 * SERVICIO DE PERSISTENCIA Y PARAMETRIZACIÓN PERMANENTE EN DISCO
 * ============================================================================
 * Garantiza que todos los parámetros (NIT, prefijos, estructura, modo XML,
 * listas ordenadas PDX/PDE/CRC, compresión OCR, PDF LDP y rutas) sobrevivan
 * al apagar/reiniciar el PC o limpiar el navegador mediante cuádruple respaldo:
 * 1. Archivo físico atómico en %APPDATA%\Renombramiento-CEC\parametrizacion.json (+ .bak)
 * 2. Copia física portátil en <proyecto>\.cec-config\parametrizacion.json (+ .bak)
 *    junto con copia binaria física del PDF LDP (sin límite de tamaño)
 * 3. Base de datos local IndexedDB
 * 4. Caché síncrona en memoria + localStorage para arranque instantáneo.
 */

import type { ParametrosConfiguracion } from '../types/clinical';

const CLAVE_ALMACENAMIENTO = 'RENOMBRAMIENTO_CEC_CONFIG_V1';
const CLAVE_BANDERA_USUARIO = 'RENOMBRAMIENTO_CEC_CUSTOMIZED_V1';
const CLAVE_TEMA = 'RENOMBRAMIENTO_CEC_TEMA_V2';
const DB_NOMBRE = 'RenombramientoCecDB';
const DB_STORE = 'parametrizacion';
const DB_KEY = 'config_principal';

export const CONFIGURACION_DEFAULT: ParametrosConfiguracion = {
  nit: '900543210-9',
  prefijoPorDefecto: 'FVS',
  prefijosDisponibles: ['FVS', 'FEV', 'FEV_FC'],
  formatoMascara: '{PREFIJO}_{NIT}_{FACTURA}.pdf',
  xmlActivo: true,
  modoXml: 'FC',
  fomagActivo: false,
  archivoFomagRuta: '',
  archivoFomagNombre: 'Anexo_Tecnico_FOMAG.pdf',
  archivoFomagBase64: '',
  pdxActivo: false,
  listaNombresPdx: [],
  pdeActivo: false,
  listaNombresPde: [],
  crcActivo: false,
  listaNombresCrc: [],
  opfActivo: false,
  listaNombresOpf: [],
  nivelCompresionPdx: 'equilibrada',
  tamanoHojaPdx: 'CARTA',
  conservarOriginalesPdx: false,
  unirConExistentePdx: false,
  escalaGrisesPdx: false,
  ultimaRutaExplorada: '',
  rutasRecientes: [],
  rutaDestinoEnvio: '',
  rutasDestinoRecientes: [],
  impresoraPreferida: '',
  tipoHojaPreferida: 'CARTA',
  orientacionPreferida: 'AUTO',
  dobleCaraPreferida: false,
  tema: 'light',
  actualizadoEn: 0,
};

/** Estado autoritativo en memoria para no perder nunca campos grandes (ej. LDP) */
let estadoMemoriaActual: ParametrosConfiguracion | null = null;

function estaEnTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function normalizarConfiguracion(
  parcial: Partial<ParametrosConfiguracion>,
  temaRespaldo?: 'light' | 'dark'
): ParametrosConfiguracion {
  const temaEfectivo: 'light' | 'dark' =
    parcial.tema === 'dark' || (!parcial.tema && temaRespaldo === 'dark')
      ? 'dark'
      : 'light';

  return {
    ...CONFIGURACION_DEFAULT,
    ...parcial,
    tema: temaEfectivo,
    xmlActivo: parcial.xmlActivo !== undefined ? Boolean(parcial.xmlActivo) : true,
    modoXml: parcial.modoXml === 'XML_NIT_FC' ? 'XML_NIT_FC' : 'FC',
    prefijosDisponibles: Array.from(
      new Set(['FVS', 'FEV', 'FEV_FC', ...(parcial.prefijosDisponibles || [])])
    ),
    listaNombresPdx: Array.isArray(parcial.listaNombresPdx)
      ? parcial.listaNombresPdx
      : [],
    listaNombresPde: Array.isArray(parcial.listaNombresPde)
      ? parcial.listaNombresPde
      : [],
    listaNombresCrc: Array.isArray(parcial.listaNombresCrc)
      ? parcial.listaNombresCrc
      : [],
    listaNombresOpf: Array.isArray(parcial.listaNombresOpf)
      ? parcial.listaNombresOpf
      : [],
    tamanoHojaPdx:
      parcial.tamanoHojaPdx && ['CARTA', 'OFICIO', 'A4'].includes(parcial.tamanoHojaPdx)
        ? parcial.tamanoHojaPdx
        : 'CARTA',
    unirConExistentePdx: Boolean(parcial.unirConExistentePdx),
    escalaGrisesPdx: Boolean(parcial.escalaGrisesPdx),
    iaLocalActiva: Boolean(parcial.iaLocalActiva),
    iaOllamaUrl:
      typeof parcial.iaOllamaUrl === 'string' && parcial.iaOllamaUrl.trim()
        ? parcial.iaOllamaUrl.trim()
        : 'http://127.0.0.1:11434',
    iaOllamaModelo:
      typeof parcial.iaOllamaModelo === 'string' && parcial.iaOllamaModelo.trim()
        ? parcial.iaOllamaModelo.trim()
        : 'qwen2.5:3b',
    rutasRecientes: Array.isArray(parcial.rutasRecientes)
      ? parcial.rutasRecientes
      : [],
    rutaDestinoEnvio:
      typeof parcial.rutaDestinoEnvio === 'string' ? parcial.rutaDestinoEnvio : '',
    rutasDestinoRecientes: Array.isArray(parcial.rutasDestinoRecientes)
      ? parcial.rutasDestinoRecientes
      : [],
    impresoraPreferida:
      typeof parcial.impresoraPreferida === 'string' ? parcial.impresoraPreferida : '',
    tipoHojaPreferida:
      parcial.tipoHojaPreferida &&
      ['CARTA', 'OFICIO', 'A4', 'MEDIA_CARTA', 'LEGAL', 'TABLOIDE'].includes(
        parcial.tipoHojaPreferida
      )
        ? parcial.tipoHojaPreferida
        : 'CARTA',
    orientacionPreferida:
      parcial.orientacionPreferida &&
      ['AUTO', 'VERTICAL', 'HORIZONTAL'].includes(parcial.orientacionPreferida)
        ? parcial.orientacionPreferida
        : 'AUTO',
    dobleCaraPreferida: Boolean(parcial.dobleCaraPreferida),
    actualizadoEn:
      typeof parcial.actualizadoEn === 'number' ? parcial.actualizadoEn : 0,
  };
}

function abrirIndexedDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NOMBRE, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          db.createObjectStore(DB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function guardarEnIndexedDb(config: ParametrosConfiguracion): Promise<void> {
  const db = await abrirIndexedDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(config, DB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function leerDeIndexedDb(): Promise<Partial<ParametrosConfiguracion> | null> {
  const db = await abrirIndexedDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get(DB_KEY);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as Partial<ParametrosConfiguracion>) || null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

function escribirCacheLocalStorage(
  config: ParametrosConfiguracion,
  marcarPersonalizada: boolean = true
): void {
  try {
    if (config.tema) {
      localStorage.setItem(CLAVE_TEMA, config.tema);
    }
    if (marcarPersonalizada) {
      localStorage.setItem(CLAVE_BANDERA_USUARIO, '1');
    }
    // Guardar versión liviana en localStorage si ya existe ruta física en disco para LDP
    const paraLocal: ParametrosConfiguracion =
      config.archivoFomagBase64 && config.archivoFomagBase64.length > 512_000
        ? { ...config, archivoFomagBase64: '' }
        : config;
    localStorage.setItem(CLAVE_ALMACENAMIENTO, JSON.stringify(paraLocal));
  } catch {
    try {
      const liviana: ParametrosConfiguracion = { ...config, archivoFomagBase64: '' };
      localStorage.setItem(CLAVE_ALMACENAMIENTO, JSON.stringify(liviana));
    } catch {
      // Ignorar si localStorage está restringido por políticas del equipo
    }
  }
}

function teniaCachePersonalizadaEnNavegador(): boolean {
  try {
    return (
      localStorage.getItem(CLAVE_BANDERA_USUARIO) === '1' ||
      Boolean(localStorage.getItem(CLAVE_ALMACENAMIENTO))
    );
  } catch {
    return false;
  }
}

/**
 * Carga instantánea desde memoria o caché local, preservando siempre campos completos
 */
export function cargarConfiguracion(): ParametrosConfiguracion {
  if (estadoMemoriaActual) {
    return { ...estadoMemoriaActual };
  }
  try {
    const temaGuardado: 'light' | 'dark' =
      localStorage.getItem(CLAVE_TEMA) === 'dark' ? 'dark' : 'light';
    const raw = localStorage.getItem(CLAVE_ALMACENAMIENTO);
    if (!raw) {
      const base = { ...CONFIGURACION_DEFAULT, tema: temaGuardado };
      estadoMemoriaActual = base;
      return base;
    }
    const guardada = JSON.parse(raw) as Partial<ParametrosConfiguracion>;
    const normalizada = normalizarConfiguracion(guardada, temaGuardado);
    estadoMemoriaActual = normalizada;
    return normalizada;
  } catch {
    const fallback = { ...CONFIGURACION_DEFAULT };
    estadoMemoriaActual = fallback;
    return fallback;
  }
}

/**
 * Sincroniza al iniciar desde el archivo físico en disco de Windows
 * (%APPDATA%\Renombramiento-CEC\parametrizacion.json y <proyecto>\.cec-config\parametrizacion.json)
 * o IndexedDB. NUNCA sobrescribe el disco con valores por defecto si el navegador fue limpiado.
 */
export async function sincronizarConfiguracionDesdeDisco(): Promise<ParametrosConfiguracion> {
  const habiaCacheLocal = teniaCachePersonalizadaEnNavegador();
  const cacheActual = cargarConfiguracion();
  const desdeIdbRaw = await leerDeIndexedDb();
  const desdeIdb =
    desdeIdbRaw && desdeIdbRaw.nit
      ? normalizarConfiguracion(desdeIdbRaw, cacheActual.tema)
      : null;

  // Mejor respaldo del navegador (IndexedDB conserva PDFs LDP completos en Base64)
  const mejorNavegador: ParametrosConfiguracion | null =
    desdeIdb && (desdeIdb.actualizadoEn || 0) >= (cacheActual.actualizadoEn || 0)
      ? desdeIdb
      : habiaCacheLocal
      ? {
          ...cacheActual,
          archivoFomagBase64:
            cacheActual.archivoFomagBase64 || desdeIdb?.archivoFomagBase64 || '',
        }
      : desdeIdb;

  // 1. Archivo físico en disco vía Tauri 2 (Rust)
  if (estaEnTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const jsonDisco = await invoke<string | null>('load_persistent_config');
      if (jsonDisco) {
        const parsed = JSON.parse(jsonDisco) as Partial<ParametrosConfiguracion>;
        const normalizadaDisco = normalizarConfiguracion(parsed, cacheActual.tema);
        const ganadora =
          mejorNavegador &&
          (mejorNavegador.actualizadoEn || 0) > (normalizadaDisco.actualizadoEn || 0)
            ? mejorNavegador
            : normalizadaDisco;
        estadoMemoriaActual = ganadora;
        escribirCacheLocalStorage(ganadora, true);
        void guardarEnIndexedDb(ganadora);
        if (ganadora !== normalizadaDisco) {
          await guardarConfiguracionAsync(ganadora);
        }
        return ganadora;
      } else if (mejorNavegador) {
        estadoMemoriaActual = mejorNavegador;
        await guardarConfiguracionAsync(mejorNavegador);
        return mejorNavegador;
      }
    } catch {
      // Continuar con respaldos locales
    }
  }

  // 2. Archivo físico en disco vía puente local Node/Vite (%APPDATA% + .cec-config)
  if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    try {
      const resp = await fetch('./__cec_fs/config', { cache: 'no-store' });
      const ct = resp.headers.get('content-type') || '';
      if (resp.ok && ct.includes('application/json')) {
        const data = (await resp.json()) as Partial<ParametrosConfiguracion> & {
          empty?: boolean;
        };
        if (!data.empty && data.nit) {
          const normalizadaDisco = normalizarConfiguracion(data, cacheActual.tema);
          const ganadora =
            mejorNavegador &&
            (mejorNavegador.actualizadoEn || 0) > (normalizadaDisco.actualizadoEn || 0)
              ? {
                  ...mejorNavegador,
                  archivoFomagRuta:
                    mejorNavegador.archivoFomagRuta || normalizadaDisco.archivoFomagRuta,
                }
              : {
                  ...normalizadaDisco,
                  archivoFomagBase64:
                    normalizadaDisco.archivoFomagBase64 ||
                    mejorNavegador?.archivoFomagBase64 ||
                    '',
                };

          estadoMemoriaActual = ganadora;
          escribirCacheLocalStorage(ganadora, true);
          void guardarEnIndexedDb(ganadora);
          if ((mejorNavegador?.actualizadoEn || 0) > (normalizadaDisco.actualizadoEn || 0)) {
            await guardarConfiguracionAsync(ganadora);
          }
          return ganadora;
        } else if (data.empty && mejorNavegador) {
          // Solo sembrar el archivo en disco si realmente existían parámetros del usuario en el navegador
          estadoMemoriaActual = mejorNavegador;
          await guardarConfiguracionAsync(mejorNavegador);
          return mejorNavegador;
        }
      }
    } catch {
      // Si el servidor puente no está activo aún, no sobrescribir nada; usar IndexedDB
    }
  }

  // 3. Respaldo IndexedDB
  if (mejorNavegador) {
    estadoMemoriaActual = mejorNavegador;
    escribirCacheLocalStorage(mejorNavegador, true);
    return mejorNavegador;
  }

  estadoMemoriaActual = cacheActual;
  return cacheActual;
}

/**
 * Guarda de manera permanente y confirmada en disco (%APPDATA% + .cec-config),
 * IndexedDB y localStorage. Devuelve la configuración actualizada (con ruta física LDP).
 */
export async function guardarConfiguracionAsync(
  config: ParametrosConfiguracion
): Promise<ParametrosConfiguracion> {
  const previa = estadoMemoriaActual;
  const sellada: ParametrosConfiguracion = normalizarConfiguracion(
    {
      ...config,
      // Preservar ruta o Base64 de LDP si no fue reemplazado explícitamente
      archivoFomagRuta: config.archivoFomagRuta || previa?.archivoFomagRuta || '',
      archivoFomagBase64:
        config.archivoFomagBase64 !== undefined
          ? config.archivoFomagBase64
          : previa?.archivoFomagBase64 || '',
      actualizadoEn: Date.now(),
    },
    config.tema
  );

  estadoMemoriaActual = sellada;
  escribirCacheLocalStorage(sellada, true);
  await guardarEnIndexedDb(sellada);

  if (estaEnTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const rutaFomagDisco = await invoke<string | null>('save_persistent_config', {
        configJson: JSON.stringify(sellada, null, 2),
      });
      if (rutaFomagDisco && rutaFomagDisco !== sellada.archivoFomagRuta) {
        const conRuta: ParametrosConfiguracion = {
          ...sellada,
          archivoFomagRuta: rutaFomagDisco,
        };
        estadoMemoriaActual = conRuta;
        escribirCacheLocalStorage(conRuta, true);
        void guardarEnIndexedDb(conRuta);
        return conRuta;
      }
    } catch {
      // Respaldo en IndexedDB y localStorage ya quedó asegurado
    }
    return sellada;
  }

  if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    try {
      const resp = await fetch('./__cec_fs/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sellada),
        keepalive: sellada.archivoFomagBase64 ? sellada.archivoFomagBase64.length < 40_000 : true,
      });
      if (resp.ok) {
        const resJson = (await resp.json()) as { fomagSavedPath?: string };
        if (resJson.fomagSavedPath) {
          const conRuta: ParametrosConfiguracion = {
            ...sellada,
            archivoFomagRuta: resJson.fomagSavedPath,
          };
          estadoMemoriaActual = conRuta;
          escribirCacheLocalStorage(conRuta, true);
          void guardarEnIndexedDb(conRuta);
          return conRuta;
        }
      }
    } catch {
      // Respaldo en IndexedDB y localStorage ya quedó asegurado
    }
  }

  return sellada;
}

/**
 * Versión de disparo inmediato (actualiza memoria/caché al instante y persiste en disco)
 */
export function guardarConfiguracion(config: ParametrosConfiguracion): void {
  void guardarConfiguracionAsync(config);
}

export function actualizarParametro<K extends keyof ParametrosConfiguracion>(
  clave: K,
  valor: ParametrosConfiguracion[K]
): ParametrosConfiguracion {
  const actual = cargarConfiguracion();
  const actualizada: ParametrosConfiguracion = {
    ...actual,
    [clave]: valor,
    actualizadoEn: Date.now(),
  };
  guardarConfiguracion(actualizada);
  return actualizada;
}

export function registrarRutaReciente(
  ruta: string,
  baseConfig?: ParametrosConfiguracion
): ParametrosConfiguracion {
  const actual = baseConfig ? { ...estadoMemoriaActual, ...baseConfig } : cargarConfiguracion();
  if (!ruta || !ruta.trim()) return actual;

  const rutasFiltradas = (actual.rutasRecientes || []).filter(
    (r) => r.toLowerCase() !== ruta.toLowerCase()
  );
  const nuevasRecientes = [ruta, ...rutasFiltradas].slice(0, 8);

  const actualizada: ParametrosConfiguracion = {
    ...actual,
    ultimaRutaExplorada: ruta,
    rutasRecientes: nuevasRecientes,
    actualizadoEn: Date.now(),
  };
  guardarConfiguracion(actualizada);
  return actualizada;
}

export function registrarRutaDestinoReciente(
  rutaDestino: string,
  baseConfig?: ParametrosConfiguracion
): ParametrosConfiguracion {
  const actual = baseConfig ? { ...estadoMemoriaActual, ...baseConfig } : cargarConfiguracion();
  const limpia = (rutaDestino || '').trim();
  if (!limpia) return actual;

  const previas = (actual.rutasDestinoRecientes || []).filter(
    (r) => r.toLowerCase() !== limpia.toLowerCase()
  );
  const nuevasDestino = [limpia, ...previas].slice(0, 8);

  const actualizada: ParametrosConfiguracion = {
    ...actual,
    rutaDestinoEnvio: limpia,
    rutasDestinoRecientes: nuevasDestino,
    actualizadoEn: Date.now(),
  };
  guardarConfiguracion(actualizada);
  return actualizada;
}

/**
 * Respaldo final ante cierre abrupto de pestaña o apagado de navegador
 */
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    if (
      estadoMemoriaActual &&
      estadoMemoriaActual.actualizadoEn &&
      estadoMemoriaActual.actualizadoEn > 0 &&
      window.location.protocol.startsWith('http') &&
      typeof navigator.sendBeacon === 'function'
    ) {
      try {
        const livianaParaBeacon: ParametrosConfiguracion = {
          ...estadoMemoriaActual,
          archivoFomagBase64: '',
        };
        const blob = new Blob([JSON.stringify(livianaParaBeacon)], {
          type: 'application/json',
        });
        navigator.sendBeacon('./__cec_fs/config', blob);
      } catch {
        // Ignorar en cierre
      }
    }
  });
}
