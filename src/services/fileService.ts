/**
 * ============================================================================
 * SERVICIO DE ARCHIVOS Y SISTEMA OPERATIVO
 * ============================================================================
 * Gestiona selección nativa de directorios, búsqueda estricta de FCXXXXXX.pdf,
 * resolución en un único escaneo de las secuencias infinitas PDX y PDE,
 * unión + compresión legible OCR y reemplazo de consolidados previos + LDP.
 */

import type {
  CategoriaSoportePde,
  ItemFactura,
  ModoRenombradoXml,
  NivelCompresionPdx,
  OrientacionHojaImpresion,
  TamanoHojaUnificacionPdf,
  TipoConsolidadoClinico,
  TipoHojaImpresion,
} from '../types/clinical';
import {
  extraerCodigoFactura,
  extraerCodigoDePdfExacto,
  extraerCodigoFacturaDeXml,
  esArchivoXml,
  esCarpetaFactura,
  buscarNombrePdfFacturaEnCarpeta,
  construirNuevoNombreFactura,
  construirNombreLdp,
  planificarRenombradoXmlEnCarpeta,
  yaTieneNombreFinal,
  formatearBytes,
} from './renameEngine';
import {
  construirNombrePdx,
  construirNombrePde,
  construirNombreCrc,
  construirNombreOpf,
  buscarConsolidadoExistenteEnCarpeta,
  esConsolidadoPdxPrevio,
  patronContieneVariableFactura,
  resolverArchivosPdxEnOrden,
  resolverGruposConsolidadosEnOrden,
  unirYComprimirPdfsPdx,
} from './pdxEngine';
import {
  agruparFacturasPorCarpeta,
  construirNombreArchivoReporteExcel,
  generarBytesReporteExcel,
  obtenerNombreCarpetaRaiz,
} from './excelReportService';
import {
  construirNombreArchivoPdfRelacion,
  generarBytesPdfRelacion,
} from './pdfRelationService';

interface PermisoDescriptor {
  mode?: 'read' | 'readwrite';
}

interface ArchivoEscribible {
  write: (data: BufferSource | Blob | string) => Promise<void>;
  close: () => Promise<void>;
}

interface HandleArchivo {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<ArchivoEscribible>;
}

interface HandleDirectorio {
  kind: 'directory';
  name: string;
  entries: () => AsyncIterableIterator<[string, HandleArchivo | HandleDirectorio]>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<HandleArchivo>;
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<HandleDirectorio>;
  removeEntry: (name: string) => Promise<void>;
  queryPermission?: (desc?: PermisoDescriptor) => Promise<PermissionState>;
  requestPermission?: (desc?: PermisoDescriptor) => Promise<PermissionState>;
}

interface VentanaConPicker extends Window {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<HandleDirectorio>;
}

export interface OpcionesEjecucionConsolidados {
  xmlActivo?: boolean;
  modoXml?: ModoRenombradoXml;
  nit?: string;
  pdxActivo: boolean;
  pdeActivo: boolean;
  crcActivo: boolean;
  opfActivo?: boolean;
  nivelCompresion: NivelCompresionPdx;
  tamanoHoja?: TamanoHojaUnificacionPdf;
  conservarOriginales: boolean;
  unirConExistente?: boolean;
  escalaGrises?: boolean;
  /** Post-procesamiento exclusivo del PDF PDE final (reordenamiento página por página) */
  postProcesarPdfPde?: (bytesPdf: Uint8Array) => Promise<Uint8Array>;
}

export interface ResultadoEjecucionFactura {
  exitoso: boolean;
  mensaje?: string;
  pdfRenombrado?: boolean;
  fomagCopiado: boolean;
  xmlRenombrado?: boolean;
  nuevosNombresXml?: string[];
  pdxUnido: boolean;
  tamanoPdxResultante?: string;
  pdeUnido: boolean;
  tamanoPdeResultante?: string;
  crcUnido: boolean;
  tamanoCrcResultante?: string;
  opfUnido: boolean;
  tamanoOpfResultante?: string;
  archivosActualesCarpeta?: string[];
}

let puenteLocalActivo = false;
let promesaVerificacionPuente: Promise<boolean> | null = null;

function asegurarPuenteLocal(): Promise<boolean> {
  if (puenteLocalActivo) return Promise.resolve(true);
  if (typeof window === 'undefined' || !window.location.protocol.startsWith('http')) {
    return Promise.resolve(false);
  }
  if (!promesaVerificacionPuente) {
    promesaVerificacionPuente = fetch('./__cec_fs/ping')
      .then(async (r) => {
        const contentType = r.headers.get('content-type') || '';
        if (!r.ok || !contentType.includes('application/json')) return false;
        const data = (await r.json()) as { cecBridge?: string };
        if (data?.cecBridge === 'cec-v2') {
          puenteLocalActivo = true;
          return true;
        }
        return false;
      })
      .catch(() => {
        puenteLocalActivo = false;
        return false;
      })
      .finally(() => {
        promesaVerificacionPuente = null;
      });
  }
  return promesaVerificacionPuente;
}

void asegurarPuenteLocal();

let directorioRaizHandle: HandleDirectorio | null = null;
let etiquetaDirectorioHandle = '';
let directoryPickerBloqueado = false;
const subdirectoriosPorItem = new Map<string, HandleDirectorio>();

let archivosFallbackSeleccionados: File[] = [];
let etiquetaFallbackDirectorio = '';
let inputCarpetaPersistente: HTMLInputElement | null = null;

export function estaEnEntornoTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function obtenerInputCarpetaPersistente(): HTMLInputElement {
  if (!inputCarpetaPersistente) {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.top = '-9999px';
    input.style.opacity = '0';
    input.style.pointerEvents = 'none';
    document.body.appendChild(input);
    inputCarpetaPersistente = input;
  }
  return inputCarpetaPersistente;
}

function abrirSelectorCarpetaInput(): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    const input = obtenerInputCarpetaPersistente();
    input.value = '';

    input.onchange = () => {
      const lista = input.files ? Array.from(input.files) : [];
      if (lista.length === 0) {
        resolve(null);
        return;
      }
      directorioRaizHandle = null;
      archivosFallbackSeleccionados = lista;
      const rutaRelativa = lista[0].webkitRelativePath || lista[0].name;
      const carpetaRaiz = rutaRelativa.split('/')[0] || 'Facturas_Seleccionadas';
      etiquetaFallbackDirectorio = carpetaRaiz;
      resolve(carpetaRaiz);
    };

    input.oncancel = () => {
      resolve(null);
    };

    input.click();
  });
}

export async function seleccionarCarpetaNativa(): Promise<string | null> {
  if (estaEnEntornoTauri()) {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const seleccion = await open({
        directory: true,
        multiple: false,
        title: 'Seleccionar Carpeta Raíz de Facturas Clínicas',
      });
      if (typeof seleccion === 'string') return seleccion;
      if (Array.isArray(seleccion) && (seleccion as string[]).length > 0) {
        return (seleccion as string[])[0];
      }
      return null;
    } catch (err) {
      console.warn('Error en diálogo nativo Tauri:', err);
    }
  }

  // Con el puente local activo se abre el mismo explorador moderno nativo de Windows 10/11
  // (IFileOpenDialog) con acceso directo de sistema operativo, evitando por completo el aviso
  // "¿Permitir que este sitio edite archivos?" del navegador.
  if (await asegurarPuenteLocal()) {
    try {
      const resp = await fetch('./__cec_fs/pick-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Seleccionar carpeta de facturas clínicas' }),
      });
      const ct = resp.headers.get('content-type') || '';
      if (resp.ok && ct.includes('application/json')) {
        const data = (await resp.json()) as { path?: string | null };
        if (data.path) {
          directorioRaizHandle = null;
          archivosFallbackSeleccionados = [];
          return data.path;
        }
        return null;
      }
    } catch {
      puenteLocalActivo = false;
    }
  }

  const win = window as unknown as VentanaConPicker;
  const puedeUsarPickerDirecto =
    !directoryPickerBloqueado &&
    typeof win.showDirectoryPicker === 'function' &&
    window.isSecureContext &&
    window.self === window.top;

  if (puedeUsarPickerDirecto && win.showDirectoryPicker) {
    try {
      const dirHandle = await win.showDirectoryPicker({ mode: 'readwrite' });
      directorioRaizHandle = dirHandle;
      archivosFallbackSeleccionados = [];
      etiquetaDirectorioHandle = dirHandle.name;
      return dirHandle.name;
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return null;
      }
      directoryPickerBloqueado = true;
    }
  }

  return abrirSelectorCarpetaInput();
}

export async function seleccionarArchivoFomagNativo(): Promise<{
  nombre: string;
  ruta: string;
} | null> {
  if (estaEnEntornoTauri()) {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const seleccion = await open({
        multiple: false,
        directory: false,
        title: 'Seleccionar Archivo Anexo LDP',
        filters: [{ name: 'Documento PDF', extensions: ['pdf'] }],
      });
      if (typeof seleccion === 'string') {
        const nombre = seleccion.split(/[\\/]/).pop() || 'Anexo_FOMAG.pdf';
        return { nombre, ruta: seleccion };
      }
    } catch (err) {
      console.warn('Fallo al invocar diálogo de archivo:', err);
    }
  }
  return null;
}

/**
 * Escanea recursivamente subcarpetas una sola vez recolectando en memoria
 * FCXXXXXX.pdf, secuencia PDX y secuencia PDE.
 */
export async function escanearFacturas(
  rutaRaiz: string,
  prefijo: string,
  nit: string,
  mascara: string,
  archivoFomagNombre: string = 'Anexo_Tecnico_FOMAG.pdf',
  prefijosDisponibles: string[] = ['FVS', 'FEV', 'FEV_FC'],
  listaNombresPdx: string[] = [],
  listaNombresPde: string[] = [],
  listaNombresCrc: string[] = [],
  listaNombresOpf: string[] = [],
  modoXml: ModoRenombradoXml = 'FC'
): Promise<ItemFactura[]> {
  if (!rutaRaiz || !rutaRaiz.trim()) {
    return [];
  }

  if (estaEnEntornoTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<ItemFactura[]>('scan_invoices', {
      rootDir: rutaRaiz,
      prefix: prefijo,
      nit,
      mask: mascara,
      fomagName: archivoFomagNombre,
      allowedPrefixes: prefijosDisponibles,
      pdxList: listaNombresPdx,
      pdeList: listaNombresPde,
      crcList: listaNombresCrc,
      opfList: listaNombresOpf,
      xmlMode: modoXml,
    });
  }

  if (directorioRaizHandle && rutaRaiz.trim() === etiquetaDirectorioHandle) {
    subdirectoriosPorItem.clear();
    const encontrados: ItemFactura[] = [];
    await recorrerDirectorioHandle(
      directorioRaizHandle,
      directorioRaizHandle.name,
      prefijo,
      nit,
      mascara,
      archivoFomagNombre,
      prefijosDisponibles,
      listaNombresPdx,
      listaNombresPde,
      listaNombresCrc,
      listaNombresOpf,
      modoXml,
      encontrados
    );
    return encontrados;
  }

  if (
    archivosFallbackSeleccionados.length > 0 &&
    rutaRaiz.trim() === etiquetaFallbackDirectorio
  ) {
    return procesarArchivosWebkit(
      archivosFallbackSeleccionados,
      prefijo,
      nit,
      mascara,
      archivoFomagNombre,
      prefijosDisponibles,
      listaNombresPdx,
      listaNombresPde,
      listaNombresCrc,
      listaNombresOpf,
      modoXml
    );
  }

  if (await asegurarPuenteLocal()) {
    const resp = await fetch('./__cec_fs/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rootDir: rutaRaiz.trim(),
        prefix: prefijo,
        nit,
        mask: mascara,
        fomagName: archivoFomagNombre,
        allowedPrefixes: prefijosDisponibles,
        pdxList: listaNombresPdx,
        pdeList: listaNombresPde,
        crcList: listaNombresCrc,
        opfList: listaNombresOpf,
        xmlMode: modoXml,
      }),
    });
    const ct = resp.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      const payload = (await resp.json()) as { items?: ItemFactura[]; error?: string };
      if (!resp.ok) {
        throw new Error(payload.error || 'No fue posible leer la ruta indicada.');
      }
      return payload.items || [];
    }
  }

  if (typeof navigator !== 'undefined' && navigator.userActivation?.isActive) {
    const elegida = await seleccionarCarpetaNativa();
    if (elegida) {
      return escanearFacturas(
        elegida,
        prefijo,
        nit,
        mascara,
        archivoFomagNombre,
        prefijosDisponibles,
        listaNombresPdx,
        listaNombresPde,
        listaNombresCrc,
        listaNombresOpf,
        modoXml
      );
    }
    return [];
  }

  throw new Error(
    'Seleccione la carpeta con el botón "Seleccionar" para autorizar la lectura de subcarpetas.'
  );
}

async function recorrerDirectorioHandle(
  dirHandle: HandleDirectorio,
  rutaAcumulada: string,
  prefijo: string,
  nit: string,
  mascara: string,
  archivoFomagNombre: string,
  prefijosDisponibles: string[],
  listaNombresPdx: string[],
  listaNombresPde: string[],
  listaNombresCrc: string[],
  listaNombresOpf: string[],
  modoXml: ModoRenombradoXml,
  acumulador: ItemFactura[]
): Promise<void> {
  const archivos: { nombre: string; handle: HandleArchivo }[] = [];
  const subcarpetas: { nombre: string; handle: HandleDirectorio }[] = [];

  for await (const [nombre, entry] of dirHandle.entries()) {
    if (entry.kind === 'file') {
      archivos.push({ nombre, handle: entry });
    } else if (entry.kind === 'directory') {
      subcarpetas.push({ nombre, handle: entry });
    }
  }

  const nombresArchivos = archivos.map((a) => a.nombre);
  const codigoCarpeta = extraerCodigoFactura(dirHandle.name);

  if (codigoCarpeta) {
    const nombreLdpObjetivo = construirNombreLdp(nit, codigoCarpeta);
    const tieneFomag = nombresArchivos.some(
      (n) => n.trim().toUpperCase() === nombreLdpObjetivo.toUpperCase()
    );
    const contextoVariables = {
      codigoFactura: codigoCarpeta,
      nit,
      prefijo,
    };
    const reservadosSoportes = resolverArchivosPdxEnOrden(
      nombresArchivos,
      [...listaNombresPdx, ...listaNombresPde, ...listaNombresCrc, ...listaNombresOpf],
      [`${codigoCarpeta}.pdf`, nombreLdpObjetivo, archivoFomagNombre],
      contextoVariables
    );

    const nombreObjetivoFactura = buscarNombrePdfFacturaEnCarpeta(
      nombresArchivos,
      codigoCarpeta,
      prefijosDisponibles,
      nit,
      mascara,
      prefijo,
      reservadosSoportes
    );
    const nuevoNombrePdf = construirNuevoNombreFactura(
      prefijo,
      nit,
      codigoCarpeta,
      mascara
    );
    const nombrePdxObjetivo = construirNombrePdx(nit, codigoCarpeta);
    const nombrePdeObjetivo = construirNombrePde(nit, codigoCarpeta);
    const nombreCrcObjetivo = construirNombreCrc(nit, codigoCarpeta);
    const nombreOpfObjetivo = construirNombreOpf(nit, codigoCarpeta);

    const archivoPdxExistente = buscarConsolidadoExistenteEnCarpeta(
      nombresArchivos,
      'PDX',
      nombrePdxObjetivo,
      codigoCarpeta,
      false
    );
    const archivoPdeExistente = buscarConsolidadoExistenteEnCarpeta(
      nombresArchivos,
      'PDE',
      nombrePdeObjetivo,
      codigoCarpeta,
      false
    );
    const archivoCrcExistente = buscarConsolidadoExistenteEnCarpeta(
      nombresArchivos,
      'CRC',
      nombreCrcObjetivo,
      codigoCarpeta,
      false
    );
    const archivoOpfExistente = buscarConsolidadoExistenteEnCarpeta(
      nombresArchivos,
      'OPF',
      nombreOpfObjetivo,
      codigoCarpeta,
      false
    );
    const tienePdxGenerado = Boolean(archivoPdxExistente);
    const tienePdeGenerado = Boolean(archivoPdeExistente);
    const tieneCrcGenerado = Boolean(archivoCrcExistente);
    const tieneOpfGenerado = Boolean(archivoOpfExistente);

    const excluidosBase = [
      nombreObjetivoFactura || '',
      nuevoNombrePdf,
      nombrePdxObjetivo,
      nombrePdeObjetivo,
      nombreCrcObjetivo,
      nombreOpfObjetivo,
      archivoPdxExistente || '',
      archivoPdeExistente || '',
      archivoCrcExistente || '',
      archivoOpfExistente || '',
      nombreLdpObjetivo,
      archivoFomagNombre,
    ];

    const {
      pdx: archivosPdxOrdenados,
      pde: archivosPdeOrdenados,
      crc: archivosCrcOrdenados,
      opf: archivosOpfOrdenados,
    } = resolverGruposConsolidadosEnOrden(
      nombresArchivos,
      {
        pdx: listaNombresPdx,
        pde: listaNombresPde,
        crc: listaNombresCrc,
        opf: listaNombresOpf,
      },
      excluidosBase,
      contextoVariables
    );

    const archivosXmlEnCarpeta = nombresArchivos.filter(esArchivoXml);
    const planXml = planificarRenombradoXmlEnCarpeta(
      archivosXmlEnCarpeta,
      modoXml,
      nit,
      codigoCarpeta
    );
    const parXmlPrincipal = planXml[0];
    const xmlPendiente = planXml.some((p) => p.origen.trim() !== p.destino.trim());

    if (
      nombreObjetivoFactura ||
      archivosXmlEnCarpeta.length > 0 ||
      archivosPdxOrdenados.length > 0 ||
      archivosPdeOrdenados.length > 0 ||
      archivosCrcOrdenados.length > 0 ||
      archivosOpfOrdenados.length > 0 ||
      tienePdxGenerado ||
      tienePdeGenerado ||
      tieneCrcGenerado ||
      tieneOpfGenerado ||
      tieneFomag
    ) {
      let tamanoLegible = archivosXmlEnCarpeta.length > 0 ? 'XML' : 'SOPORTES';
      if (nombreObjetivoFactura) {
        const entradaPdf = archivos.find((a) => a.nombre === nombreObjetivoFactura)!;
        const fileObj = await entradaPdf.handle.getFile();
        tamanoLegible = formatearBytes(fileObj.size);
      } else if (parXmlPrincipal) {
        const entradaXml = archivos.find((a) => a.nombre === parXmlPrincipal.origen);
        if (entradaXml) {
          const fileXml = await entradaXml.handle.getFile();
          tamanoLegible = formatearBytes(fileXml.size);
        }
      }

      const facturaPendiente = nombreObjetivoFactura
        ? !yaTieneNombreFinal(nombreObjetivoFactura, nuevoNombrePdf)
        : false;

      const id = `fs-${rutaAcumulada}-${codigoCarpeta}`;
      subdirectoriosPorItem.set(id, dirHandle);

      acumulador.push({
        id,
        codigoFactura: codigoCarpeta,
        nombreCarpeta: dirHandle.name,
        rutaCarpeta: rutaAcumulada,
        archivosEnCarpeta: nombresArchivos,
        archivoPdfOriginal: nombreObjetivoFactura || '',
        rutaPdfOriginal: nombreObjetivoFactura
          ? `${rutaAcumulada}\\${nombreObjetivoFactura}`
          : '',
        nuevoNombrePdf: nombreObjetivoFactura
          ? nuevoNombrePdf
          : parXmlPrincipal
          ? parXmlPrincipal.destino
          : archivosPdxOrdenados.length > 0
          ? nombrePdxObjetivo
          : archivosPdeOrdenados.length > 0
          ? nombrePdeObjetivo
          : archivosCrcOrdenados.length > 0
          ? nombreCrcObjetivo
          : nombreOpfObjetivo,
        rutaPdfNuevo: nombreObjetivoFactura ? `${rutaAcumulada}\\${nuevoNombrePdf}` : '',
        archivosXmlEnCarpeta,
        archivoXmlOriginal: parXmlPrincipal ? parXmlPrincipal.origen : '',
        rutaXmlOriginal: parXmlPrincipal
          ? `${rutaAcumulada}\\${parXmlPrincipal.origen}`
          : '',
        nuevoNombreXml: parXmlPrincipal ? parXmlPrincipal.destino : '',
        rutaXmlNuevo: parXmlPrincipal
          ? `${rutaAcumulada}\\${parXmlPrincipal.destino}`
          : '',
        xmlRenombrado: false,
        tieneFomag,
        fomagCopiado: false,
        nombreLdpObjetivo,
        archivosPdxOrdenados,
        nombrePdxObjetivo,
        tienePdxGenerado,
        archivoPdxExistente,
        pdxUnido: false,
        archivosPdeOrdenados,
        nombrePdeObjetivo,
        tienePdeGenerado,
        archivoPdeExistente,
        pdeUnido: false,
        archivosCrcOrdenados,
        nombreCrcObjetivo,
        tieneCrcGenerado,
        archivoCrcExistente,
        crcUnido: false,
        archivosOpfOrdenados,
        nombreOpfObjetivo,
        tieneOpfGenerado,
        archivoOpfExistente,
        opfUnido: false,
        estado: facturaPendiente || xmlPendiente ? 'PENDIENTE' : 'OMITIDO',
        tamanoLegible,
      });
    }
  } else {
    const pdxConFactura = listaNombresPdx.filter(patronContieneVariableFactura);
    const pdeConFactura = listaNombresPde.filter(patronContieneVariableFactura);
    const crcConFactura = listaNombresCrc.filter(patronContieneVariableFactura);
    const opfConFactura = listaNombresOpf.filter(patronContieneVariableFactura);

    const xmlPorCodigo = new Map<string, string[]>();
    for (const n of nombresArchivos) {
      const codXml = extraerCodigoFacturaDeXml(n);
      if (codXml) {
        const arr = xmlPorCodigo.get(codXml) || [];
        arr.push(n);
        xmlPorCodigo.set(codXml, arr);
      }
    }

    for (const arch of archivos) {
      const codigoExacto = extraerCodigoDePdfExacto(arch.nombre);
      if (!codigoExacto) continue;

      const fileObj = await arch.handle.getFile();
      const nuevoNombrePdf = construirNuevoNombreFactura(
        prefijo,
        nit,
        codigoExacto,
        mascara
      );
      const xmlAsociados = xmlPorCodigo.get(codigoExacto) || [];
      xmlPorCodigo.delete(codigoExacto);
      const planXml = planificarRenombradoXmlEnCarpeta(
        xmlAsociados,
        modoXml,
        nit,
        codigoExacto
      );
      const parXmlPrincipal = planXml[0];
      const xmlPendiente = planXml.some((p) => p.origen.trim() !== p.destino.trim());

      const nombrePdxObjetivo = construirNombrePdx(nit, codigoExacto);
      const nombrePdeObjetivo = construirNombrePde(nit, codigoExacto);
      const nombreCrcObjetivo = construirNombreCrc(nit, codigoExacto);
      const nombreOpfObjetivo = construirNombreOpf(nit, codigoExacto);
      const nombreLdpObjetivo = construirNombreLdp(nit, codigoExacto);
      const tieneFomagFactura = nombresArchivos.some(
        (n) => n.trim().toUpperCase() === nombreLdpObjetivo.toUpperCase()
      );
      const archPdxExPlano = buscarConsolidadoExistenteEnCarpeta(
        nombresArchivos,
        'PDX',
        nombrePdxObjetivo,
        codigoExacto,
        true
      );
      const archPdeExPlano = buscarConsolidadoExistenteEnCarpeta(
        nombresArchivos,
        'PDE',
        nombrePdeObjetivo,
        codigoExacto,
        true
      );
      const archCrcExPlano = buscarConsolidadoExistenteEnCarpeta(
        nombresArchivos,
        'CRC',
        nombreCrcObjetivo,
        codigoExacto,
        true
      );
      const archOpfExPlano = buscarConsolidadoExistenteEnCarpeta(
        nombresArchivos,
        'OPF',
        nombreOpfObjetivo,
        codigoExacto,
        true
      );
      const contextoPlano = { codigoFactura: codigoExacto, nit, prefijo };
      const excluidosPlano = [
        arch.nombre,
        nuevoNombrePdf,
        nombrePdxObjetivo,
        nombrePdeObjetivo,
        nombreCrcObjetivo,
        nombreOpfObjetivo,
        archPdxExPlano || '',
        archPdeExPlano || '',
        archCrcExPlano || '',
        archOpfExPlano || '',
        nombreLdpObjetivo,
        archivoFomagNombre,
      ];
      const {
        pdx: archivosPdxOrdenados,
        pde: archivosPdeOrdenados,
        crc: archivosCrcOrdenados,
        opf: archivosOpfOrdenados,
      } = resolverGruposConsolidadosEnOrden(
        nombresArchivos,
        {
          pdx: pdxConFactura,
          pde: pdeConFactura,
          crc: crcConFactura,
          opf: opfConFactura,
        },
        excluidosPlano,
        contextoPlano
      );

      const id = `fs-${rutaAcumulada}-${arch.nombre}`;
      subdirectoriosPorItem.set(id, dirHandle);

      acumulador.push({
        id,
        codigoFactura: codigoExacto,
        nombreCarpeta: dirHandle.name,
        rutaCarpeta: rutaAcumulada,
        archivosEnCarpeta: nombresArchivos,
        archivoPdfOriginal: arch.nombre,
        rutaPdfOriginal: `${rutaAcumulada}\\${arch.nombre}`,
        nuevoNombrePdf,
        rutaPdfNuevo: `${rutaAcumulada}\\${nuevoNombrePdf}`,
        archivosXmlEnCarpeta: xmlAsociados,
        archivoXmlOriginal: parXmlPrincipal ? parXmlPrincipal.origen : '',
        rutaXmlOriginal: parXmlPrincipal
          ? `${rutaAcumulada}\\${parXmlPrincipal.origen}`
          : '',
        nuevoNombreXml: parXmlPrincipal ? parXmlPrincipal.destino : '',
        rutaXmlNuevo: parXmlPrincipal
          ? `${rutaAcumulada}\\${parXmlPrincipal.destino}`
          : '',
        xmlRenombrado: false,
        tieneFomag: tieneFomagFactura,
        fomagCopiado: false,
        nombreLdpObjetivo,
        archivosPdxOrdenados,
        nombrePdxObjetivo,
        tienePdxGenerado: Boolean(archPdxExPlano),
        archivoPdxExistente: archPdxExPlano,
        pdxUnido: false,
        archivosPdeOrdenados,
        nombrePdeObjetivo,
        tienePdeGenerado: Boolean(archPdeExPlano),
        archivoPdeExistente: archPdeExPlano,
        pdeUnido: false,
        archivosCrcOrdenados,
        nombreCrcObjetivo,
        tieneCrcGenerado: Boolean(archCrcExPlano),
        archivoCrcExistente: archCrcExPlano,
        crcUnido: false,
        archivosOpfOrdenados,
        nombreOpfObjetivo,
        tieneOpfGenerado: Boolean(archOpfExPlano),
        archivoOpfExistente: archOpfExPlano,
        opfUnido: false,
        estado:
          !yaTieneNombreFinal(arch.nombre, nuevoNombrePdf) || xmlPendiente
            ? 'PENDIENTE'
            : 'OMITIDO',
        tamanoLegible: formatearBytes(fileObj.size),
      });
    }

    for (const [codigoXml, xmlSueltos] of xmlPorCodigo.entries()) {
      const planXml = planificarRenombradoXmlEnCarpeta(xmlSueltos, modoXml, nit, codigoXml);
      const parXml = planXml[0];
      if (!parXml) continue;
      const xmlPendiente = planXml.some((p) => p.origen.trim() !== p.destino.trim());
      const archXml = archivos.find((a) => a.nombre === parXml.origen);
      const tamXml = archXml ? formatearBytes((await archXml.handle.getFile()).size) : 'XML';
      const nombreLdpXml = construirNombreLdp(nit, codigoXml);
      const tieneFomagXml = nombresArchivos.some(
        (n) => n.trim().toUpperCase() === nombreLdpXml.toUpperCase()
      );
      const id = `fs-${rutaAcumulada}-xml-${codigoXml}`;
      subdirectoriosPorItem.set(id, dirHandle);

      acumulador.push({
        id,
        codigoFactura: codigoXml,
        nombreCarpeta: dirHandle.name,
        rutaCarpeta: rutaAcumulada,
        archivosEnCarpeta: nombresArchivos,
        archivoPdfOriginal: '',
        rutaPdfOriginal: '',
        nuevoNombrePdf: parXml.destino,
        rutaPdfNuevo: '',
        archivosXmlEnCarpeta: xmlSueltos,
        archivoXmlOriginal: parXml.origen,
        rutaXmlOriginal: `${rutaAcumulada}\\${parXml.origen}`,
        nuevoNombreXml: parXml.destino,
        rutaXmlNuevo: `${rutaAcumulada}\\${parXml.destino}`,
        xmlRenombrado: false,
        tieneFomag: tieneFomagXml,
        fomagCopiado: false,
        nombreLdpObjetivo: nombreLdpXml,
        archivosPdxOrdenados: [],
        nombrePdxObjetivo: construirNombrePdx(nit, codigoXml),
        tienePdxGenerado: false,
        pdxUnido: false,
        archivosPdeOrdenados: [],
        nombrePdeObjetivo: construirNombrePde(nit, codigoXml),
        tienePdeGenerado: false,
        pdeUnido: false,
        archivosCrcOrdenados: [],
        nombreCrcObjetivo: construirNombreCrc(nit, codigoXml),
        tieneCrcGenerado: false,
        crcUnido: false,
        archivosOpfOrdenados: [],
        nombreOpfObjetivo: construirNombreOpf(nit, codigoXml),
        tieneOpfGenerado: false,
        opfUnido: false,
        estado: xmlPendiente ? 'PENDIENTE' : 'OMITIDO',
        tamanoLegible: tamXml,
      });
    }
  }

  subcarpetas.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
  for (const sub of subcarpetas) {
    await recorrerDirectorioHandle(
      sub.handle,
      `${rutaAcumulada}\\${sub.nombre}`,
      prefijo,
      nit,
      mascara,
      archivoFomagNombre,
      prefijosDisponibles,
      listaNombresPdx,
      listaNombresPde,
      listaNombresCrc,
      listaNombresOpf,
      modoXml,
      acumulador
    );
  }
}

function procesarArchivosWebkit(
  archivos: File[],
  prefijo: string,
  nit: string,
  mascara: string,
  archivoFomagNombre: string,
  prefijosDisponibles: string[],
  listaNombresPdx: string[],
  listaNombresPde: string[],
  listaNombresCrc: string[],
  listaNombresOpf: string[],
  modoXml: ModoRenombradoXml
): ItemFactura[] {
  const porCarpeta = new Map<string, File[]>();
  for (const file of archivos) {
    const rel = file.webkitRelativePath || file.name;
    const partes = rel.split('/');
    partes.pop();
    const carpeta = partes.join('\\') || etiquetaFallbackDirectorio;
    const lista = porCarpeta.get(carpeta) || [];
    lista.push(file);
    porCarpeta.set(carpeta, lista);
  }

  const resultados: ItemFactura[] = [];
  const carpetasOrdenadas = Array.from(porCarpeta.keys()).sort((a, b) =>
    a.localeCompare(b, 'es', { numeric: true })
  );

  for (const rutaCarpeta of carpetasOrdenadas) {
    const listaArchivos = porCarpeta.get(rutaCarpeta) || [];
    const nombres = listaArchivos.map((f) => f.name);
    const segmentos = rutaCarpeta.split('\\');
    const nombreCarpeta = segmentos[segmentos.length - 1] || rutaCarpeta;

    const codigoCarpeta = extraerCodigoFactura(nombreCarpeta);
    if (codigoCarpeta) {
      const nombreLdpObjetivo = construirNombreLdp(nit, codigoCarpeta);
      const tieneFomag = nombres.some(
        (n) => n.trim().toUpperCase() === nombreLdpObjetivo.toUpperCase()
      );
      const contextoVariables = {
        codigoFactura: codigoCarpeta,
        nit,
        prefijo,
      };
      const reservadosSoportes = resolverArchivosPdxEnOrden(
        nombres,
        [...listaNombresPdx, ...listaNombresPde, ...listaNombresCrc, ...listaNombresOpf],
        [`${codigoCarpeta}.pdf`, nombreLdpObjetivo, archivoFomagNombre],
        contextoVariables
      );

      const nombreObjetivo = buscarNombrePdfFacturaEnCarpeta(
        nombres,
        codigoCarpeta,
        prefijosDisponibles,
        nit,
        mascara,
        prefijo,
        reservadosSoportes
      );
      const nuevoNombrePdf = construirNuevoNombreFactura(
        prefijo,
        nit,
        codigoCarpeta,
        mascara
      );
      const nombrePdxObjetivo = construirNombrePdx(nit, codigoCarpeta);
      const nombrePdeObjetivo = construirNombrePde(nit, codigoCarpeta);
      const nombreCrcObjetivo = construirNombreCrc(nit, codigoCarpeta);
      const nombreOpfObjetivo = construirNombreOpf(nit, codigoCarpeta);

      const archivoPdxExistente = buscarConsolidadoExistenteEnCarpeta(
        nombres,
        'PDX',
        nombrePdxObjetivo,
        codigoCarpeta,
        false
      );
      const archivoPdeExistente = buscarConsolidadoExistenteEnCarpeta(
        nombres,
        'PDE',
        nombrePdeObjetivo,
        codigoCarpeta,
        false
      );
      const archivoCrcExistente = buscarConsolidadoExistenteEnCarpeta(
        nombres,
        'CRC',
        nombreCrcObjetivo,
        codigoCarpeta,
        false
      );
      const archivoOpfExistente = buscarConsolidadoExistenteEnCarpeta(
        nombres,
        'OPF',
        nombreOpfObjetivo,
        codigoCarpeta,
        false
      );
      const tienePdxGenerado = Boolean(archivoPdxExistente);
      const tienePdeGenerado = Boolean(archivoPdeExistente);
      const tieneCrcGenerado = Boolean(archivoCrcExistente);
      const tieneOpfGenerado = Boolean(archivoOpfExistente);

      const excluidosBase = [
        nombreObjetivo || '',
        nuevoNombrePdf,
        nombrePdxObjetivo,
        nombrePdeObjetivo,
        nombreCrcObjetivo,
        nombreOpfObjetivo,
        archivoPdxExistente || '',
        archivoPdeExistente || '',
        archivoCrcExistente || '',
        archivoOpfExistente || '',
        nombreLdpObjetivo,
        archivoFomagNombre,
      ];
      const {
        pdx: archivosPdxOrdenados,
        pde: archivosPdeOrdenados,
        crc: archivosCrcOrdenados,
        opf: archivosOpfOrdenados,
      } = resolverGruposConsolidadosEnOrden(
        nombres,
        {
          pdx: listaNombresPdx,
          pde: listaNombresPde,
          crc: listaNombresCrc,
          opf: listaNombresOpf,
        },
        excluidosBase,
        contextoVariables
      );

      const archivosXmlEnCarpeta = nombres.filter(esArchivoXml);
      const planXml = planificarRenombradoXmlEnCarpeta(
        archivosXmlEnCarpeta,
        modoXml,
        nit,
        codigoCarpeta
      );
      const parXmlPrincipal = planXml[0];
      const xmlPendiente = planXml.some((p) => p.origen.trim() !== p.destino.trim());

      if (
        nombreObjetivo ||
        archivosXmlEnCarpeta.length > 0 ||
        archivosPdxOrdenados.length > 0 ||
        archivosPdeOrdenados.length > 0 ||
        archivosCrcOrdenados.length > 0 ||
        archivosOpfOrdenados.length > 0 ||
        tienePdxGenerado ||
        tienePdeGenerado ||
        tieneCrcGenerado ||
        tieneOpfGenerado ||
        tieneFomag
      ) {
        const archivoPdf = nombreObjetivo
          ? listaArchivos.find((f) => f.name === nombreObjetivo)
          : undefined;
        const archivoXmlObj = parXmlPrincipal
          ? listaArchivos.find((f) => f.name === parXmlPrincipal.origen)
          : undefined;
        const facturaPendiente = archivoPdf
          ? !yaTieneNombreFinal(archivoPdf.name, nuevoNombrePdf)
          : false;

        resultados.push({
          id: `wk-${rutaCarpeta}-${codigoCarpeta}`,
          codigoFactura: codigoCarpeta,
          nombreCarpeta,
          rutaCarpeta,
          archivosEnCarpeta: nombres,
          archivoPdfOriginal: archivoPdf ? archivoPdf.name : '',
          rutaPdfOriginal: archivoPdf ? `${rutaCarpeta}\\${archivoPdf.name}` : '',
          nuevoNombrePdf: archivoPdf
            ? nuevoNombrePdf
            : parXmlPrincipal
            ? parXmlPrincipal.destino
            : archivosPdxOrdenados.length > 0
            ? nombrePdxObjetivo
            : archivosPdeOrdenados.length > 0
            ? nombrePdeObjetivo
            : archivosCrcOrdenados.length > 0
            ? nombreCrcObjetivo
            : nombreOpfObjetivo,
          rutaPdfNuevo: archivoPdf ? `${rutaCarpeta}\\${nuevoNombrePdf}` : '',
          archivosXmlEnCarpeta,
          archivoXmlOriginal: parXmlPrincipal ? parXmlPrincipal.origen : '',
          rutaXmlOriginal: parXmlPrincipal
            ? `${rutaCarpeta}\\${parXmlPrincipal.origen}`
            : '',
          nuevoNombreXml: parXmlPrincipal ? parXmlPrincipal.destino : '',
          rutaXmlNuevo: parXmlPrincipal
            ? `${rutaCarpeta}\\${parXmlPrincipal.destino}`
            : '',
          xmlRenombrado: false,
          tieneFomag,
          fomagCopiado: false,
          nombreLdpObjetivo,
          archivosPdxOrdenados,
          nombrePdxObjetivo,
          tienePdxGenerado,
          archivoPdxExistente,
          pdxUnido: false,
          archivosPdeOrdenados,
          nombrePdeObjetivo,
          tienePdeGenerado,
          archivoPdeExistente,
          pdeUnido: false,
          archivosCrcOrdenados,
          nombreCrcObjetivo,
          tieneCrcGenerado,
          archivoCrcExistente,
          crcUnido: false,
          archivosOpfOrdenados,
          nombreOpfObjetivo,
          tieneOpfGenerado,
          archivoOpfExistente,
          opfUnido: false,
          estado: facturaPendiente || xmlPendiente ? 'PENDIENTE' : 'OMITIDO',
          tamanoLegible: archivoPdf
            ? formatearBytes(archivoPdf.size)
            : archivoXmlObj
            ? formatearBytes(archivoXmlObj.size)
            : 'SOPORTES',
        });
      }
    } else {
      const pdxConFactura = listaNombresPdx.filter(patronContieneVariableFactura);
      const pdeConFactura = listaNombresPde.filter(patronContieneVariableFactura);
      const crcConFactura = listaNombresCrc.filter(patronContieneVariableFactura);
      const opfConFactura = listaNombresOpf.filter(patronContieneVariableFactura);

      const xmlPorCodigo = new Map<string, string[]>();
      for (const n of nombres) {
        const codXml = extraerCodigoFacturaDeXml(n);
        if (codXml) {
          const arr = xmlPorCodigo.get(codXml) || [];
          arr.push(n);
          xmlPorCodigo.set(codXml, arr);
        }
      }

      for (const f of listaArchivos) {
        const codigoExacto = extraerCodigoDePdfExacto(f.name);
        if (!codigoExacto) continue;

        const nuevoNombrePdf = construirNuevoNombreFactura(
          prefijo,
          nit,
          codigoExacto,
          mascara
        );
        const xmlAsociados = xmlPorCodigo.get(codigoExacto) || [];
        xmlPorCodigo.delete(codigoExacto);
        const planXml = planificarRenombradoXmlEnCarpeta(
          xmlAsociados,
          modoXml,
          nit,
          codigoExacto
        );
        const parXmlPrincipal = planXml[0];
        const xmlPendiente = planXml.some((p) => p.origen.trim() !== p.destino.trim());

        const nombrePdxObjetivo = construirNombrePdx(nit, codigoExacto);
        const nombrePdeObjetivo = construirNombrePde(nit, codigoExacto);
        const nombreCrcObjetivo = construirNombreCrc(nit, codigoExacto);
        const nombreOpfObjetivo = construirNombreOpf(nit, codigoExacto);
        const nombreLdpFac = construirNombreLdp(nit, codigoExacto);
        const tieneFomagFac = nombres.some(
          (n) => n.trim().toUpperCase() === nombreLdpFac.toUpperCase()
        );
        const archPdxExWk = buscarConsolidadoExistenteEnCarpeta(
          nombres,
          'PDX',
          nombrePdxObjetivo,
          codigoExacto,
          true
        );
        const archPdeExWk = buscarConsolidadoExistenteEnCarpeta(
          nombres,
          'PDE',
          nombrePdeObjetivo,
          codigoExacto,
          true
        );
        const archCrcExWk = buscarConsolidadoExistenteEnCarpeta(
          nombres,
          'CRC',
          nombreCrcObjetivo,
          codigoExacto,
          true
        );
        const archOpfExWk = buscarConsolidadoExistenteEnCarpeta(
          nombres,
          'OPF',
          nombreOpfObjetivo,
          codigoExacto,
          true
        );
        const contextoPlano = { codigoFactura: codigoExacto, nit, prefijo };
        const excluidosPlano = [
          f.name,
          nuevoNombrePdf,
          nombrePdxObjetivo,
          nombrePdeObjetivo,
          nombreCrcObjetivo,
          nombreOpfObjetivo,
          archPdxExWk || '',
          archPdeExWk || '',
          archCrcExWk || '',
          archOpfExWk || '',
          nombreLdpFac,
          archivoFomagNombre,
        ];
        const {
          pdx: archivosPdxOrdenados,
          pde: archivosPdeOrdenados,
          crc: archivosCrcOrdenados,
          opf: archivosOpfOrdenados,
        } = resolverGruposConsolidadosEnOrden(
          nombres,
          {
            pdx: pdxConFactura,
            pde: pdeConFactura,
            crc: crcConFactura,
            opf: opfConFactura,
          },
          excluidosPlano,
          contextoPlano
        );

        resultados.push({
          id: `wk-${rutaCarpeta}-${f.name}`,
          codigoFactura: codigoExacto,
          nombreCarpeta,
          rutaCarpeta,
          archivosEnCarpeta: nombres,
          archivoPdfOriginal: f.name,
          rutaPdfOriginal: `${rutaCarpeta}\\${f.name}`,
          nuevoNombrePdf,
          rutaPdfNuevo: `${rutaCarpeta}\\${nuevoNombrePdf}`,
          archivosXmlEnCarpeta: xmlAsociados,
          archivoXmlOriginal: parXmlPrincipal ? parXmlPrincipal.origen : '',
          rutaXmlOriginal: parXmlPrincipal
            ? `${rutaCarpeta}\\${parXmlPrincipal.origen}`
            : '',
          nuevoNombreXml: parXmlPrincipal ? parXmlPrincipal.destino : '',
          rutaXmlNuevo: parXmlPrincipal
            ? `${rutaCarpeta}\\${parXmlPrincipal.destino}`
            : '',
          xmlRenombrado: false,
          tieneFomag: tieneFomagFac,
          fomagCopiado: false,
          nombreLdpObjetivo: nombreLdpFac,
          archivosPdxOrdenados,
          nombrePdxObjetivo,
          tienePdxGenerado: Boolean(archPdxExWk),
          archivoPdxExistente: archPdxExWk,
          pdxUnido: false,
          archivosPdeOrdenados,
          nombrePdeObjetivo,
          tienePdeGenerado: Boolean(archPdeExWk),
          archivoPdeExistente: archPdeExWk,
          pdeUnido: false,
          archivosCrcOrdenados,
          nombreCrcObjetivo,
          tieneCrcGenerado: Boolean(archCrcExWk),
          archivoCrcExistente: archCrcExWk,
          crcUnido: false,
          archivosOpfOrdenados,
          nombreOpfObjetivo,
          tieneOpfGenerado: Boolean(archOpfExWk),
          archivoOpfExistente: archOpfExWk,
          opfUnido: false,
          estado:
            !yaTieneNombreFinal(f.name, nuevoNombrePdf) || xmlPendiente
              ? 'PENDIENTE'
              : 'OMITIDO',
          tamanoLegible: formatearBytes(f.size),
        });
      }

      for (const [codigoXml, xmlSueltos] of xmlPorCodigo.entries()) {
        const planXml = planificarRenombradoXmlEnCarpeta(xmlSueltos, modoXml, nit, codigoXml);
        const parXml = planXml[0];
        if (!parXml) continue;
        const xmlPendiente = planXml.some((p) => p.origen.trim() !== p.destino.trim());
        const archXml = listaArchivos.find((x) => x.name === parXml.origen);

        const nombreLdpXml = construirNombreLdp(nit, codigoXml);
        const tieneFomagXml = nombres.some(
          (n) => n.trim().toUpperCase() === nombreLdpXml.toUpperCase()
        );

        resultados.push({
          id: `wk-${rutaCarpeta}-xml-${codigoXml}`,
          codigoFactura: codigoXml,
          nombreCarpeta,
          rutaCarpeta,
          archivosEnCarpeta: nombres,
          archivoPdfOriginal: '',
          rutaPdfOriginal: '',
          nuevoNombrePdf: parXml.destino,
          rutaPdfNuevo: '',
          archivosXmlEnCarpeta: xmlSueltos,
          archivoXmlOriginal: parXml.origen,
          rutaXmlOriginal: `${rutaCarpeta}\\${parXml.origen}`,
          nuevoNombreXml: parXml.destino,
          rutaXmlNuevo: `${rutaCarpeta}\\${parXml.destino}`,
          xmlRenombrado: false,
          tieneFomag: tieneFomagXml,
          fomagCopiado: false,
          nombreLdpObjetivo: nombreLdpXml,
          archivosPdxOrdenados: [],
          nombrePdxObjetivo: construirNombrePdx(nit, codigoXml),
          tienePdxGenerado: false,
          pdxUnido: false,
          archivosPdeOrdenados: [],
          nombrePdeObjetivo: construirNombrePde(nit, codigoXml),
          tienePdeGenerado: false,
          pdeUnido: false,
          archivosCrcOrdenados: [],
          nombreCrcObjetivo: construirNombreCrc(nit, codigoXml),
          tieneCrcGenerado: false,
          crcUnido: false,
          archivosOpfOrdenados: [],
          nombreOpfObjetivo: construirNombreOpf(nit, codigoXml),
          tieneOpfGenerado: false,
          opfUnido: false,
          estado: xmlPendiente ? 'PENDIENTE' : 'OMITIDO',
          tamanoLegible: archXml ? formatearBytes(archXml.size) : 'XML',
        });
      }
    }
  }

  return resultados;
}

function base64ABlobPdf(dataUrl: string): Blob {
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const binario = atob(base64);
  const buffer = new ArrayBuffer(binario.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binario.length; i++) {
    bytes[i] = binario.charCodeAt(i);
  }
  return new Blob([buffer], { type: 'application/pdf' });
}

function base64AUint8Array(b64: string): Uint8Array {
  const limpio = b64.includes(',') ? b64.split(',')[1] : b64;
  const bin = atob(limpio);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayABase64(bytes: Uint8Array): string {
  let binario = '';
  const paso = 0x8000;
  for (let i = 0; i < bytes.length; i += paso) {
    binario += String.fromCharCode(...bytes.subarray(i, i + paso));
  }
  return btoa(binario);
}

/**
 * Combina el PDF consolidado existente (si `unirConExistente` está activo) con
 * la lista ordenada de nuevos PDFs. Para PDE con clasificación RIPS, garantiza
 * que toda Autorización quede SIEMPRE de primero y ADRES/Cédula SIEMPRE de último.
 */
function combinarOrdenConExistente(
  prefijoConsolidado: TipoConsolidadoClinico,
  nombresOrdenados: string[],
  basePrevio: string,
  clasificacionPde?: Record<string, CategoriaSoportePde>
): string[] {
  if (!basePrevio) return nombresOrdenados;
  const sinDuplicado = nombresOrdenados.filter(
    (n) => n.trim().toUpperCase() !== basePrevio.toUpperCase()
  );

  if (prefijoConsolidado === 'PDE' && clasificacionPde) {
    const autorizaciones = sinDuplicado.filter(
      (n) =>
        clasificacionPde[n] === 'AUTORIZACION_RIPS' ||
        clasificacionPde[n] === 'AUTORIZACION'
    );
    const intermedios = sinDuplicado.filter(
      (n) =>
        clasificacionPde[n] !== 'AUTORIZACION_RIPS' &&
        clasificacionPde[n] !== 'AUTORIZACION' &&
        clasificacionPde[n] !== 'ADRES' &&
        clasificacionPde[n] !== 'CEDULA'
    );
    const finales = sinDuplicado.filter(
      (n) => clasificacionPde[n] === 'ADRES' || clasificacionPde[n] === 'CEDULA'
    );
    return [...autorizaciones, basePrevio, ...intermedios, ...finales];
  }

  return [basePrevio, ...sinDuplicado];
}

/**
 * Une, comprime y reemplaza en un HandleDirectorio el consolidado PDX o PDE
 */
async function unirYGuardarEnDirHandle(
  dirHandle: HandleDirectorio,
  tipo: TipoConsolidadoClinico,
  codigoFactura: string,
  archivosOrdenados: string[],
  nombreObjetivo: string,
  nivelCompresion: NivelCompresionPdx,
  conservarOriginales: boolean,
  tamanoHoja: TamanoHojaUnificacionPdf = 'CARTA',
  unirConExistente: boolean = false,
  escalaGrises: boolean = false,
  clasificacionPde?: Record<string, CategoriaSoportePde>,
  postProcesarPdfPde?: (bytesPdf: Uint8Array) => Promise<Uint8Array>
): Promise<string | undefined> {
  const nombresEnDir: string[] = [];
  for await (const [nombreExistente, entryExistente] of dirHandle.entries()) {
    if (entryExistente.kind === 'file') {
      nombresEnDir.push(nombreExistente);
    }
  }

  const esSubcarpetaFc = esCarpetaFactura(dirHandle.name);
  const previoExistente = buscarConsolidadoExistenteEnCarpeta(
    nombresEnDir,
    tipo,
    nombreObjetivo,
    codigoFactura,
    !esSubcarpetaFc
  );

  // Si ya existe un consolidado previo y unirConExistente es false, se reemplazará (elimina el anterior y genera el nuevo)
  const entradas: { nombre: string; bytes: Uint8Array }[] = [];
  const ordenFinal = combinarOrdenConExistente(
    tipo,
    archivosOrdenados,
    previoExistente && unirConExistente ? previoExistente : '',
    clasificacionPde
  );

  for (const nom of ordenFinal) {
    const h = await dirHandle.getFileHandle(nom);
    const f = await h.getFile();
    const ab = await f.arrayBuffer();
    entradas.push({ nombre: nom, bytes: new Uint8Array(ab) });
  }

  let pdfComprimido = await unirYComprimirPdfsPdx(
    entradas,
    nivelCompresion,
    tamanoHoja,
    escalaGrises
  );
  if (tipo === 'PDE' && postProcesarPdfPde && pdfComprimido.byteLength > 64) {
    pdfComprimido = await postProcesarPdfPde(pdfComprimido);
  }
  if (pdfComprimido.byteLength <= 64) return undefined;

  const previosAEliminar: string[] = [];
  for await (const [nombreExistente, entryExistente] of dirHandle.entries()) {
    if (
      entryExistente.kind === 'file' &&
      (nombreExistente.trim().toUpperCase() === nombreObjetivo.trim().toUpperCase() ||
        esConsolidadoPdxPrevio(
          nombreExistente,
          esSubcarpetaFc ? undefined : codigoFactura,
          tipo
        ))
    ) {
      previosAEliminar.push(nombreExistente);
    }
  }
  for (const previo of previosAEliminar) {
    await dirHandle.removeEntry(previo);
  }

  const bufferSalida = new ArrayBuffer(pdfComprimido.byteLength);
  new Uint8Array(bufferSalida).set(pdfComprimido);
  const blobSalida = new Blob([bufferSalida], { type: 'application/pdf' });

  const handleSalida = await dirHandle.getFileHandle(nombreObjetivo, { create: true });
  const writer = await handleSalida.createWritable();
  await writer.write(blobSalida);
  await writer.close();

  if (!conservarOriginales) {
    for (const nombreOrig of archivosOrdenados) {
      if (nombreOrig.trim().toUpperCase() !== nombreObjetivo.trim().toUpperCase()) {
        await dirHandle.removeEntry(nombreOrig);
      }
    }
  }

  return formatearBytes(pdfComprimido.byteLength);
}

/**
 * Ejecuta en cada carpeta el renombramiento de factura, consolidación PDX,
 * consolidación PDE e inyección LDP según los checks activos.
 */
export async function ejecutarRenombramiento(
  item: ItemFactura,
  fomagActivo: boolean,
  archivoFomagRuta: string,
  _archivoFomagNombre: string,
  archivoFomagBase64?: string,
  opciones: OpcionesEjecucionConsolidados = {
    pdxActivo: false,
    pdeActivo: false,
    crcActivo: false,
    nivelCompresion: 'equilibrada',
    conservarOriginales: false,
  }
): Promise<ResultadoEjecucionFactura> {
  const modoXmlEfectivo: ModoRenombradoXml = opciones.modoXml || 'FC';
  const nitEfectivo = opciones.nit ?? '';
  const nombreLdpDestino =
    item.nombreLdpObjetivo || construirNombreLdp(nitEfectivo, item.codigoFactura);
  const renombrarPdfActivo = item.renombrarPdf !== false;
  const debeRenombrarPdfFactura =
    renombrarPdfActivo &&
    Boolean(item.archivoPdfOriginal) &&
    !yaTieneNombreFinal(item.archivoPdfOriginal, item.nuevoNombrePdf);
  const itemParaBackend: ItemFactura = debeRenombrarPdfFactura
    ? item
    : {
        ...item,
        archivoPdfOriginal: '',
        rutaPdfOriginal: '',
        rutaPdfNuevo: '',
      };

  const listaXmlBase =
    item.archivosXmlEnCarpeta && item.archivosXmlEnCarpeta.length > 0
      ? item.archivosXmlEnCarpeta
      : item.archivoXmlOriginal
      ? [item.archivoXmlOriginal]
      : [];
  const planXml = opciones.xmlActivo
    ? planificarRenombradoXmlEnCarpeta(
        listaXmlBase,
        modoXmlEfectivo,
        nitEfectivo,
        item.codigoFactura
      )
    : [];
  const paresXmlPendientes = planXml.filter((p) => p.origen.trim() !== p.destino.trim());
  const debeRenombrarXml = paresXmlPendientes.length > 0;
  const nuevosNombresXml = planXml.map((p) => p.destino);

  const unirConExistente = Boolean(opciones.unirConExistente);
  const escalaGrises = Boolean(opciones.escalaGrises);

  const debeUnirPdx =
    opciones.pdxActivo &&
    Array.isArray(item.archivosPdxOrdenados) &&
    item.archivosPdxOrdenados.length > 0;

  const debeUnirPde =
    opciones.pdeActivo &&
    Array.isArray(item.archivosPdeOrdenados) &&
    item.archivosPdeOrdenados.length > 0;

  const debeUnirCrc =
    Boolean(opciones.crcActivo) &&
    Array.isArray(item.archivosCrcOrdenados) &&
    item.archivosCrcOrdenados.length > 0;

  const debeUnirOpf =
    Boolean(opciones.opfActivo) &&
    Array.isArray(item.archivosOpfOrdenados) &&
    item.archivosOpfOrdenados.length > 0;

  // 1. Tauri 2 Nativo
  if (estaEnEntornoTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      let pdfRenombrado = false;
      let fomagCopiado = false;
      let xmlRenombrado = false;
      let pdxUnido = false;
      let tamanoPdxResultante: string | undefined;
      let pdeUnido = false;
      let tamanoPdeResultante: string | undefined;
      let crcUnido = false;
      let tamanoCrcResultante: string | undefined;
      let opfUnido = false;
      let tamanoOpfResultante: string | undefined;

      if (debeRenombrarPdfFactura || debeRenombrarXml || (fomagActivo && !item.tieneFomag)) {
        const resFactura = await invoke<{
          exitoso: boolean;
          mensaje: string;
          fomagCopiado: boolean;
          xmlRenombrado?: boolean;
        }>('rename_invoice', {
          item: itemParaBackend,
          fomagActive: fomagActivo,
          fomagSourcePath: archivoFomagRuta,
          fomagFileName: nombreLdpDestino,
          fomagBase64: archivoFomagBase64 || null,
          xmlRenames: paresXmlPendientes.map((p) => ({
            origName: p.origen,
            targetName: p.destino,
          })),
        });
        pdfRenombrado = debeRenombrarPdfFactura;
        fomagCopiado = resFactura.fomagCopiado;
        xmlRenombrado = Boolean(resFactura.xmlRenombrado ?? debeRenombrarXml);
      }

      const procesarEnTauri = async (
        prefijoConsolidado: TipoConsolidadoClinico,
        nombresOrdenados: string[],
        nombreSalida: string,
        archivoExistentePrevio?: string
      ): Promise<string> => {
        const basePrevio =
          unirConExistente && archivoExistentePrevio ? archivoExistentePrevio.trim() : '';
        const nombresLectura = combinarOrdenConExistente(
          prefijoConsolidado,
          nombresOrdenados,
          basePrevio,
          prefijoConsolidado === 'PDE'
            ? item.validacionPdeRips?.clasificacionPorArchivo
            : undefined
        );

        const fuentesB64 = await invoke<{ nombre: string; base64: string }[]>(
          'read_pdx_sources',
          {
            folderPath: item.rutaCarpeta,
            orderedNames: nombresLectura,
          }
        );
        const conBytes = fuentesB64.map((f) => ({
          nombre: f.nombre,
          bytes: base64AUint8Array(f.base64),
        }));
        let bytesUnidos = await unirYComprimirPdfsPdx(
          conBytes,
          opciones.nivelCompresion,
          opciones.tamanoHoja || 'CARTA',
          escalaGrises
        );
        if (prefijoConsolidado === 'PDE' && opciones.postProcesarPdfPde && bytesUnidos.byteLength > 64) {
          bytesUnidos = await opciones.postProcesarPdfPde(bytesUnidos);
        }
        await invoke('save_merged_pdx', {
          folderPath: item.rutaCarpeta,
          consolidatedPrefix: prefijoConsolidado,
          invoiceCode: item.codigoFactura,
          outputName: nombreSalida,
          pdfBase64: uint8ArrayABase64(bytesUnidos),
          sourceNames: nombresOrdenados,
          keepOriginals: opciones.conservarOriginales,
        });
        return formatearBytes(bytesUnidos.byteLength);
      };

      if (debeUnirPdx) {
        tamanoPdxResultante = await procesarEnTauri(
          'PDX',
          item.archivosPdxOrdenados,
          item.nombrePdxObjetivo,
          item.archivoPdxExistente || (item.tienePdxGenerado ? item.nombrePdxObjetivo : undefined)
        );
        pdxUnido = true;
      }

      if (debeUnirPde) {
        tamanoPdeResultante = await procesarEnTauri(
          'PDE',
          item.archivosPdeOrdenados,
          item.nombrePdeObjetivo,
          item.archivoPdeExistente || (item.tienePdeGenerado ? item.nombrePdeObjetivo : undefined)
        );
        pdeUnido = true;
      }

      if (debeUnirCrc) {
        tamanoCrcResultante = await procesarEnTauri(
          'CRC',
          item.archivosCrcOrdenados,
          item.nombreCrcObjetivo,
          item.archivoCrcExistente || (item.tieneCrcGenerado ? item.nombreCrcObjetivo : undefined)
        );
        crcUnido = true;
      }

      if (debeUnirOpf) {
        tamanoOpfResultante = await procesarEnTauri(
          'OPF',
          item.archivosOpfOrdenados,
          item.nombreOpfObjetivo,
          item.archivoOpfExistente || (item.tieneOpfGenerado ? item.nombreOpfObjetivo : undefined)
        );
        opfUnido = true;
      }

      return {
        exitoso: true,
        mensaje: `Factura ${item.codigoFactura} procesada correctamente`,
        pdfRenombrado,
        fomagCopiado,
        xmlRenombrado,
        nuevosNombresXml: xmlRenombrado ? nuevosNombresXml : undefined,
        pdxUnido,
        tamanoPdxResultante,
        pdeUnido,
        tamanoPdeResultante,
        crcUnido,
        tamanoCrcResultante,
        opfUnido,
        tamanoOpfResultante,
      };
    } catch (err) {
      return {
        exitoso: false,
        mensaje: String(err),
        pdfRenombrado: false,
        fomagCopiado: false,
        xmlRenombrado: false,
        pdxUnido: false,
        pdeUnido: false,
        crcUnido: false,
        opfUnido: false,
      };
    }
  }

  // 2. File System Access API
  const dirHandle = subdirectoriosPorItem.get(item.id);
  if (dirHandle) {
    try {
      if (typeof dirHandle.requestPermission === 'function') {
        const permiso = await dirHandle.queryPermission?.({ mode: 'readwrite' });
        if (permiso !== 'granted') {
          await dirHandle.requestPermission({ mode: 'readwrite' });
        }
      }

      let pdfRenombrado = false;
      if (debeRenombrarPdfFactura) {
        const handleOrig = await dirHandle.getFileHandle(item.archivoPdfOriginal);
        const archivoOrig = await handleOrig.getFile();
        const contenido = await archivoOrig.arrayBuffer();

        const handleNuevo = await dirHandle.getFileHandle(item.nuevoNombrePdf, {
          create: true,
        });
        const escribible = await handleNuevo.createWritable();
        await escribible.write(contenido);
        await escribible.close();

        await dirHandle.removeEntry(item.archivoPdfOriginal);
        pdfRenombrado = true;
      }

      let xmlRenombrado = false;
      if (debeRenombrarXml) {
        const temporalesXml: { tmpName: string; destino: string; bytes: ArrayBuffer }[] = [];
        for (let idx = 0; idx < paresXmlPendientes.length; idx++) {
          const parXml = paresXmlPendientes[idx];
          const handleXmlOrig = await dirHandle.getFileHandle(parXml.origen);
          const fileXmlOrig = await handleXmlOrig.getFile();
          const bytesXml = await fileXmlOrig.arrayBuffer();
          const tmpName = `__cec_tmp_xml_${Date.now()}_${idx}_${Math.random()
            .toString(36)
            .slice(2, 7)}.xml`;
          const handleTmp = await dirHandle.getFileHandle(tmpName, { create: true });
          const wTmp = await handleTmp.createWritable();
          await wTmp.write(bytesXml);
          await wTmp.close();
          await dirHandle.removeEntry(parXml.origen);
          temporalesXml.push({ tmpName, destino: parXml.destino, bytes: bytesXml });
        }

        for (const t of temporalesXml) {
          const handleFinal = await dirHandle.getFileHandle(t.destino, { create: true });
          const wFinal = await handleFinal.createWritable();
          await wFinal.write(t.bytes);
          await wFinal.close();
          await dirHandle.removeEntry(t.tmpName);
        }
        xmlRenombrado = true;
      }

      let pdxUnido = false;
      let tamanoPdxResultante: string | undefined;
      if (debeUnirPdx) {
        tamanoPdxResultante = await unirYGuardarEnDirHandle(
          dirHandle,
          'PDX',
          item.codigoFactura,
          item.archivosPdxOrdenados,
          item.nombrePdxObjetivo,
          opciones.nivelCompresion,
          opciones.conservarOriginales,
          opciones.tamanoHoja || 'CARTA',
          unirConExistente,
          escalaGrises
        );
        pdxUnido = Boolean(tamanoPdxResultante);
      }

      let pdeUnido = false;
      let tamanoPdeResultante: string | undefined;
      if (debeUnirPde) {
        tamanoPdeResultante = await unirYGuardarEnDirHandle(
          dirHandle,
          'PDE',
          item.codigoFactura,
          item.archivosPdeOrdenados,
          item.nombrePdeObjetivo,
          opciones.nivelCompresion,
          opciones.conservarOriginales,
          opciones.tamanoHoja || 'CARTA',
          unirConExistente,
          escalaGrises,
          item.validacionPdeRips?.clasificacionPorArchivo,
          opciones.postProcesarPdfPde
        );
        pdeUnido = Boolean(tamanoPdeResultante);
      }

      let crcUnido = false;
      let tamanoCrcResultante: string | undefined;
      if (debeUnirCrc) {
        tamanoCrcResultante = await unirYGuardarEnDirHandle(
          dirHandle,
          'CRC',
          item.codigoFactura,
          item.archivosCrcOrdenados,
          item.nombreCrcObjetivo,
          opciones.nivelCompresion,
          opciones.conservarOriginales,
          opciones.tamanoHoja || 'CARTA',
          unirConExistente,
          escalaGrises
        );
        crcUnido = Boolean(tamanoCrcResultante);
      }

      let opfUnido = false;
      let tamanoOpfResultante: string | undefined;
      if (debeUnirOpf) {
        tamanoOpfResultante = await unirYGuardarEnDirHandle(
          dirHandle,
          'OPF',
          item.codigoFactura,
          item.archivosOpfOrdenados,
          item.nombreOpfObjetivo,
          opciones.nivelCompresion,
          opciones.conservarOriginales,
          opciones.tamanoHoja || 'CARTA',
          unirConExistente,
          escalaGrises
        );
        opfUnido = Boolean(tamanoOpfResultante);
      }

      let fomagCopiado = false;
      if (fomagActivo && !item.tieneFomag && nombreLdpDestino) {
        let fomagB64Efectivo = archivoFomagBase64 || '';
        if (!fomagB64Efectivo && (await asegurarPuenteLocal())) {
          try {
            const respFomag = await fetch('./__cec_fs/read-fomag', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ fomagSourcePath: archivoFomagRuta }),
            });
            if (respFomag.ok) {
              const dataFomag = (await respFomag.json()) as { base64?: string };
              if (dataFomag.base64) {
                fomagB64Efectivo = dataFomag.base64;
              }
            }
          } catch {
            // Continuar si no hay puente activo
          }
        }
        if (fomagB64Efectivo) {
          const blobFomag = base64ABlobPdf(fomagB64Efectivo);
          const handleFomag = await dirHandle.getFileHandle(nombreLdpDestino, {
            create: true,
          });
          const escribibleFomag = await handleFomag.createWritable();
          await escribibleFomag.write(blobFomag);
          await escribibleFomag.close();
          fomagCopiado = true;
        }
      }

      const archivosActualesCarpeta: string[] = [];
      for await (const [nomActual, entryActual] of dirHandle.entries()) {
        if (entryActual.kind === 'file') {
          archivosActualesCarpeta.push(nomActual);
        }
      }

      return {
        exitoso: true,
        mensaje: `Factura ${item.codigoFactura} procesada`,
        pdfRenombrado,
        fomagCopiado,
        xmlRenombrado,
        nuevosNombresXml: xmlRenombrado ? nuevosNombresXml : undefined,
        pdxUnido,
        tamanoPdxResultante,
        pdeUnido,
        tamanoPdeResultante,
        crcUnido,
        tamanoCrcResultante,
        opfUnido,
        tamanoOpfResultante,
        archivosActualesCarpeta,
      };
    } catch (err) {
      return {
        exitoso: false,
        mensaje: String(err),
        pdfRenombrado: false,
        fomagCopiado: false,
        xmlRenombrado: false,
        pdxUnido: false,
        pdeUnido: false,
        crcUnido: false,
        opfUnido: false,
      };
    }
  }

  // 3. Puente local Node/Vite
  if (await asegurarPuenteLocal()) {
    try {
      let pdfRenombrado = false;
      let fomagCopiado = false;
      let xmlRenombrado = false;
      let pdxUnido = false;
      let tamanoPdxResultante: string | undefined;
      let pdeUnido = false;
      let tamanoPdeResultante: string | undefined;
      let crcUnido = false;
      let tamanoCrcResultante: string | undefined;
      let opfUnido = false;
      let tamanoOpfResultante: string | undefined;

      if (debeRenombrarPdfFactura || debeRenombrarXml || (fomagActivo && !item.tieneFomag)) {
        const resp = await fetch('./__cec_fs/rename', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            item: itemParaBackend,
            fomagActive: fomagActivo,
            fomagSourcePath: archivoFomagRuta,
            fomagFileName: nombreLdpDestino,
            fomagBase64: archivoFomagBase64 || null,
            xmlRenames: paresXmlPendientes.map((p) => ({
              origName: p.origen,
              targetName: p.destino,
            })),
          }),
        });
        const data = (await resp.json()) as {
          exitoso: boolean;
          mensaje?: string;
          fomagCopiado?: boolean;
          xmlRenombrado?: boolean;
        };
        if (!resp.ok || !data.exitoso) {
          return {
            exitoso: false,
            mensaje: data.mensaje || 'Error al renombrar factura',
            pdfRenombrado: false,
            fomagCopiado: false,
            xmlRenombrado: false,
            pdxUnido: false,
            pdeUnido: false,
            crcUnido: false,
            opfUnido: false,
          };
        }
        pdfRenombrado = debeRenombrarPdfFactura;
        fomagCopiado = Boolean(data.fomagCopiado);
        xmlRenombrado = Boolean(data.xmlRenombrado);
      }

      const procesarEnPuente = async (
        prefijoConsolidado: TipoConsolidadoClinico,
        nombresOrdenados: string[],
        nombreSalida: string,
        archivoExistentePrevio?: string
      ): Promise<string> => {
        const basePrevio =
          unirConExistente && archivoExistentePrevio ? archivoExistentePrevio.trim() : '';
        const nombresLectura = combinarOrdenConExistente(
          prefijoConsolidado,
          nombresOrdenados,
          basePrevio,
          prefijoConsolidado === 'PDE'
            ? item.validacionPdeRips?.clasificacionPorArchivo
            : undefined
        );

        const readResp = await fetch('./__cec_fs/read-pdfs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            folderPath: item.rutaCarpeta,
            orderedNames: nombresLectura,
          }),
        });
        const readData = (await readResp.json()) as {
          files?: { nombre: string; base64: string }[];
          error?: string;
        };
        if (!readResp.ok || !readData.files) {
          throw new Error(
            readData.error || `No se pudieron leer los soportes ${prefijoConsolidado}.`
          );
        }

        const conBytes = readData.files.map((f) => ({
          nombre: f.nombre,
          bytes: base64AUint8Array(f.base64),
        }));

        let pdfComprimido = await unirYComprimirPdfsPdx(
          conBytes,
          opciones.nivelCompresion,
          opciones.tamanoHoja || 'CARTA',
          escalaGrises
        );
        if (
          prefijoConsolidado === 'PDE' &&
          opciones.postProcesarPdfPde &&
          pdfComprimido.byteLength > 64
        ) {
          pdfComprimido = await opciones.postProcesarPdfPde(pdfComprimido);
        }

        const writeResp = await fetch('./__cec_fs/write-pdx', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            folderPath: item.rutaCarpeta,
            consolidatedPrefix: prefijoConsolidado,
            invoiceCode: item.codigoFactura,
            outputName: nombreSalida,
            pdfBase64: uint8ArrayABase64(pdfComprimido),
            sourceNames: nombresOrdenados,
            keepOriginals: opciones.conservarOriginales,
          }),
        });
        if (!writeResp.ok) {
          const errData = (await writeResp.json()) as { error?: string };
          throw new Error(
            errData.error || `Error al escribir archivo ${prefijoConsolidado}.`
          );
        }
        return formatearBytes(pdfComprimido.byteLength);
      };

      if (debeUnirPdx) {
        tamanoPdxResultante = await procesarEnPuente(
          'PDX',
          item.archivosPdxOrdenados,
          item.nombrePdxObjetivo,
          item.archivoPdxExistente || (item.tienePdxGenerado ? item.nombrePdxObjetivo : undefined)
        );
        pdxUnido = true;
      }

      if (debeUnirPde) {
        tamanoPdeResultante = await procesarEnPuente(
          'PDE',
          item.archivosPdeOrdenados,
          item.nombrePdeObjetivo,
          item.archivoPdeExistente || (item.tienePdeGenerado ? item.nombrePdeObjetivo : undefined)
        );
        pdeUnido = true;
      }

      if (debeUnirCrc) {
        tamanoCrcResultante = await procesarEnPuente(
          'CRC',
          item.archivosCrcOrdenados,
          item.nombreCrcObjetivo,
          item.archivoCrcExistente || (item.tieneCrcGenerado ? item.nombreCrcObjetivo : undefined)
        );
        crcUnido = true;
      }

      if (debeUnirOpf) {
        tamanoOpfResultante = await procesarEnPuente(
          'OPF',
          item.archivosOpfOrdenados,
          item.nombreOpfObjetivo,
          item.archivoOpfExistente || (item.tieneOpfGenerado ? item.nombreOpfObjetivo : undefined)
        );
        opfUnido = true;
      }

      let archivosActualesCarpeta: string[] | undefined;
      try {
        const listResp = await fetch('./__cec_fs/list-folder-files', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ folderPath: item.rutaCarpeta }),
        });
        if (listResp.ok) {
          const listData = (await listResp.json()) as { files?: string[] };
          if (Array.isArray(listData.files)) {
            archivosActualesCarpeta = listData.files;
          }
        }
      } catch {
        // Conservar lista previa si falla la consulta
      }

      return {
        exitoso: true,
        mensaje: `Factura ${item.codigoFactura} procesada`,
        pdfRenombrado,
        fomagCopiado,
        xmlRenombrado,
        nuevosNombresXml: xmlRenombrado ? nuevosNombresXml : undefined,
        pdxUnido,
        tamanoPdxResultante,
        pdeUnido,
        tamanoPdeResultante,
        crcUnido,
        tamanoCrcResultante,
        opfUnido,
        tamanoOpfResultante,
        archivosActualesCarpeta,
      };
    } catch (err) {
      return {
        exitoso: false,
        mensaje: String(err),
        pdfRenombrado: false,
        fomagCopiado: false,
        xmlRenombrado: false,
        pdxUnido: false,
        pdeUnido: false,
        crcUnido: false,
        opfUnido: false,
      };
    }
  }

  return {
    exitoso: false,
    mensaje:
      'Abra http://localhost:1420 en Chrome/Edge o ejecute Tauri para escritura en disco.',
    fomagCopiado: false,
    pdxUnido: false,
    pdeUnido: false,
    crcUnido: false,
    opfUnido: false,
  };
}

/**
 * Refresca desde disco la lista real de archivos actuales de cada carpeta de factura
 * para garantizar una verificación 100% exacta tras renombrar o al auditar manualmente.
 */
export async function refrescarArchivosEnCarpetas(
  items: ItemFactura[]
): Promise<ItemFactura[]> {
  if (items.length === 0) return items;

  if (estaEnEntornoTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const cacheTauri = new Map<string, string[]>();
    const actualizadosTauri: ItemFactura[] = [];

    for (const item of items) {
      const claveRuta = (item.rutaCarpeta || '').trim();
      if (!claveRuta) {
        actualizadosTauri.push(item);
        continue;
      }
      let archivosDisco = cacheTauri.get(claveRuta);
      if (!archivosDisco) {
        try {
          const lista = await invoke<string[]>('list_folder_files', {
            folderPath: claveRuta,
          });
          if (Array.isArray(lista)) {
            archivosDisco = lista;
            cacheTauri.set(claveRuta, archivosDisco);
          }
        } catch {
          // Conservar archivos previos en memoria
        }
      }
      actualizadosTauri.push(
        archivosDisco ? { ...item, archivosEnCarpeta: archivosDisco } : item
      );
    }
    return actualizadosTauri;
  }

  if (await asegurarPuenteLocal()) {
    const cachePorRuta = new Map<string, string[]>();
    const actualizados: ItemFactura[] = [];

    for (const item of items) {
      const claveRuta = (item.rutaCarpeta || '').trim();
      if (!claveRuta) {
        actualizados.push(item);
        continue;
      }
      let archivosDisco = cachePorRuta.get(claveRuta);
      if (!archivosDisco) {
        try {
          const r = await fetch('./__cec_fs/list-folder-files', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ folderPath: claveRuta }),
          });
          if (r.ok) {
            const j = (await r.json()) as { files?: string[] };
            if (Array.isArray(j.files)) {
              archivosDisco = j.files;
              cachePorRuta.set(claveRuta, archivosDisco);
            }
          }
        } catch {
          // Conservar archivos previos en memoria
        }
      }
      actualizados.push(
        archivosDisco ? { ...item, archivosEnCarpeta: archivosDisco } : item
      );
    }
    return actualizados;
  }

  const actualizadosHandle: ItemFactura[] = [];
  for (const item of items) {
    const dh = subdirectoriosPorItem.get(item.id);
    if (!dh) {
      actualizadosHandle.push(item);
      continue;
    }
    try {
      const nombres: string[] = [];
      for await (const [nom, entry] of dh.entries()) {
        if (entry.kind === 'file') nombres.push(nom);
      }
      actualizadosHandle.push({ ...item, archivosEnCarpeta: nombres });
    } catch {
      actualizadosHandle.push(item);
    }
  }
  return actualizadosHandle;
}

export interface ResultadoEnvioCarpeta {
  exitoso: boolean;
  rutaDestinoFinal: string;
  archivosCopiados: number;
  carpetasCopiadas: number;
  mensaje?: string;
}

let destinoEnvioHandle: HandleDirectorio | null = null;
let etiquetaDestinoEnvioHandle = '';

/**
 * Abre selector de carpeta destino priorizando rutas completas de Windows (Tauri / Puente Local)
 * para rellenar directamente el campo de texto de ruta destino.
 */
export async function seleccionarCarpetaDestinoEnvio(): Promise<string | null> {
  if (estaEnEntornoTauri()) {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const seleccion = await open({
        directory: true,
        multiple: false,
        title: 'Seleccionar carpeta de destino para enviar facturas',
      });
      if (typeof seleccion === 'string') return seleccion;
      if (Array.isArray(seleccion) && (seleccion as string[]).length > 0) {
        return (seleccion as string[])[0];
      }
      return null;
    } catch {
      // Continuar con alternativas
    }
  }

  if (await asegurarPuenteLocal()) {
    try {
      const resp = await fetch('./__cec_fs/pick-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Seleccionar carpeta de destino para enviar facturas' }),
      });
      const ct = resp.headers.get('content-type') || '';
      if (resp.ok && ct.includes('application/json')) {
        const data = (await resp.json()) as { path?: string | null };
        if (data.path) {
          destinoEnvioHandle = null;
          etiquetaDestinoEnvioHandle = '';
          return data.path;
        }
        return null;
      }
    } catch {
      // Continuar con respaldo del navegador si no hay puente local
    }
  }

  const win = window as unknown as VentanaConPicker;
  const puedeUsarPickerDirecto =
    !directoryPickerBloqueado &&
    typeof win.showDirectoryPicker === 'function' &&
    window.isSecureContext &&
    window.self === window.top;

  if (puedeUsarPickerDirecto && win.showDirectoryPicker) {
    try {
      const handle = await win.showDirectoryPicker({ mode: 'readwrite' });
      destinoEnvioHandle = handle;
      etiquetaDestinoEnvioHandle = handle.name;
      return handle.name;
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return null;
      }
      directoryPickerBloqueado = true;
    }
  }

  return null;
}

async function copiarDirHandleRecursivo(
  origen: HandleDirectorio,
  destino: HandleDirectorio,
  contadores: { archivos: number; carpetas: number }
): Promise<void> {
  for await (const [nombre, entry] of origen.entries()) {
    if (entry.kind === 'directory') {
      const subDestino = await destino.getDirectoryHandle(nombre, { create: true });
      contadores.carpetas++;
      await copiarDirHandleRecursivo(entry, subDestino, contadores);
    } else if (entry.kind === 'file') {
      const file = await entry.getFile();
      const buf = await file.arrayBuffer();
      const archDestino = await destino.getFileHandle(nombre, { create: true });
      const writer = await archDestino.createWritable();
      await writer.write(buf);
      await writer.close();
      contadores.archivos++;
    }
  }
}

/**
 * Copia íntegramente la carpeta principal revisada junto con todas sus subcarpetas y archivos
 * hacia la ruta destino indicada por el usuario.
 */
export async function enviarCopiaCarpetaRevisada(
  rutaOrigen: string,
  rutaDestinoPadre: string
): Promise<ResultadoEnvioCarpeta> {
  const origenLimpio = (rutaOrigen || '').trim();
  const destinoLimpio = (rutaDestinoPadre || '').trim();

  if (!origenLimpio) {
    return {
      exitoso: false,
      rutaDestinoFinal: '',
      archivosCopiados: 0,
      carpetasCopiadas: 0,
      mensaje: 'Primero seleccione o escanee una carpeta de origen.',
    };
  }

  if (!destinoLimpio) {
    return {
      exitoso: false,
      rutaDestinoFinal: '',
      archivosCopiados: 0,
      carpetasCopiadas: 0,
      mensaje: 'Ingrese o seleccione la ruta de destino.',
    };
  }

  // 1. Tauri 2 Nativo
  if (estaEnEntornoTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const res = await invoke<{
        ok: boolean;
        destinationPath: string;
        filesCopied: number;
        foldersCopied: number;
      }>('copy_reviewed_folder', {
        sourceDir: origenLimpio,
        targetParentDir: destinoLimpio,
      });
      return {
        exitoso: res.ok,
        rutaDestinoFinal: res.destinationPath,
        archivosCopiados: res.filesCopied,
        carpetasCopiadas: res.foldersCopied,
      };
    } catch (err) {
      return {
        exitoso: false,
        rutaDestinoFinal: '',
        archivosCopiados: 0,
        carpetasCopiadas: 0,
        mensaje: String(err),
      };
    }
  }

  const esRutaFisica = (r: string) => /^[a-zA-Z]:[\\/]/.test(r) || r.startsWith('\\\\');
  const puenteActivo = await asegurarPuenteLocal();

  // 2. Ambos son Handles del explorador moderno (Seleccionar + Examinar)
  if (
    directorioRaizHandle &&
    origenLimpio === etiquetaDirectorioHandle &&
    destinoEnvioHandle &&
    destinoLimpio === etiquetaDestinoEnvioHandle
  ) {
    try {
      const carpetaPrincipalDestino = await destinoEnvioHandle.getDirectoryHandle(
        directorioRaizHandle.name,
        { create: true }
      );
      const contadores = { archivos: 0, carpetas: 0 };
      await copiarDirHandleRecursivo(
        directorioRaizHandle,
        carpetaPrincipalDestino,
        contadores
      );
      return {
        exitoso: true,
        rutaDestinoFinal: `${destinoLimpio}\\${directorioRaizHandle.name}`,
        archivosCopiados: contadores.archivos,
        carpetasCopiadas: contadores.carpetas,
      };
    } catch (err) {
      return {
        exitoso: false,
        rutaDestinoFinal: '',
        archivosCopiados: 0,
        carpetasCopiadas: 0,
        mensaje: String(err),
      };
    }
  }

  // 3. Ambas son rutas físicas completas de Windows o red (D:\... o \\SERVIDOR\...)
  if (puenteActivo && esRutaFisica(origenLimpio) && esRutaFisica(destinoLimpio)) {
    try {
      const resp = await fetch('./__cec_fs/copy-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceDir: origenLimpio,
          targetParentDir: destinoLimpio,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        destinationPath?: string;
        filesCopied?: number;
        foldersCopied?: number;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        return {
          exitoso: false,
          rutaDestinoFinal: '',
          archivosCopiados: 0,
          carpetasCopiadas: 0,
          mensaje: data.error || 'No se pudo copiar la carpeta hacia el destino indicado.',
        };
      }
      return {
        exitoso: true,
        rutaDestinoFinal: data.destinationPath || destinoLimpio,
        archivosCopiados: data.filesCopied || 0,
        carpetasCopiadas: data.foldersCopied || 0,
      };
    } catch (err) {
      return {
        exitoso: false,
        rutaDestinoFinal: '',
        archivosCopiados: 0,
        carpetasCopiadas: 0,
        mensaje: String(err),
      };
    }
  }

  // 4. Origen abierto con Seleccionar (Handle) -> Destino pegado como ruta física (D:\... o \\...)
  if (
    puenteActivo &&
    directorioRaizHandle &&
    origenLimpio === etiquetaDirectorioHandle &&
    esRutaFisica(destinoLimpio)
  ) {
    try {
      const contadores = { archivos: 0, carpetas: 0 };
      const enviarHandleAPuente = async (
        actualHandle: HandleDirectorio,
        prefijoRelativo: string
      ): Promise<void> => {
        for await (const [nombre, entry] of actualHandle.entries()) {
          const rutaRel = prefijoRelativo ? `${prefijoRelativo}/${nombre}` : nombre;
          if (entry.kind === 'directory') {
            contadores.carpetas++;
            await enviarHandleAPuente(entry, rutaRel);
          } else if (entry.kind === 'file') {
            const f = await entry.getFile();
            const ab = await f.arrayBuffer();
            const b64 = uint8ArrayABase64(new Uint8Array(ab));
            const r = await fetch('./__cec_fs/write-tree-file', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                targetParentDir: destinoLimpio,
                rootFolderName: directorioRaizHandle!.name,
                relativeFilePath: rutaRel,
                fileBase64: b64,
              }),
            });
            if (!r.ok) {
              const errJson = (await r.json()) as { error?: string };
              throw new Error(errJson.error || 'Error copiando archivo al destino.');
            }
            contadores.archivos++;
          }
        }
      };

      await enviarHandleAPuente(directorioRaizHandle, '');
      const sep = destinoLimpio.includes('/') ? '/' : '\\';
      const baseSinBarra = destinoLimpio.replace(/[\\/]+$/, '');
      return {
        exitoso: true,
        rutaDestinoFinal: `${baseSinBarra}${sep}${directorioRaizHandle.name}`,
        archivosCopiados: contadores.archivos,
        carpetasCopiadas: contadores.carpetas,
      };
    } catch (err) {
      return {
        exitoso: false,
        rutaDestinoFinal: '',
        archivosCopiados: 0,
        carpetasCopiadas: 0,
        mensaje: String(err),
      };
    }
  }

  // 5. Origen escrito como ruta física (D:\...) -> Destino elegido con Examinar (Handle)
  if (
    puenteActivo &&
    esRutaFisica(origenLimpio) &&
    destinoEnvioHandle &&
    destinoLimpio === etiquetaDestinoEnvioHandle
  ) {
    try {
      const mResp = await fetch('./__cec_fs/read-tree-manifest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceDir: origenLimpio }),
      });
      const manifest = (await mResp.json()) as {
        ok?: boolean;
        rootName?: string;
        dirs?: string[];
        files?: string[];
        error?: string;
      };
      if (!mResp.ok || !manifest.ok || !manifest.rootName) {
        throw new Error(manifest.error || 'No se pudo leer la carpeta de origen.');
      }

      const raizDestino = await destinoEnvioHandle.getDirectoryHandle(manifest.rootName, {
        create: true,
      });

      const obtenerSubDir = async (partes: string[]): Promise<HandleDirectorio> => {
        let actual = raizDestino;
        for (const p of partes) {
          if (!p) continue;
          actual = await actual.getDirectoryHandle(p, { create: true });
        }
        return actual;
      };

      for (const d of manifest.dirs || []) {
        await obtenerSubDir(d.split('/'));
      }

      for (const relFile of manifest.files || []) {
        const fResp = await fetch('./__cec_fs/read-tree-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceDir: origenLimpio,
            relativeFilePath: relFile,
          }),
        });
        const fJson = (await fResp.json()) as { ok?: boolean; base64?: string; error?: string };
        if (!fResp.ok || !fJson.ok || fJson.base64 === undefined) {
          throw new Error(fJson.error || `Error leyendo ${relFile}`);
        }
        const segmentos = relFile.split('/');
        const nombreArch = segmentos.pop()!;
        const dirPadre = await obtenerSubDir(segmentos);
        const hArch = await dirPadre.getFileHandle(nombreArch, { create: true });
        const writer = await hArch.createWritable();
        const bytes = base64AUint8Array(fJson.base64);
        const buf = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(buf).set(bytes);
        await writer.write(buf);
        await writer.close();
      }

      return {
        exitoso: true,
        rutaDestinoFinal: `${destinoLimpio}\\${manifest.rootName}`,
        archivosCopiados: (manifest.files || []).length,
        carpetasCopiadas: (manifest.dirs || []).length,
      };
    } catch (err) {
      return {
        exitoso: false,
        rutaDestinoFinal: '',
        archivosCopiados: 0,
        carpetasCopiadas: 0,
        mensaje: String(err),
      };
    }
  }

  return {
    exitoso: false,
    rutaDestinoFinal: '',
    archivosCopiados: 0,
    carpetasCopiadas: 0,
    mensaje:
      'Para enviar a una ruta escrita manualmente (ej. D:\\... o \\\\Red\\...), seleccione también la carpeta de origen mediante su ruta de disco.',
  };
}

/**
 * Genera y guarda automáticamente en la carpeta principal revisada el reporte Excel (.xlsx)
 * con las columnas nombradas según cada carpeta de origen y las facturas debajo.
 */
export async function guardarReporteExcelEnCarpetaPrincipal(
  rutaRaiz: string,
  items: ItemFactura[],
  nit: string
): Promise<{ guardado: boolean; nombreArchivo: string; mensaje?: string }> {
  const raizLimpia = (rutaRaiz || '').trim();
  if (!raizLimpia || !items || items.length === 0) {
    return { guardado: false, nombreArchivo: '' };
  }

  const nombreBase = construirNombreArchivoReporteExcel(raizLimpia);
  const sufijoHora = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
  const nombreAlterno = nombreBase.replace(/\.xlsx$/i, `_${sufijoHora}.xlsx`);

  const bytesExcel = generarBytesReporteExcel({
    rutaCarpetaPrincipal: raizLimpia,
    nombreCarpetaPrincipal: obtenerNombreCarpetaRaiz(raizLimpia),
    nit,
    items,
  });

  // 1. Tauri 2 Nativo
  if (estaEnEntornoTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const nombreGuardado = await invoke<string>('save_excel_report', {
        rootDir: raizLimpia,
        fileName: nombreBase,
        fallbackFileName: nombreAlterno,
        excelBase64: uint8ArrayABase64(bytesExcel),
      });
      return { guardado: true, nombreArchivo: nombreGuardado };
    } catch (err) {
      return { guardado: false, nombreArchivo: nombreBase, mensaje: String(err) };
    }
  }

  // 2. Carpeta principal abierta con el botón Seleccionar (File System Access API)
  if (directorioRaizHandle && raizLimpia === etiquetaDirectorioHandle) {
    const escribirEnHandle = async (nombre: string) => {
      const fh = await directorioRaizHandle!.getFileHandle(nombre, { create: true });
      const writer = await fh.createWritable();
      const ab = new ArrayBuffer(bytesExcel.byteLength);
      new Uint8Array(ab).set(bytesExcel);
      await writer.write(
        new Blob([ab], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        })
      );
      await writer.close();
    };

    try {
      await escribirEnHandle(nombreBase);
      return { guardado: true, nombreArchivo: nombreBase };
    } catch {
      // Si el usuario tiene el Excel abierto en ese instante, guardar con sufijo de hora
      try {
        await escribirEnHandle(nombreAlterno);
        return { guardado: true, nombreArchivo: nombreAlterno };
      } catch (err2) {
        return { guardado: false, nombreArchivo: nombreBase, mensaje: String(err2) };
      }
    }
  }

  // 3. Puente Local Windows cuando la ruta principal es una ruta física (D:\... o \\...)
  if (
    (await asegurarPuenteLocal()) &&
    (/^[a-zA-Z]:[\\/]/.test(raizLimpia) || raizLimpia.startsWith('\\\\'))
  ) {
    try {
      const resp = await fetch('./__cec_fs/write-excel-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rootDir: raizLimpia,
          fileName: nombreBase,
          fallbackFileName: nombreAlterno,
          excelBase64: uint8ArrayABase64(bytesExcel),
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        savedFileName?: string;
        error?: string;
      };
      if (resp.ok && data.ok) {
        return { guardado: true, nombreArchivo: data.savedFileName || nombreBase };
      }
      return { guardado: false, nombreArchivo: nombreBase, mensaje: data.error };
    } catch (err) {
      return { guardado: false, nombreArchivo: nombreBase, mensaje: String(err) };
    }
  }

  return { guardado: false, nombreArchivo: nombreBase };
}

export interface InfoImpresorasSistema {
  impresoraPredeterminada: string;
  impresoras: string[];
}

export interface EspecificacionPapelImpresion {
  id: TipoHojaImpresion;
  etiqueta: string;
  dimensionesCm: string;
  filasVertical: number;
  filasHorizontal: number;
  maxColsVertical: number;
  maxColsHorizontal: number;
}

export const CATALOGO_HOJAS_IMPRESION: Record<
  TipoHojaImpresion,
  EspecificacionPapelImpresion
> = {
  CARTA: {
    id: 'CARTA',
    etiqueta: 'Carta',
    dimensionesCm: '21.6 × 27.9 cm',
    filasVertical: 38,
    filasHorizontal: 26,
    maxColsVertical: 4,
    maxColsHorizontal: 8,
  },
  OFICIO: {
    id: 'OFICIO',
    etiqueta: 'Oficio',
    dimensionesCm: '21.6 × 33.0 cm',
    filasVertical: 48,
    filasHorizontal: 26,
    maxColsVertical: 4,
    maxColsHorizontal: 8,
  },
  A4: {
    id: 'A4',
    etiqueta: 'A4',
    dimensionesCm: '21.0 × 29.7 cm',
    filasVertical: 41,
    filasHorizontal: 25,
    maxColsVertical: 4,
    maxColsHorizontal: 8,
  },
  MEDIA_CARTA: {
    id: 'MEDIA_CARTA',
    etiqueta: 'Media Carta',
    dimensionesCm: '14.0 × 21.6 cm',
    filasVertical: 25,
    filasHorizontal: 16,
    maxColsVertical: 3,
    maxColsHorizontal: 5,
  },
  LEGAL: {
    id: 'LEGAL',
    etiqueta: 'Legal (Extra Oficio)',
    dimensionesCm: '21.6 × 35.6 cm',
    filasVertical: 52,
    filasHorizontal: 26,
    maxColsVertical: 4,
    maxColsHorizontal: 8,
  },
  TABLOIDE: {
    id: 'TABLOIDE',
    etiqueta: 'Tabloide (Doble Carta)',
    dimensionesCm: '27.9 × 43.2 cm',
    filasVertical: 66,
    filasHorizontal: 38,
    maxColsVertical: 6,
    maxColsHorizontal: 11,
  },
};

export interface SolicitudImpresionRelacion {
  impresora: string;
  tipoHoja: TipoHojaImpresion;
  orientacion?: OrientacionHojaImpresion;
  dobleCara?: boolean;
  copias: number;
  limiteHojasPorCopia?: number;
  rutaCarpetaPrincipal: string;
  rutaDestinoEnviada: string;
  nit: string;
  items: ItemFactura[];
}

/**
 * Calcula cuántas hojas ocupa una copia adaptando filas y columnas al tamaño de papel elegido
 */
export function estimarHojasCartaRelacion(
  items: ItemFactura[],
  rutaRaiz: string,
  tipoHoja: TipoHojaImpresion = 'CARTA',
  orientacion: OrientacionHojaImpresion = 'AUTO'
): number {
  const spec = CATALOGO_HOJAS_IMPRESION[tipoHoja] || CATALOGO_HOJAS_IMPRESION.CARTA;
  const rawCols = agruparFacturasPorCarpeta(items, rutaRaiz);
  if (rawCols.length === 0) return 1;

  let colsEfectivas = rawCols;
  if (rawCols.length === 1 && rawCols[0].facturas.length > spec.filasVertical) {
    const total = rawCols[0].facturas.length;
    const sub = Math.min(spec.maxColsVertical, Math.ceil(total / spec.filasVertical));
    const porSub = Math.ceil(total / sub);
    colsEfectivas = Array.from({ length: sub }, (_, i) => ({
      nombreCarpeta: rawCols[0].nombreCarpeta,
      facturas: rawCols[0].facturas.slice(i * porSub, (i + 1) * porSub),
    })).filter((c) => c.facturas.length > 0);
  }

  const horizontal =
    orientacion === 'HORIZONTAL'
      ? true
      : orientacion === 'VERTICAL'
      ? false
      : colsEfectivas.length > spec.maxColsVertical;

  const maxColsGrupo = horizontal ? spec.maxColsHorizontal : spec.maxColsVertical;
  const filasPorHoja = horizontal ? spec.filasHorizontal : spec.filasVertical;

  let paginas = 0;
  for (let i = 0; i < colsEfectivas.length; i += maxColsGrupo) {
    const grupo = colsEfectivas.slice(i, i + maxColsGrupo);
    const maxFilas = Math.max(1, ...grupo.map((g) => g.facturas.length));
    paginas += Math.ceil(maxFilas / filasPorHoja);
  }
  return Math.max(1, paginas);
}

/**
 * Consulta la lista de impresoras vinculadas en Windows y cuál es la predeterminada
 */
export async function obtenerImpresorasSistema(): Promise<InfoImpresorasSistema> {
  if (await asegurarPuenteLocal()) {
    try {
      const resp = await fetch('./__cec_fs/printers', { cache: 'no-store' });
      if (resp.ok) {
        const data = (await resp.json()) as {
          defaultPrinter?: string;
          printers?: string[];
        };
        return {
          impresoraPredeterminada: data.defaultPrinter || '',
          impresoras: Array.isArray(data.printers) ? data.printers : [],
        };
      }
    } catch {
      // Continuar con respaldo Tauri
    }
  }

  if (estaEnEntornoTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const res = await invoke<{ defaultPrinter: string; printers: string[] }>(
        'list_system_printers'
      );
      return {
        impresoraPredeterminada: res.defaultPrinter || '',
        impresoras: res.printers || [],
      };
    } catch {
      // Retornar vacío si no hay impresoras
    }
  }

  return { impresoraPredeterminada: '', impresoras: [] };
}

/**
 * Envía directamente la relación de facturas a la impresora elegida en Tamaño Carta
 * ajustando automáticamente columnas, márgenes y cantidad de hojas/copias.
 */
export async function imprimirRelacionEnImpresora(
  solicitud: SolicitudImpresionRelacion
): Promise<{ exitoso: boolean; totalHojasImpresas: number; mensaje?: string }> {
  const columnas = agruparFacturasPorCarpeta(
    solicitud.items,
    solicitud.rutaCarpetaPrincipal
  );
  const nombrePrincipal = obtenerNombreCarpetaRaiz(solicitud.rutaCarpetaPrincipal);

  if (await asegurarPuenteLocal()) {
    try {
      const resp = await fetch('./__cec_fs/print-relation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          printerName: solicitud.impresora,
          paperType: solicitud.tipoHoja || 'CARTA',
          orientation: solicitud.orientacion || 'AUTO',
          duplex: Boolean(solicitud.dobleCara),
          copies: solicitud.copias,
          maxSheetsPerCopy: solicitud.limiteHojasPorCopia || 0,
          mainFolderName: nombrePrincipal,
          destinationPath: solicitud.rutaDestinoEnviada,
          nit: solicitud.nit,
          columns: columnas,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        totalSheetsPrinted?: number;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        return {
          exitoso: false,
          totalHojasImpresas: 0,
          mensaje: data.error || 'No se pudo enviar el documento a la impresora.',
        };
      }
      return {
        exitoso: true,
        totalHojasImpresas: data.totalSheetsPrinted || solicitud.copias,
      };
    } catch (err) {
      return {
        exitoso: false,
        totalHojasImpresas: 0,
        mensaje: String(err),
      };
    }
  }

  // Respaldo de impresión del navegador si no hubiera puente activo
  if (typeof window !== 'undefined') {
    window.print();
    return { exitoso: true, totalHojasImpresas: solicitud.copias };
  }

  return {
    exitoso: false,
    totalHojasImpresas: 0,
    mensaje: 'Servicio local de impresión no disponible.',
  };
}

/**
 * Genera el PDF vectorial de la relación de facturas (con líneas de firma de
 * Radicador y Empaquetador) y permite guardarlo en la ubicación elegida por el usuario.
 */
export async function guardarRelacionComoPdf(opciones: {
  tipoHoja: TipoHojaImpresion;
  orientacion?: OrientacionHojaImpresion;
  limiteHojasPorCopia?: number;
  rutaCarpetaPrincipal: string;
  rutaDestinoEnviada: string;
  nit: string;
  items: ItemFactura[];
}): Promise<{
  exitoso: boolean;
  cancelado?: boolean;
  rutaGuardada?: string;
  totalPaginas?: number;
  mensaje?: string;
}> {
  try {
    const { bytes, totalPaginas } = await generarBytesPdfRelacion({
      tipoHoja: opciones.tipoHoja || 'CARTA',
      orientacion: opciones.orientacion || 'AUTO',
      limiteHojas: opciones.limiteHojasPorCopia || 0,
      rutaCarpetaPrincipal: opciones.rutaCarpetaPrincipal,
      rutaDestinoEnviada: opciones.rutaDestinoEnviada,
      nit: opciones.nit,
      items: opciones.items,
    });

    const nombreSugerido = construirNombreArchivoPdfRelacion(
      opciones.rutaCarpetaPrincipal
    );
    const carpetaInicial =
      (opciones.rutaDestinoEnviada || '').trim() ||
      (opciones.rutaCarpetaPrincipal || '').trim();

    if (await asegurarPuenteLocal()) {
      const resp = await fetch('./__cec_fs/save-pdf-relation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          suggestedFileName: nombreSugerido,
          defaultDir: carpetaInicial,
          pdfBase64: uint8ArrayABase64(bytes),
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        cancelled?: boolean;
        savedPath?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        return {
          exitoso: false,
          mensaje: data.error || 'No se pudo guardar el archivo PDF.',
        };
      }
      if (data.cancelled) {
        return { exitoso: false, cancelado: true };
      }
      return {
        exitoso: true,
        rutaGuardada: data.savedPath || nombreSugerido,
        totalPaginas,
      };
    }

    // Respaldo de descarga directa en navegador si no hay puente nativo
    if (typeof document !== 'undefined') {
      const ab = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(ab).set(bytes);
      const blob = new Blob([ab], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = nombreSugerido;
      a.click();
      URL.revokeObjectURL(url);
      return {
        exitoso: true,
        rutaGuardada: nombreSugerido,
        totalPaginas,
      };
    }

    return {
      exitoso: false,
      mensaje: 'No fue posible guardar el documento PDF.',
    };
  } catch (err) {
    return {
      exitoso: false,
      mensaje: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Lee en memoria el contenido binario de archivos específicos dentro de la carpeta
 * de una factura (compatible con Tauri, puente local Windows/.exe, File System Access API
 * y respaldo webkitdirectory). Se usa para validar RIPS, factura y soportes ADC en PDE.
 */
export async function leerArchivosDeCarpeta(
  item: ItemFactura,
  nombresSolicitados: string[]
): Promise<{ nombre: string; bytes: Uint8Array }[]> {
  const unicos = Array.from(
    new Set(nombresSolicitados.map((n) => (n || '').trim()).filter(Boolean))
  );
  if (unicos.length === 0) return [];

  if (estaEnEntornoTauri()) {
    const { readFile } = await import('@tauri-apps/plugin-fs');
    const sep = item.rutaCarpeta.includes('/') ? '/' : '\\';
    const salida: { nombre: string; bytes: Uint8Array }[] = [];
    for (const nombre of unicos) {
      try {
        const bytes = await readFile(`${item.rutaCarpeta}${sep}${nombre}`);
        salida.push({ nombre, bytes: new Uint8Array(bytes) });
      } catch {
        // Ignorar archivo ilegible/ausente y continuar con los demás
      }
    }
    return salida;
  }

  if (await asegurarPuenteLocal()) {
    const resp = await fetch('./__cec_fs/read-pdfs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        folderPath: item.rutaCarpeta,
        orderedNames: unicos,
      }),
    });
    if (!resp.ok) {
      throw new Error(`No se pudieron leer los archivos de ${item.codigoFactura}`);
    }
    const data = (await resp.json()) as {
      files?: { nombre: string; base64: string }[];
    };
    return (data.files || []).map((f) => ({
      nombre: f.nombre,
      bytes: base64AUint8Array(f.base64),
    }));
  }

  const dirHandle = subdirectoriosPorItem.get(item.id);
  if (dirHandle) {
    const salida: { nombre: string; bytes: Uint8Array }[] = [];
    for (const nombre of unicos) {
      try {
        const fh = await dirHandle.getFileHandle(nombre);
        const file = await fh.getFile();
        const ab = await file.arrayBuffer();
        salida.push({ nombre, bytes: new Uint8Array(ab) });
      } catch {
        // Ignorar si no existe
      }
    }
    return salida;
  }

  if (archivosFallbackSeleccionados.length > 0) {
    const rutaNorm = item.rutaCarpeta.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    const salida: { nombre: string; bytes: Uint8Array }[] = [];
    for (const nombre of unicos) {
      const nombreLower = nombre.toLowerCase();
      const match = archivosFallbackSeleccionados.find((f) => {
        const rel = (f.webkitRelativePath || f.name).replace(/\\/g, '/').toLowerCase();
        const idx = rel.lastIndexOf('/');
        const dirRel = idx >= 0 ? rel.slice(0, idx) : '';
        const nomRel = idx >= 0 ? rel.slice(idx + 1) : rel;
        return nomRel === nombreLower && (!dirRel || dirRel === rutaNorm || rutaNorm.endsWith(dirRel));
      });
      if (match) {
        const ab = await match.arrayBuffer();
        salida.push({ nombre, bytes: new Uint8Array(ab) });
      }
    }
    return salida;
  }

  return [];
}

/**
 * Escribe un archivo de texto UTF-8 en la carpeta de la factura (compatible con
 * Tauri, puente local Windows/.exe y File System Access API).
 */
export async function escribirArchivoTextoEnCarpeta(
  item: ItemFactura,
  nombreArchivo: string,
  contenidoUtf8: string
): Promise<boolean> {
  const limpio = (nombreArchivo || '').trim();
  if (!limpio) return false;

  if (estaEnEntornoTauri()) {
    try {
      const { writeTextFile } = await import('@tauri-apps/plugin-fs');
      const sep = item.rutaCarpeta.includes('/') ? '/' : '\\';
      await writeTextFile(`${item.rutaCarpeta}${sep}${limpio}`, contenidoUtf8);
      return true;
    } catch {
      return false;
    }
  }

  if (await asegurarPuenteLocal()) {
    try {
      const resp = await fetch('./__cec_fs/write-text-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folderPath: item.rutaCarpeta,
          fileName: limpio,
          content: contenidoUtf8,
        }),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  const dirHandle = subdirectoriosPorItem.get(item.id);
  if (dirHandle) {
    try {
      const fh = await dirHandle.getFileHandle(limpio, { create: true });
      const writer = await fh.createWritable();
      await writer.write(contenidoUtf8);
      await writer.close();
      return true;
    } catch {
      return false;
    }
  }

  return false;
}
