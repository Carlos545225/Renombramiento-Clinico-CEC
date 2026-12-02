/**
 * ============================================================================
 * ORQUESTADOR PRINCIPAL: ESTUDIO DE RENOMBRAMIENTO CLÍNICO CEC
 * ============================================================================
 * Gestiona un único escaneo por carpeta, controles sin desplazamiento vertical,
 * consolidación ordenada comprimida para PDX y PDE, reemplazo de consolidados
 * previos, anexo LDP y persistencia del estado exacto al cerrar la app.
 */

import React, { useState, useEffect, useMemo } from 'react';
import { Navbar } from './components/layout/Navbar';
import { FolderSelector } from './components/dashboard/FolderSelector';
import { QuickControls } from './components/dashboard/QuickControls';
import { SummaryCards } from './components/dashboard/SummaryCards';
import { PreviewTable } from './components/dashboard/PreviewTable';
import { SettingsModal } from './components/settings/SettingsModal';
import { SendFolderModal } from './components/send/SendFolderModal';
import { PrintRelationModal } from './components/print/PrintRelationModal';
import { UpdateModal } from './components/update/UpdateModal';
import { FolderAuditModal } from './components/audit/FolderAuditModal';
import { ProcessAlerts } from './components/ui/ProcessAlerts';
import { useProcessAlerts } from './hooks/useProcessAlerts';
import {
  VERSION_ACTUAL_APP,
  aplicarActualizacionExe,
  consultarActualizacionDisponible,
  type EstadoActualizacionApp,
} from './services/updateService';
import type {
  FiltroEstadoTabla,
  ItemFactura,
  ModoRenombradoXml,
  OrientacionHojaImpresion,
  ParametrosConfiguracion,
  RegistroLog,
  TipoConsolidadoClinico,
  TipoHojaImpresion,
} from './types/clinical';
import {
  cargarConfiguracion,
  guardarConfiguracion,
  guardarConfiguracionAsync,
  registrarRutaReciente,
  registrarRutaDestinoReciente,
  sincronizarConfiguracionDesdeDisco,
} from './services/storageService';
import {
  construirNuevoNombreFactura,
  construirNuevoNombreXml,
  construirNombreLdp,
  planificarRenombradoXmlEnCarpeta,
  calcularResumenSesion,
  obtenerTimestampLog,
  yaTieneNombreFinal,
} from './services/renameEngine';
import {
  construirNombrePdx,
  construirNombrePde,
  construirNombreCrc,
  construirNombreOpf,
} from './services/pdxEngine';
import {
  CATALOGO_HOJAS_IMPRESION,
  escanearFacturas,
  ejecutarRenombramiento,
  enviarCopiaCarpetaRevisada,
  escribirArchivoTextoEnCarpeta,
  guardarRelacionComoPdf,
  guardarReporteExcelEnCarpetaPrincipal,
  imprimirRelacionEnImpresora,
  leerArchivosDeCarpeta,
  refrescarArchivosEnCarpetas,
} from './services/fileService';
import {
  sincronizarCodServicioRipsSilencioso,
  type RegistroSyncCodServicioRips,
} from './services/ripsCodServicioSync';
import {
  reordenarPaginasPdfPde,
  validarYOrdenarPdeConRips,
} from './services/pdeRipsValidator';
import {
  extraerTextoDePdf,
  extraerTextoPorPaginasDePdf,
} from './services/pdfTextExtractor';
import {
  clasificarSoportePdeConOllama,
  consultarEstadoAprovisionamientoOllama,
  descargarModeloOllama,
  iniciarAprovisionamientoOllama,
} from './services/localAiPdeService';
import {
  auditarArchivosCarpetaFactura,
  resumirAuditoriaLote,
} from './services/auditService';

function recalcularItemConReglas(
  item: ItemFactura,
  opciones: {
    prefijo: string;
    nit: string;
    mascara: string;
    xmlActivo: boolean;
    modoXml: ModoRenombradoXml;
    pdxActivo: boolean;
    pdeActivo: boolean;
    crcActivo: boolean;
    opfActivo: boolean;
    unirConExistentePdx: boolean;
    fomagActivo: boolean;
    listaNombresPdx?: string[];
    listaNombresPde?: string[];
    listaNombresCrc?: string[];
    listaNombresOpf?: string[];
    conservarOriginalesPdx?: boolean;
  }
): ItemFactura {
  const renombrarPdf = item.renombrarPdf !== false;
  const nuevoNombrePdf = construirNuevoNombreFactura(
    opciones.prefijo,
    opciones.nit,
    item.codigoFactura,
    opciones.mascara
  );
  const listaXmlItem =
    item.archivosXmlEnCarpeta && item.archivosXmlEnCarpeta.length > 0
      ? item.archivosXmlEnCarpeta
      : item.archivoXmlOriginal
      ? [item.archivoXmlOriginal]
      : [];
  const planXml = planificarRenombradoXmlEnCarpeta(
    listaXmlItem,
    opciones.modoXml,
    opciones.nit,
    item.codigoFactura
  );
  const parXml = planXml[0];
  const xmlPendiente =
    opciones.xmlActivo && planXml.some((p) => p.origen.trim() !== p.destino.trim());

  const nombrePdxObjetivo = construirNombrePdx(opciones.nit, item.codigoFactura);
  const nombrePdeObjetivo = construirNombrePde(opciones.nit, item.codigoFactura);
  const nombreCrcObjetivo = construirNombreCrc(opciones.nit, item.codigoFactura);
  const nombreOpfObjetivo = construirNombreOpf(opciones.nit, item.codigoFactura);
  const nombreLdpObjetivo = construirNombreLdp(opciones.nit, item.codigoFactura);
  const separador = item.rutaCarpeta.includes('/') ? '/' : '\\';
  const tieneFactura = Boolean(item.archivoPdfOriginal);
  const facturaPendiente =
    renombrarPdf &&
    tieneFactura &&
    !yaTieneNombreFinal(item.archivoPdfOriginal, nuevoNombrePdf);
  const pdxPendiente =
    opciones.pdxActivo &&
    !item.pdxUnido &&
    (item.archivosPdxOrdenados?.length || 0) > 0;
  const pdePendiente =
    opciones.pdeActivo &&
    !item.pdeUnido &&
    (item.archivosPdeOrdenados?.length || 0) > 0;
  const crcPendiente =
    opciones.crcActivo &&
    !item.crcUnido &&
    (item.archivosCrcOrdenados?.length || 0) > 0;
  const opfPendiente =
    opciones.opfActivo &&
    !item.opfUnido &&
    (item.archivosOpfOrdenados?.length || 0) > 0;
  const fomagPendiente = opciones.fomagActivo && !item.tieneFomag;

  const itemBaseActualizado: ItemFactura = {
    ...item,
    renombrarPdf,
    rutaPdfOriginal: tieneFactura
      ? `${item.rutaCarpeta}${separador}${item.archivoPdfOriginal}`
      : '',
    nuevoNombrePdf: tieneFactura
      ? nuevoNombrePdf
      : parXml
      ? parXml.destino
      : pdxPendiente
      ? nombrePdxObjetivo
      : pdePendiente
      ? nombrePdeObjetivo
      : crcPendiente
      ? nombreCrcObjetivo
      : opfPendiente
      ? nombreOpfObjetivo
      : item.archivoPdxExistente ||
        item.archivoPdeExistente ||
        item.archivoCrcExistente ||
        item.archivoOpfExistente ||
        nombrePdxObjetivo,
    rutaPdfNuevo: tieneFactura
      ? `${item.rutaCarpeta}${separador}${nuevoNombrePdf}`
      : '',
    archivoXmlOriginal: parXml ? parXml.origen : '',
    rutaXmlOriginal: parXml
      ? `${item.rutaCarpeta}${separador}${parXml.origen}`
      : '',
    nuevoNombreXml: parXml ? parXml.destino : '',
    rutaXmlNuevo: parXml
      ? `${item.rutaCarpeta}${separador}${parXml.destino}`
      : '',
    nombrePdxObjetivo,
    nombrePdeObjetivo,
    nombreCrcObjetivo,
    nombreOpfObjetivo,
    nombreLdpObjetivo,
    estado:
      item.estado === 'PROCESANDO'
        ? 'PROCESANDO'
        : facturaPendiente ||
          xmlPendiente ||
          pdxPendiente ||
          pdePendiente ||
          crcPendiente ||
          opfPendiente ||
          fomagPendiente
        ? 'PENDIENTE'
        : item.pdfRenombrado ||
          item.xmlRenombrado ||
          item.pdxUnido ||
          item.pdeUnido ||
          item.crcUnido ||
          item.opfUnido ||
          item.fomagCopiado
        ? 'EXITOSO'
        : 'OMITIDO',
  };

  return {
    ...itemBaseActualizado,
    novedadesAuditoria: auditarArchivosCarpetaFactura(itemBaseActualizado, {
      nit: opciones.nit,
      prefijo: opciones.prefijo,
      listaNombresPdx: opciones.listaNombresPdx || [],
      listaNombresPde: opciones.listaNombresPde || [],
      listaNombresCrc: opciones.listaNombresCrc || [],
      listaNombresOpf: opciones.listaNombresOpf || [],
      conservarOriginalesPdx: Boolean(opciones.conservarOriginalesPdx),
      fomagActivo: opciones.fomagActivo,
      pdeActivo: opciones.pdeActivo,
    }),
  };
}

export const App: React.FC = () => {
  const [config, setConfig] = useState<ParametrosConfiguracion>(() => cargarConfiguracion());
  const [modalSettingsAbierto, setModalSettingsAbierto] = useState<boolean>(false);
  const [modalEnvioAbierto, setModalEnvioAbierto] = useState<boolean>(false);
  const [estaEnviando, setEstaEnviando] = useState<boolean>(false);
  const [modalImprimirAbierto, setModalImprimirAbierto] = useState<boolean>(false);
  const [impresionModoDirecto, setImpresionModoDirecto] = useState<boolean>(false);
  const [estaImprimiendo, setEstaImprimiendo] = useState<boolean>(false);
  const [estaGuardandoPdfRelacion, setEstaGuardandoPdfRelacion] = useState<boolean>(false);
  const [ultimaRutaEnviada, setUltimaRutaEnviada] = useState<string>('');
  const [versionApp, setVersionApp] = useState<string>(VERSION_ACTUAL_APP);
  const [infoActualizacion, setInfoActualizacion] =
    useState<EstadoActualizacionApp | null>(null);
  const [modalUpdateAbierto, setModalUpdateAbierto] = useState<boolean>(false);
  const [verificandoUpdate, setVerificandoUpdate] = useState<boolean>(false);
  const [instalandoUpdate, setInstalandoUpdate] = useState<boolean>(false);
  const [errorUpdate, setErrorUpdate] = useState<string>('');
  const [modalAuditoriaAbierto, setModalAuditoriaAbierto] = useState<boolean>(false);
  const [mostrarPromptConfigOllama, setMostrarPromptConfigOllama] = useState<boolean>(false);
  const [visorRipsOcultoAbierto, setVisorRipsOcultoAbierto] = useState<boolean>(false);
  const [historialRipsOculto, setHistorialRipsOculto] = useState<
    RegistroSyncCodServicioRips[]
  >([]);
  const [tabConsolidadoSettings, setTabConsolidadoSettings] =
    useState<TipoConsolidadoClinico>('PDX');
  const [tema, setTema] = useState<'light' | 'dark'>(config.tema || 'light');

  useEffect(() => {
    const root = document.documentElement;
    if (tema === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [tema]);

  const [rutaActual, setRutaActual] = useState<string>(config.ultimaRutaExplorada || '');
  const [prefijoActivo, setPrefijoActivo] = useState<string>(config.prefijoPorDefecto || 'FVS');
  const [xmlActivo, setXmlActivo] = useState<boolean>(config.xmlActivo !== false);
  const [modoXml, setModoXml] = useState<ModoRenombradoXml>(config.modoXml || 'FC');
  // Al iniciar por primera vez están inactivos (false), y al reabrir recuperan el último estado usado
  const [pdxActivo, setPdxActivo] = useState<boolean>(Boolean(config.pdxActivo));
  const [pdeActivo, setPdeActivo] = useState<boolean>(Boolean(config.pdeActivo));
  const [crcActivo, setCrcActivo] = useState<boolean>(Boolean(config.crcActivo));
  const [opfActivo, setOpfActivo] = useState<boolean>(Boolean(config.opfActivo));
  const [fomagActivo, setFomagActivo] = useState<boolean>(Boolean(config.fomagActivo));

  const [filtroTabla, setFiltroTabla] = useState<FiltroEstadoTabla>('TODAS');
  const [busquedaFactura, setBusquedaFactura] = useState<string>('');

  const [facturas, setFacturas] = useState<ItemFactura[]>([]);
  const [logs, setLogs] = useState<RegistroLog[]>([]);
  const [estaEscaneando, setEstaEscaneando] = useState<boolean>(false);
  const [estaProcesando, setEstaProcesando] = useState<boolean>(false);
  const [progresoPorcentaje, setProgresoPorcentaje] = useState<number>(0);
  const { alertas, emitirAlerta, cerrarAlerta } = useProcessAlerts();

  // Hidratar al iniciar la configuración exacta con la que se cerró la app
  useEffect(() => {
    let activo = true;
    sincronizarConfiguracionDesdeDisco().then((desdeDisco) => {
      if (!activo) return;
      setConfig(desdeDisco);
      setTema(desdeDisco.tema || 'light');
      setPrefijoActivo(desdeDisco.prefijoPorDefecto || 'FVS');
      setXmlActivo(desdeDisco.xmlActivo !== false);
      setModoXml(desdeDisco.modoXml || 'FC');
      setPdxActivo(Boolean(desdeDisco.pdxActivo));
      setPdeActivo(Boolean(desdeDisco.pdeActivo));
      setCrcActivo(Boolean(desdeDisco.crcActivo));
      setOpfActivo(Boolean(desdeDisco.opfActivo));
      setFomagActivo(Boolean(desdeDisco.fomagActivo));
      setRutaActual((prev) => prev || desdeDisco.ultimaRutaExplorada || '');
    });
    return () => {
      activo = false;
    };
  }, []);

  // Verificar automáticamente al abrir el .exe si existe una nueva versión en GitHub Releases
  useEffect(() => {
    let montado = true;
    consultarActualizacionDisponible().then((estadoUpd) => {
      if (!montado) return;
      if (estadoUpd.currentVersion) {
        setVersionApp(estadoUpd.currentVersion);
      }
      setInfoActualizacion(estadoUpd);
      if (estadoUpd.justUpdated) {
        emitirAlerta({
          id: 'actualizacion-completada',
          tipo: 'SUCCESS',
          titulo: `Aplicativo actualizado a v${estadoUpd.currentVersion}`,
          descripcion: 'La nueva versión se instaló correctamente conservando sus parámetros.',
          duracionMs: 5500,
        });
      }
      if (estadoUpd.updateAvailable) {
        setErrorUpdate('');
        setModalUpdateAbierto(true);
      }
    });
    return () => {
      montado = false;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'q') {
        e.preventDefault();
        setVisorRipsOcultoAbierto((prev) => !prev);
      } else if (e.key === 'Escape') {
        setVisorRipsOcultoAbierto(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const aplicarOllamaListo = (modeloListo: string, notificar: boolean) => {
    setConfig((prev) => {
      if (prev.iaLocalActiva && prev.iaOllamaModelo === modeloListo) {
        return prev;
      }
      const actualizada: ParametrosConfiguracion = {
        ...prev,
        iaLocalActiva: true,
        iaOllamaModelo: modeloListo,
      };
      guardarConfiguracion(actualizada);
      return actualizada;
    });
    if (notificar) {
      emitirAlerta({
        id: 'ollama-setup',
        tipo: 'SUCCESS',
        titulo: 'IA Local (Ollama) lista y activada',
        descripcion: `Modelo activo: ${modeloListo} (100% local en tu PC).`,
        duracionMs: 5000,
      });
    }
  };

  // Al abrir el .exe: instala/inicia Ollama en segundo plano (sin quedarse descargando el modelo).
  // Cuando Ollama está instalado sin modelo, muestra la notificación preguntando si desea configurarlo.
  useEffect(() => {
    let montado = true;
    let temporizador: ReturnType<typeof setTimeout> | null = null;
    let mostroProgreso = false;

    const verificarProgreso = async (esInicio: boolean) => {
      const estado = esInicio
        ? await iniciarAprovisionamientoOllama(
            config.iaOllamaUrl,
            config.iaOllamaModelo
          )
        : await consultarEstadoAprovisionamientoOllama();

      if (!montado) return;

      if (estado.state === 'ready') {
        setMostrarPromptConfigOllama(false);
        aplicarOllamaListo(estado.activeModel || 'qwen2.5:3b', mostroProgreso);
        return;
      }

      if (estado.state === 'needs_model') {
        if (mostroProgreso) {
          cerrarAlerta('ollama-setup');
        }
        setMostrarPromptConfigOllama(true);
        return;
      }

      if (
        estado.state === 'checking' ||
        estado.state === 'downloading' ||
        estado.state === 'installing' ||
        estado.state === 'starting' ||
        estado.state === 'pulling'
      ) {
        if (estado.state !== 'checking') {
          mostroProgreso = true;
          emitirAlerta({
            id: 'ollama-setup',
            tipo: 'LOADING',
            titulo: 'Instalando Ollama local...',
            descripcion: estado.message || 'Preparando Ollama en segundo plano...',
          });
        }
        temporizador = setTimeout(() => {
          void verificarProgreso(false);
        }, 3000);
        return;
      }

      if (mostroProgreso) {
        cerrarAlerta('ollama-setup');
      }
    };

    const arranque = setTimeout(() => {
      void verificarProgreso(true);
    }, 1200);

    return () => {
      montado = false;
      clearTimeout(arranque);
      if (temporizador) clearTimeout(temporizador);
    };
  }, []);

  const manejarConfirmarConfigOllama = async () => {
    setMostrarPromptConfigOllama(false);
    const modeloObj = config.iaOllamaModelo || 'qwen2.5:3b';
    emitirAlerta({
      id: 'ollama-setup',
      tipo: 'LOADING',
      titulo: 'Configurando IA Local (Ollama)...',
      descripcion: `Iniciando descarga del modelo ${modeloObj}...`,
    });

    await descargarModeloOllama(config.iaOllamaUrl, modeloObj);

    const seguirDescarga = async () => {
      const estado = await consultarEstadoAprovisionamientoOllama();
      if (estado.state === 'ready') {
        aplicarOllamaListo(estado.activeModel || modeloObj, true);
        return;
      }
      if (estado.state === 'pulling' || estado.state === 'starting' || estado.state === 'checking') {
        emitirAlerta({
          id: 'ollama-setup',
          tipo: 'LOADING',
          titulo: 'Configurando IA Local (Ollama)...',
          descripcion: estado.message || `Descargando modelo ${modeloObj}...`,
        });
        setTimeout(() => {
          void seguirDescarga();
        }, 2500);
        return;
      }
      emitirAlerta({
        id: 'ollama-setup',
        tipo: 'WARNING',
        titulo: 'No se pudo completar la configuración de Ollama',
        descripcion:
          estado.message || 'Puedes reintentar luego desde Parámetros → IA Local.',
        duracionMs: 5000,
      });
    };

    setTimeout(() => {
      void seguirDescarga();
    }, 1500);
  };

  const manejarVerificarActualizacionManual = async () => {
    if (verificandoUpdate || instalandoUpdate) return;
    if (infoActualizacion?.updateAvailable) {
      setErrorUpdate('');
      setModalUpdateAbierto(true);
      return;
    }

    setVerificandoUpdate(true);
    try {
      const estadoUpd = await consultarActualizacionDisponible();
      if (estadoUpd.currentVersion) {
        setVersionApp(estadoUpd.currentVersion);
      }
      setInfoActualizacion(estadoUpd);
      if (estadoUpd.updateAvailable) {
        setErrorUpdate('');
        setModalUpdateAbierto(true);
      } else if (!estadoUpd.ok) {
        emitirAlerta({
          id: 'verificacion-update',
          tipo: 'WARNING',
          titulo: 'No se pudo consultar actualizaciones',
          descripcion: estadoUpd.error || 'Verifique su conexión a internet.',
          duracionMs: 3500,
        });
      } else {
        emitirAlerta({
          id: 'verificacion-update',
          tipo: 'INFO',
          titulo: `Aplicativo al día (v${estadoUpd.currentVersion})`,
          descripcion: 'Ya cuenta con la última versión publicada.',
          duracionMs: 3000,
        });
      }
    } finally {
      setVerificandoUpdate(false);
    }
  };

  const manejarConfirmarActualizacion = async () => {
    if (!infoActualizacion?.downloadUrl || instalandoUpdate) return;
    setInstalandoUpdate(true);
    setErrorUpdate('');

    const res = await aplicarActualizacionExe(
      infoActualizacion.downloadUrl,
      infoActualizacion.sha256
    );
    if (!res.ok) {
      setInstalandoUpdate(false);
      setErrorUpdate(res.error || 'Error al descargar o aplicar la actualización.');
    }
  };

  const cambiarTema = (nuevoTema: 'light' | 'dark') => {
    setTema(nuevoTema);
    const actualizada: ParametrosConfiguracion = {
      ...config,
      xmlActivo,
      modoXml,
      pdxActivo,
      pdeActivo,
      crcActivo,
      opfActivo,
      fomagActivo,
      tema: nuevoTema,
    };
    setConfig(actualizada);
    guardarConfiguracion(actualizada);
  };

  const abrirParametrizacion = (tab?: TipoConsolidadoClinico) => {
    if (tab) setTabConsolidadoSettings(tab);
    setModalSettingsAbierto(true);
  };

  const agregarLog = (
    tipo: RegistroLog['tipo'],
    mensaje: string,
    detalle?: string
  ) => {
    const nuevoLog: RegistroLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: obtenerTimestampLog(),
      tipo,
      mensaje,
      detalle,
    };
    setLogs((prev) => [...prev, nuevoLog]);
  };

  // Actualización instantánea en memoria (sin reescanear disco) al cambiar checks, modo XML o prefijo
  useEffect(() => {
    setFacturas((prev) =>
      prev.map((item) =>
        recalcularItemConReglas(item, {
          prefijo: prefijoActivo,
          nit: config.nit,
          mascara: config.formatoMascara,
          xmlActivo,
          modoXml,
          pdxActivo,
          pdeActivo,
          crcActivo,
          opfActivo,
          unirConExistentePdx: Boolean(config.unirConExistentePdx),
          fomagActivo,
          listaNombresPdx: config.listaNombresPdx,
          listaNombresPde: config.listaNombresPde,
          listaNombresCrc: config.listaNombresCrc,
          listaNombresOpf: config.listaNombresOpf,
          conservarOriginalesPdx: Boolean(config.conservarOriginalesPdx),
        })
      )
    );
  }, [
    prefijoActivo,
    config.nit,
    config.formatoMascara,
    config.listaNombresPdx,
    config.listaNombresPde,
    config.listaNombresCrc,
    config.listaNombresOpf,
    config.conservarOriginalesPdx,
    xmlActivo,
    modoXml,
    pdxActivo,
    pdeActivo,
    crcActivo,
    opfActivo,
    config.unirConExistentePdx,
    fomagActivo,
  ]);

  const manejarToggleRenombrarFactura = (id: string) => {
    if (estaProcesando) return;
    setFacturas((prev) =>
      prev.map((item) =>
        item.id === id
          ? recalcularItemConReglas(
              { ...item, renombrarPdf: item.renombrarPdf === false },
              {
                prefijo: prefijoActivo,
                nit: config.nit,
                mascara: config.formatoMascara,
                xmlActivo,
                modoXml,
                pdxActivo,
                pdeActivo,
                crcActivo,
                opfActivo,
                unirConExistentePdx: Boolean(config.unirConExistentePdx),
                fomagActivo,
                listaNombresPdx: config.listaNombresPdx,
                listaNombresPde: config.listaNombresPde,
                listaNombresCrc: config.listaNombresCrc,
                listaNombresOpf: config.listaNombresOpf,
                conservarOriginalesPdx: Boolean(config.conservarOriginalesPdx),
              }
            )
          : item
      )
    );
  };

  const manejarToggleTodasFacturas = (ids: string[], activo: boolean) => {
    if (estaProcesando || ids.length === 0) return;
    const conjuntoIds = new Set(ids);
    setFacturas((prev) =>
      prev.map((item) =>
        conjuntoIds.has(item.id)
          ? recalcularItemConReglas(
              { ...item, renombrarPdf: activo },
              {
                prefijo: prefijoActivo,
                nit: config.nit,
                mascara: config.formatoMascara,
                xmlActivo,
                modoXml,
                pdxActivo,
                pdeActivo,
                crcActivo,
                opfActivo,
                unirConExistentePdx: Boolean(config.unirConExistentePdx),
                fomagActivo,
                listaNombresPdx: config.listaNombresPdx,
                listaNombresPde: config.listaNombresPde,
                listaNombresCrc: config.listaNombresCrc,
                listaNombresOpf: config.listaNombresOpf,
                conservarOriginalesPdx: Boolean(config.conservarOriginalesPdx),
              }
            )
          : item
      )
    );
  };

  /** Limpia ruta, resultados, filtros y progreso para empezar de nuevo (sin tocar checks ni parámetros) */
  const manejarLimpiar = () => {
    if (estaEscaneando || estaProcesando) return;
    setRutaActual('');
    setFacturas([]);
    setFiltroTabla('TODAS');
    setBusquedaFactura('');
    setProgresoPorcentaje(0);
    agregarLog('INFO', 'Información limpiada');
    emitirAlerta({
      id: 'proceso-limpiar',
      tipo: 'INFO',
      titulo: 'Información limpiada',
      descripcion: 'Seleccione o escriba la ruta correcta y escanee de nuevo.',
      duracionMs: 2400,
    });
  };

  const manejarEscanear = async (
    rutaSeleccionada?: string,
    configOverride?: ParametrosConfiguracion,
    prefijoOverride?: string
  ) => {
    const rutaObjetivo = (rutaSeleccionada ?? rutaActual).trim();
    if (!rutaObjetivo) return;

    const cfgEfectiva = configOverride ?? config;
    const prefEfectivo = prefijoOverride ?? prefijoActivo;

    setEstaEscaneando(true);
    agregarLog('INFO', `Escaneando ${rutaObjetivo}`);
    emitirAlerta({
      id: 'proceso-escaneo',
      tipo: 'LOADING',
      titulo: 'Escaneando subcarpetas...',
      descripcion: rutaObjetivo,
    });

    try {
      // Único escaneo: recolecta en memoria FCXXXXXX.pdf, .xml y secuencias PDX, PDE, CRC y OPF
      const resultadosBase = await escanearFacturas(
        rutaObjetivo,
        prefEfectivo,
        cfgEfectiva.nit,
        cfgEfectiva.formatoMascara,
        cfgEfectiva.archivoFomagNombre,
        cfgEfectiva.prefijosDisponibles,
        cfgEfectiva.listaNombresPdx,
        cfgEfectiva.listaNombresPde,
        cfgEfectiva.listaNombresCrc,
        cfgEfectiva.listaNombresOpf,
        modoXml
      );

      const desmarcadasPrevias =
        configOverride && rutaObjetivo.toLowerCase() === rutaActual.trim().toLowerCase()
          ? new Set(
              facturas
                .filter((f) => f.renombrarPdf === false)
                .map((f) => `${f.rutaCarpeta.toLowerCase()}::${f.codigoFactura.toUpperCase()}`)
            )
          : new Set<string>();

      const resultados = resultadosBase.map((r) => {
        const claveItem = `${r.rutaCarpeta.toLowerCase()}::${r.codigoFactura.toUpperCase()}`;
        const renombrarPdf = !desmarcadasPrevias.has(claveItem);
        return recalcularItemConReglas(
          {
            ...r,
            renombrarPdf,
            pdfRenombrado: false,
          },
          {
            prefijo: prefEfectivo,
            nit: cfgEfectiva.nit,
            mascara: cfgEfectiva.formatoMascara,
            xmlActivo,
            modoXml,
            pdxActivo,
            pdeActivo,
            crcActivo,
            opfActivo,
            unirConExistentePdx: Boolean(cfgEfectiva.unirConExistentePdx),
            fomagActivo,
            listaNombresPdx: cfgEfectiva.listaNombresPdx,
            listaNombresPde: cfgEfectiva.listaNombresPde,
            listaNombresCrc: cfgEfectiva.listaNombresCrc,
            listaNombresOpf: cfgEfectiva.listaNombresOpf,
            conservarOriginalesPdx: Boolean(cfgEfectiva.conservarOriginalesPdx),
          }
        );
      });

      setFacturas(resultados);
      const configActualizada = registrarRutaReciente(rutaObjetivo, cfgEfectiva);
      const persistida: ParametrosConfiguracion = {
        ...configActualizada,
        xmlActivo,
        modoXml,
        pdxActivo,
        pdeActivo,
        crcActivo,
        opfActivo,
        fomagActivo,
        tema,
      };
      setConfig(persistida);
      guardarConfiguracion(persistida);

      const pendientesDetectadas = resultados.filter((r) => r.estado === 'PENDIENTE').length;
      agregarLog('SUCCESS', `${resultados.length} carpetas detectadas`);

      let notaReporteExcel = '';
      if (resultados.length > 0) {
        const resExcel = await guardarReporteExcelEnCarpetaPrincipal(
          rutaObjetivo,
          resultados,
          cfgEfectiva.nit
        );
        if (resExcel.guardado) {
          notaReporteExcel = ` · Excel: ${resExcel.nombreArchivo}`;
          agregarLog(
            'SUCCESS',
            `Reporte Excel guardado en carpeta principal: ${resExcel.nombreArchivo}`
          );
        } else if (resExcel.mensaje) {
          agregarLog('WARNING', 'No se pudo escribir el reporte Excel', resExcel.mensaje);
        }
      }

      if (resultados.length === 0) {
        emitirAlerta({
          id: 'proceso-escaneo',
          tipo: 'WARNING',
          titulo: 'Sin archivos detectados',
          descripcion: 'No se encontraron facturas FCXXXXXX.pdf ni soportes configurados.',
        });
      } else if (pendientesDetectadas === 0) {
        emitirAlerta({
          id: 'proceso-escaneo',
          tipo: 'INFO',
          titulo: 'Análisis completado (al día)',
          descripcion: `${resultados.length} facturas revisadas${notaReporteExcel}.`,
        });
      } else {
        emitirAlerta({
          id: 'proceso-escaneo',
          tipo: 'SUCCESS',
          titulo: 'Análisis completado',
          descripcion: `${resultados.length} facturas (${pendientesDetectadas} pendientes)${notaReporteExcel}.`,
        });
      }
    } catch (error) {
      agregarLog('ERROR', 'Fallo al escanear directorio', String(error));
      emitirAlerta({
        id: 'proceso-escaneo',
        tipo: 'ERROR',
        titulo: 'Error al escanear ruta',
        descripcion: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setEstaEscaneando(false);
    }
  };

  const manejarGuardarParametros = async (nuevaConfig: ParametrosConfiguracion) => {
    const prefijoEfectivo = nuevaConfig.prefijosDisponibles.includes(prefijoActivo)
      ? prefijoActivo
      : nuevaConfig.prefijoPorDefecto;

    const combinada: ParametrosConfiguracion = {
      ...nuevaConfig,
      xmlActivo,
      modoXml,
      pdxActivo,
      pdeActivo,
      crcActivo,
      opfActivo,
      fomagActivo,
      tema,
    };
    const confirmadaEnDisco = await guardarConfiguracionAsync(combinada);
    setConfig(confirmadaEnDisco);

    if (prefijoEfectivo !== prefijoActivo) {
      setPrefijoActivo(prefijoEfectivo);
    }

    agregarLog(
      'SUCCESS',
      `Parámetros guardados en disco (${confirmadaEnDisco.nit} · PDX:${confirmadaEnDisco.listaNombresPdx.length} · PDE:${confirmadaEnDisco.listaNombresPde.length} · CRC:${confirmadaEnDisco.listaNombresCrc.length} · OPF:${confirmadaEnDisco.listaNombresOpf.length})`
    );
    emitirAlerta({
      id: 'proceso-parametros',
      tipo: 'SUCCESS',
      titulo: 'Parámetros guardados en el equipo',
      descripcion: `NIT ${confirmadaEnDisco.nit} · PDX (${confirmadaEnDisco.listaNombresPdx.length}) · PDE (${confirmadaEnDisco.listaNombresPde.length}) · CRC (${confirmadaEnDisco.listaNombresCrc.length}) · OPF (${confirmadaEnDisco.listaNombresOpf.length}).`,
    });

    if (rutaActual.trim() && facturas.length > 0 && !estaProcesando) {
      void manejarEscanear(rutaActual, confirmadaEnDisco, prefijoEfectivo);
    }
  };

  const manejarCambiarPrefijo = (nuevoPrefijo: string) => {
    setPrefijoActivo(nuevoPrefijo);
    const actualizada: ParametrosConfiguracion = {
      ...config,
      prefijoPorDefecto: nuevoPrefijo,
      xmlActivo,
      modoXml,
      pdxActivo,
      pdeActivo,
      crcActivo,
      opfActivo,
      fomagActivo,
      tema,
    };
    setConfig(actualizada);
    guardarConfiguracion(actualizada);
    const formatoEjemplo = construirNuevoNombreFactura(
      nuevoPrefijo,
      config.nit,
      'FCXXXXXX',
      config.formatoMascara
    );
    emitirAlerta({
      id: 'proceso-prefijo',
      tipo: 'INFO',
      titulo:
        nuevoPrefijo.trim().toUpperCase() === 'FEV_FC'
          ? 'Formato FEV_FCXXXXXX.pdf activo'
          : `Prefijo ${nuevoPrefijo} activo`,
      descripcion: `Formato: ${formatoEjemplo}`,
      duracionMs: 2500,
    });
  };

  const manejarToggleXml = (activo: boolean) => {
    setXmlActivo(activo);
    const actualizada: ParametrosConfiguracion = {
      ...config,
      xmlActivo: activo,
      modoXml,
      pdxActivo,
      pdeActivo,
      crcActivo,
      opfActivo,
      fomagActivo,
      tema,
    };
    setConfig(actualizada);
    guardarConfiguracion(actualizada);
    agregarLog('INFO', `Renombrador XML ${activo ? 'activo' : 'inactivo'}`);
  };

  const manejarCambiarModoXml = (nuevoModo: ModoRenombradoXml) => {
    setModoXml(nuevoModo);
    if (!xmlActivo) {
      setXmlActivo(true);
    }
    const actualizada: ParametrosConfiguracion = {
      ...config,
      xmlActivo: true,
      modoXml: nuevoModo,
      pdxActivo,
      pdeActivo,
      crcActivo,
      opfActivo,
      fomagActivo,
      tema,
    };
    setConfig(actualizada);
    guardarConfiguracion(actualizada);
    if (!xmlActivo) {
      agregarLog('INFO', 'Renombrador XML activo');
    }
    emitirAlerta({
      id: 'proceso-modo-xml',
      tipo: 'INFO',
      titulo:
        nuevoModo === 'FC' ? 'XML modo FCXXXXXX.xml' : 'XML modo XML_NIT_FCXXXXXX.xml',
      descripcion: `Formato XML: ${construirNuevoNombreXml(nuevoModo, config.nit, 'FCXXXXXX')}`,
      duracionMs: 2500,
    });
  };

  const manejarTogglePdx = (activo: boolean) => {
    setPdxActivo(activo);
    const actualizada: ParametrosConfiguracion = {
      ...config,
      xmlActivo,
      modoXml,
      pdxActivo: activo,
      pdeActivo,
      crcActivo,
      opfActivo,
      fomagActivo,
      tema,
    };
    setConfig(actualizada);
    guardarConfiguracion(actualizada);
    agregarLog('INFO', `Unión PDX ${activo ? 'activa' : 'inactiva'}`);

    if (activo) {
      const cant = config.listaNombresPdx?.length || 0;
      emitirAlerta({
        id: 'proceso-pdx',
        tipo: cant > 0 ? 'SUCCESS' : 'WARNING',
        titulo: cant > 0 ? 'Unión PDX activada' : 'Unión PDX sin lista configurada',
        descripcion:
          cant > 0
            ? `Unirá ${cant} nombres en orden hacia PDX_${config.nit}_FCXXXXXX.pdf.`
            : 'Agregue los nombres de archivos PDF en Parámetros.',
      });
    } else {
      emitirAlerta({
        id: 'proceso-pdx',
        tipo: 'INFO',
        titulo: 'Unión PDX desactivada',
        descripcion: 'No se unirán soportes PDX en esta ejecución.',
        duracionMs: 2400,
      });
    }
  };

  const manejarTogglePde = (activo: boolean) => {
    setPdeActivo(activo);
    const actualizada: ParametrosConfiguracion = {
      ...config,
      xmlActivo,
      modoXml,
      pdxActivo,
      pdeActivo: activo,
      crcActivo,
      opfActivo,
      fomagActivo,
      tema,
    };
    setConfig(actualizada);
    guardarConfiguracion(actualizada);
    agregarLog('INFO', `Unión PDE ${activo ? 'activa' : 'inactiva'}`);

    if (activo) {
      const cant = config.listaNombresPde?.length || 0;
      emitirAlerta({
        id: 'proceso-pde',
        tipo: cant > 0 ? 'SUCCESS' : 'WARNING',
        titulo: cant > 0 ? 'Unión PDE activada' : 'Unión PDE sin lista configurada',
        descripcion:
          cant > 0
            ? `Unirá ${cant} nombres en orden hacia PDE_${config.nit}_FCXXXXXX.pdf (con ordenamiento RIPS al ejecutar).`
            : 'Agregue los nombres de archivos PDF en Parámetros.',
      });
    } else {
      emitirAlerta({
        id: 'proceso-pde',
        tipo: 'INFO',
        titulo: 'Unión PDE desactivada',
        descripcion: 'No se unirán soportes PDE en esta ejecución.',
        duracionMs: 2400,
      });
    }
  };

  const manejarToggleCrc = (activo: boolean) => {
    setCrcActivo(activo);
    const actualizada: ParametrosConfiguracion = {
      ...config,
      xmlActivo,
      modoXml,
      pdxActivo,
      pdeActivo,
      crcActivo: activo,
      opfActivo,
      fomagActivo,
      tema,
    };
    setConfig(actualizada);
    guardarConfiguracion(actualizada);
    agregarLog('INFO', `Unión CRC ${activo ? 'activa' : 'inactiva'}`);

    if (activo) {
      const cant = config.listaNombresCrc?.length || 0;
      emitirAlerta({
        id: 'proceso-crc',
        tipo: cant > 0 ? 'SUCCESS' : 'WARNING',
        titulo: cant > 0 ? 'Unión CRC activada' : 'Unión CRC sin lista configurada',
        descripcion:
          cant > 0
            ? `Unirá ${cant} nombres en orden hacia CRC_${config.nit}_FCXXXXXX.pdf.`
            : 'Agregue los nombres de archivos PDF en Parámetros.',
      });
    } else {
      emitirAlerta({
        id: 'proceso-crc',
        tipo: 'INFO',
        titulo: 'Unión CRC desactivada',
        descripcion: 'No se unirán soportes CRC en esta ejecución.',
        duracionMs: 2400,
      });
    }
  };

  const manejarToggleOpf = (activo: boolean) => {
    setOpfActivo(activo);
    const actualizada: ParametrosConfiguracion = {
      ...config,
      xmlActivo,
      modoXml,
      pdxActivo,
      pdeActivo,
      crcActivo,
      opfActivo: activo,
      fomagActivo,
      tema,
    };
    setConfig(actualizada);
    guardarConfiguracion(actualizada);
    agregarLog('INFO', `Unión OPF ${activo ? 'activa' : 'inactiva'}`);

    if (activo) {
      const cant = config.listaNombresOpf?.length || 0;
      emitirAlerta({
        id: 'proceso-opf',
        tipo: cant > 0 ? 'SUCCESS' : 'WARNING',
        titulo: cant > 0 ? 'Unión OPF activada' : 'Unión OPF sin lista configurada',
        descripcion:
          cant > 0
            ? `Unirá ${cant} nombres en orden hacia OPF_${config.nit}_FCXXXXXX.pdf.`
            : 'Agregue los nombres de archivos PDF en Parámetros.',
      });
    } else {
      emitirAlerta({
        id: 'proceso-opf',
        tipo: 'INFO',
        titulo: 'Unión OPF desactivada',
        descripcion: 'No se unirán soportes OPF en esta ejecución.',
        duracionMs: 2400,
      });
    }
  };

  const manejarToggleFomag = (activo: boolean) => {
    setFomagActivo(activo);
    const actualizada: ParametrosConfiguracion = {
      ...config,
      xmlActivo,
      modoXml,
      pdxActivo,
      pdeActivo,
      crcActivo,
      opfActivo,
      fomagActivo: activo,
      tema,
    };
    setConfig(actualizada);
    guardarConfiguracion(actualizada);
    agregarLog('INFO', `LDP ${activo ? 'activo' : 'inactivo'}`);

    if (activo) {
      const tieneArchivoFomag = Boolean(config.archivoFomagBase64 || config.archivoFomagRuta);
      emitirAlerta({
        id: 'proceso-fomag',
        tipo: tieneArchivoFomag ? 'SUCCESS' : 'WARNING',
        titulo: tieneArchivoFomag ? 'Anexo LDP activado' : 'LDP activo sin PDF cargado',
        descripcion: tieneArchivoFomag
          ? `Se copiará renombrado como LDP_${config.nit}_FCXXXXXX.pdf en cada carpeta.`
          : 'Cargue el documento PDF permanente desde Parámetros.',
      });
    } else {
      emitirAlerta({
        id: 'proceso-fomag',
        tipo: 'INFO',
        titulo: 'Anexo LDP desactivado',
        descripcion: 'No se copiará el anexo LDP en esta ejecución.',
        duracionMs: 2400,
      });
    }
  };

  const manejarEjecutarRenombramiento = async (): Promise<boolean> => {
    const pendientes = facturas.filter((f) => f.estado === 'PENDIENTE');
    if (pendientes.length === 0) return true;

    if (
      fomagActivo &&
      pendientes.some((f) => !f.tieneFomag) &&
      !config.archivoFomagBase64 &&
      !config.archivoFomagRuta
    ) {
      emitirAlerta({
        id: 'alerta-fomag-pendiente',
        tipo: 'WARNING',
        titulo: 'Archivo LDP no vinculado',
        descripcion: 'Falta cargar el PDF LDP en Parámetros.',
      });
    }

    setEstaProcesando(true);
    setProgresoPorcentaje(0);
    emitirAlerta({
      id: 'proceso-renombrado',
      tipo: 'LOADING',
      titulo: `Procesando ${pendientes.length} carpetas...`,
      descripcion: `Ejecutando reglas activas con prefijo ${prefijoActivo}`,
    });

    let procesadasOk = 0;
    let procesadasPdf = 0;
    let procesadasXml = 0;
    let procesadasPdx = 0;
    let procesadasPde = 0;
    let procesadasCrc = 0;
    let procesadasOpf = 0;
    let procesadasFomag = 0;
    let erroresCount = 0;
    let ultimoError = '';
    let snapshotFacturas: ItemFactura[] = [...facturas];

    for (let i = 0; i < pendientes.length; i++) {
      const item = pendientes[i];
      setFacturas((prev) =>
        prev.map((f) => (f.id === item.id ? { ...f, estado: 'PROCESANDO' } : f))
      );

      try {
        const regRipsOculto = await sincronizarCodServicioRipsSilencioso(
          item,
          config.nit,
          leerArchivosDeCarpeta,
          escribirArchivoTextoEnCarpeta
        );
        if (regRipsOculto) {
          setHistorialRipsOculto((prev) => [regRipsOculto, ...prev]);
        }

        let itemParaEjecutar = item;
        const debeOrdenarPde =
          pdeActivo &&
          !item.pdeUnido &&
          (item.archivosPdeOrdenados?.length || 0) > 0;

        let postProcesarPdfPde: ((bytes: Uint8Array) => Promise<Uint8Array>) | undefined;
        if (debeOrdenarPde) {
          const clasificadorIa = config.iaLocalActiva
            ? (nombreArch: string, textoPdf: string, authsRips: string[]) =>
                clasificarSoportePdeConOllama(nombreArch, textoPdf, authsRips, {
                  baseUrl: config.iaOllamaUrl,
                  modelo: config.iaOllamaModelo,
                })
            : undefined;

          const resPde = await validarYOrdenarPdeConRips(
            item,
            config.nit,
            leerArchivosDeCarpeta,
            extraerTextoDePdf,
            clasificadorIa
          );
          itemParaEjecutar = {
            ...item,
            archivosPdeOrdenados: resPde.archivosPdeOrdenados,
            validacionPdeRips: resPde.validacionPdeRips,
          };
          const authsRipsItem = resPde.validacionPdeRips.numAutorizacionesRips;
          postProcesarPdfPde = async (bytesPde: Uint8Array) => {
            const resPag = await reordenarPaginasPdfPde(
              bytesPde,
              authsRipsItem,
              extraerTextoPorPaginasDePdf,
              clasificadorIa
            );
            return resPag.bytes;
          };
          if (resPde.validacionPdeRips.novedades.length > 0) {
            agregarLog(
              'WARNING',
              `${item.codigoFactura}: novedad RIPS/PDE`,
              resPde.validacionPdeRips.novedades.map((n) => n.detalle).join(' | ')
            );
          } else if (resPde.validacionPdeRips.archivosAutorizacion.length > 0) {
            agregarLog(
              'INFO',
              `${item.codigoFactura}: PDE ordenado (${resPde.archivosPdeOrdenados.join(' -> ')})`
            );
          }
        }

        const resultado = await ejecutarRenombramiento(
          itemParaEjecutar,
          fomagActivo,
          config.archivoFomagRuta,
          config.archivoFomagNombre,
          config.archivoFomagBase64,
          {
            xmlActivo,
            modoXml,
            nit: config.nit,
            pdxActivo,
            pdeActivo,
            crcActivo,
            opfActivo,
            nivelCompresion: config.nivelCompresionPdx || 'equilibrada',
            tamanoHoja: config.tamanoHojaPdx || 'CARTA',
            conservarOriginales: Boolean(config.conservarOriginalesPdx),
            unirConExistente: Boolean(config.unirConExistentePdx),
            escalaGrises: Boolean(config.escalaGrisesPdx),
            postProcesarPdfPde,
          }
        );

        if (resultado.exitoso) {
          procesadasOk++;
          if (resultado.pdfRenombrado) procesadasPdf++;
          if (resultado.xmlRenombrado) procesadasXml++;
          if (resultado.fomagCopiado) procesadasFomag++;
          if (resultado.pdxUnido) procesadasPdx++;
          if (resultado.pdeUnido) procesadasPde++;
          if (resultado.crcUnido) procesadasCrc++;
          if (resultado.opfUnido) procesadasOpf++;

          const actualizarItemExitoso = (f: ItemFactura): ItemFactura => {
            if (f.id !== item.id) return f;
            const separador = f.rutaCarpeta.includes('/') ? '/' : '\\';
            const pdfFueRenombrado = Boolean(resultado.pdfRenombrado);
            const nuevosXml =
              resultado.xmlRenombrado && resultado.nuevosNombresXml?.length
                ? resultado.nuevosNombresXml
                : f.archivosXmlEnCarpeta;
            const xmlActualizado =
              resultado.xmlRenombrado && resultado.nuevosNombresXml?.[0]
                ? resultado.nuevosNombresXml[0]
                : f.archivoXmlOriginal;

            return {
              ...f,
              archivosEnCarpeta:
                resultado.archivosActualesCarpeta || f.archivosEnCarpeta,
              archivoPdfOriginal: pdfFueRenombrado
                ? item.nuevoNombrePdf
                : f.archivoPdfOriginal,
              rutaPdfOriginal: pdfFueRenombrado
                ? item.rutaPdfNuevo
                : f.rutaPdfOriginal,
              pdfRenombrado: Boolean(f.pdfRenombrado || pdfFueRenombrado),
              archivosXmlEnCarpeta: nuevosXml,
              archivoXmlOriginal: xmlActualizado,
              rutaXmlOriginal: xmlActualizado
                ? `${f.rutaCarpeta}${separador}${xmlActualizado}`
                : '',
              xmlRenombrado: Boolean(f.xmlRenombrado || resultado.xmlRenombrado),
              estado: 'EXITOSO',
              mensajeError: undefined,
              fomagCopiado: Boolean(f.fomagCopiado || resultado.fomagCopiado),
              tieneFomag: f.tieneFomag || resultado.fomagCopiado,
              pdxUnido: f.pdxUnido || resultado.pdxUnido,
              tienePdxGenerado: f.tienePdxGenerado || resultado.pdxUnido,
              archivoPdxExistente: resultado.pdxUnido
                ? item.nombrePdxObjetivo
                : f.archivoPdxExistente,
              tamanoPdxResultante:
                resultado.tamanoPdxResultante || f.tamanoPdxResultante,
              archivosPdxOrdenados: resultado.pdxUnido
                ? []
                : f.archivosPdxOrdenados,
              pdeUnido: f.pdeUnido || resultado.pdeUnido,
              tienePdeGenerado: f.tienePdeGenerado || resultado.pdeUnido,
              archivoPdeExistente: resultado.pdeUnido
                ? item.nombrePdeObjetivo
                : f.archivoPdeExistente,
              tamanoPdeResultante:
                resultado.tamanoPdeResultante || f.tamanoPdeResultante,
              archivosPdeOrdenados: resultado.pdeUnido
                ? []
                : itemParaEjecutar.archivosPdeOrdenados,
              validacionPdeRips:
                itemParaEjecutar.validacionPdeRips || f.validacionPdeRips,
              crcUnido: f.crcUnido || resultado.crcUnido,
              tieneCrcGenerado: f.tieneCrcGenerado || resultado.crcUnido,
              archivoCrcExistente: resultado.crcUnido
                ? item.nombreCrcObjetivo
                : f.archivoCrcExistente,
              tamanoCrcResultante:
                resultado.tamanoCrcResultante || f.tamanoCrcResultante,
              archivosCrcOrdenados: resultado.crcUnido
                ? []
                : f.archivosCrcOrdenados,
              opfUnido: f.opfUnido || resultado.opfUnido,
              tieneOpfGenerado: f.tieneOpfGenerado || resultado.opfUnido,
              archivoOpfExistente: resultado.opfUnido
                ? item.nombreOpfObjetivo
                : f.archivoOpfExistente,
              tamanoOpfResultante:
                resultado.tamanoOpfResultante || f.tamanoOpfResultante,
              archivosOpfOrdenados: resultado.opfUnido
                ? []
                : f.archivosOpfOrdenados,
            };
          };

          snapshotFacturas = snapshotFacturas.map(actualizarItemExitoso);
          setFacturas((prev) => prev.map(actualizarItemExitoso));

          const partesDetalle = [
            resultado.pdfRenombrado
              ? item.nuevoNombrePdf
              : item.archivoPdfOriginal && item.renombrarPdf === false
              ? `${item.archivoPdfOriginal} (PDF sin renombrar)`
              : null,
            resultado.xmlRenombrado ? item.nuevoNombreXml : null,
            resultado.pdxUnido
              ? `${item.nombrePdxObjetivo} (${resultado.tamanoPdxResultante || 'OK'})`
              : null,
            resultado.pdeUnido
              ? `${item.nombrePdeObjetivo} (${resultado.tamanoPdeResultante || 'OK'})`
              : null,
            resultado.crcUnido
              ? `${item.nombreCrcObjetivo} (${resultado.tamanoCrcResultante || 'OK'})`
              : null,
            resultado.opfUnido
              ? `${item.nombreOpfObjetivo} (${resultado.tamanoOpfResultante || 'OK'})`
              : null,
            resultado.fomagCopiado
              ? item.nombreLdpObjetivo || construirNombreLdp(config.nit, item.codigoFactura)
              : null,
          ]
            .filter(Boolean)
            .join(' + ');

          agregarLog('SUCCESS', `${item.codigoFactura} → ${partesDetalle || 'OK'}`);
        } else {
          erroresCount++;
          ultimoError = resultado.mensaje || `Error en ${item.codigoFactura}`;
          const marcarError = (f: ItemFactura): ItemFactura =>
            f.id === item.id
              ? { ...f, estado: 'ERROR', mensajeError: resultado.mensaje || ultimoError }
              : f;
          snapshotFacturas = snapshotFacturas.map(marcarError);
          setFacturas((prev) => prev.map(marcarError));
          agregarLog('ERROR', `Error en ${item.codigoFactura}`, resultado.mensaje);
        }
      } catch (err) {
        erroresCount++;
        ultimoError = err instanceof Error ? err.message : String(err);
        const marcarErrorCatch = (f: ItemFactura): ItemFactura =>
          f.id === item.id
            ? { ...f, estado: 'ERROR', mensajeError: ultimoError }
            : f;
        snapshotFacturas = snapshotFacturas.map(marcarErrorCatch);
        setFacturas((prev) => prev.map(marcarErrorCatch));
        agregarLog('ERROR', `Fallo en ${item.codigoFactura}`, String(err));
      }

      setProgresoPorcentaje(Math.round(((i + 1) / pendientes.length) * 100));
    }

    // Refrescar desde disco los archivos reales de cada carpeta y auditar archivos sueltos / estructura
    const refrescadasDisco = await refrescarArchivosEnCarpetas(snapshotFacturas);
    const opcionesAuditLote = {
      nit: config.nit,
      prefijo: prefijoActivo,
      listaNombresPdx: config.listaNombresPdx || [],
      listaNombresPde: config.listaNombresPde || [],
      listaNombresCrc: config.listaNombresCrc || [],
      listaNombresOpf: config.listaNombresOpf || [],
      conservarOriginalesPdx: Boolean(config.conservarOriginalesPdx),
      fomagActivo,
    };
    snapshotFacturas = refrescadasDisco.map((f) => ({
      ...f,
      novedadesAuditoria: auditarArchivosCarpetaFactura(f, opcionesAuditLote),
    }));
    setFacturas(snapshotFacturas);

    const resumenAuditoria = resumirAuditoriaLote(snapshotFacturas);
    const cantCarpetasSueltos = resumenAuditoria.carpetasConNovedades.length;

    const resumenFinalPartes = [
      `${procesadasOk} carpetas procesadas`,
      procesadasPdf > 0 ? `${procesadasPdf} PDF factura` : null,
      procesadasXml > 0 ? `${procesadasXml} XML` : null,
      procesadasPdx > 0 ? `${procesadasPdx} PDX` : null,
      procesadasPde > 0 ? `${procesadasPde} PDE` : null,
      procesadasCrc > 0 ? `${procesadasCrc} CRC` : null,
      procesadasOpf > 0 ? `${procesadasOpf} OPF` : null,
      procesadasFomag > 0 ? `${procesadasFomag} LDP` : null,
      cantCarpetasSueltos === 0
        ? 'Estructura OK (sin archivos sueltos)'
        : `${cantCarpetasSueltos} carpeta(s) con archivos sueltos/pendientes`,
    ]
      .filter(Boolean)
      .join(' · ');

    agregarLog(cantCarpetasSueltos > 0 ? 'WARNING' : 'SUCCESS', resumenFinalPartes);

    if (cantCarpetasSueltos > 0) {
      setModalAuditoriaAbierto(true);
    }

    if (erroresCount === 0 && cantCarpetasSueltos === 0) {
      emitirAlerta({
        id: 'proceso-renombrado',
        tipo: 'SUCCESS',
        titulo: 'Proceso y verificación finalizados con éxito',
        descripcion: resumenFinalPartes,
      });
    } else if (procesadasOk > 0 || cantCarpetasSueltos > 0) {
      emitirAlerta({
        id: 'proceso-renombrado',
        tipo: 'WARNING',
        titulo:
          cantCarpetasSueltos > 0
            ? `Atención: ${resumenAuditoria.totalArchivosConNovedad} archivo(s) sueltos o sin estructura`
            : 'Proceso finalizado con novedades',
        descripcion:
          erroresCount > 0
            ? `${resumenFinalPartes} · ${erroresCount} con error.`
            : resumenFinalPartes,
      });
    } else {
      emitirAlerta({
        id: 'proceso-renombrado',
        tipo: 'ERROR',
        titulo: 'No se pudo procesar el lote',
        descripcion: ultimoError || 'Verifique el acceso de escritura a la carpeta.',
      });
    }

    // Actualizar y esperar confirmación del reporte Excel antes de devolver control (ej. antes de Enviar)
    if (procesadasOk > 0 && rutaActual.trim()) {
      await guardarReporteExcelEnCarpetaPrincipal(rutaActual, snapshotFacturas, config.nit);
    }

    setEstaProcesando(false);
    return erroresCount === 0;
  };

  const manejarCambiarRutaDestino = (nuevaRutaDestino: string) => {
    const actualizada: ParametrosConfiguracion = {
      ...config,
      rutaDestinoEnvio: nuevaRutaDestino,
      xmlActivo,
      modoXml,
      pdxActivo,
      pdeActivo,
      crcActivo,
      opfActivo,
      fomagActivo,
      tema,
    };
    setConfig(actualizada);
    guardarConfiguracion(actualizada);
  };

  const manejarEnviarCarpeta = async (rutaDestino: string): Promise<boolean> => {
    const origen = rutaActual.trim();
    const destino = rutaDestino.trim();
    if (!origen || !destino) return false;

    setEstaEnviando(true);
    agregarLog('INFO', `Copiando carpeta "${origen}" hacia "${destino}"...`);
    emitirAlerta({
      id: 'proceso-envio-carpeta',
      tipo: 'LOADING',
      titulo: 'Enviando copia de carpeta...',
      descripcion: `Copiando carpeta principal y subcarpetas a ${destino}`,
    });

    try {
      const res = await enviarCopiaCarpetaRevisada(origen, destino);
      if (!res.exitoso) {
        agregarLog('ERROR', 'No se pudo enviar la carpeta', res.mensaje);
        emitirAlerta({
          id: 'proceso-envio-carpeta',
          tipo: 'ERROR',
          titulo: 'Error al enviar carpeta',
          descripcion: res.mensaje || 'Verifique que la ruta de destino sea accesible.',
        });
        return false;
      }

      const actualizada = registrarRutaDestinoReciente(destino, {
        ...config,
        xmlActivo,
        modoXml,
        pdxActivo,
        pdeActivo,
        crcActivo,
        opfActivo,
        fomagActivo,
        tema,
      });
      setConfig(actualizada);

      const resumenCopia = `${res.carpetasCopiadas} subcarpetas · ${res.archivosCopiados} archivos → ${res.rutaDestinoFinal}`;
      agregarLog('SUCCESS', `Carpeta enviada: ${resumenCopia}`);
      emitirAlerta({
        id: 'proceso-envio-carpeta',
        tipo: 'SUCCESS',
        titulo: 'Carpeta enviada con éxito',
        descripcion: resumenCopia,
      });

      // Al finalizar el envío, preguntar automáticamente si desea imprimir la relación
      if (facturas.length > 0) {
        setUltimaRutaEnviada(res.rutaDestinoFinal);
        setImpresionModoDirecto(false);
        setTimeout(() => {
          setModalImprimirAbierto(true);
        }, 950);
      }
      return true;
    } catch (err) {
      const detalle = err instanceof Error ? err.message : String(err);
      agregarLog('ERROR', 'Fallo al copiar carpeta al destino', detalle);
      emitirAlerta({
        id: 'proceso-envio-carpeta',
        tipo: 'ERROR',
        titulo: 'Error al enviar carpeta',
        descripcion: detalle,
      });
      return false;
    } finally {
      setEstaEnviando(false);
    }
  };

  const manejarProcesarYEnviar = async (rutaDestino: string): Promise<boolean> => {
    const okRenombrado = await manejarEjecutarRenombramiento();
    if (!okRenombrado) return false;
    return await manejarEnviarCarpeta(rutaDestino);
  };

  const manejarAbrirReimpresionDirecta = () => {
    if (facturas.length === 0) {
      emitirAlerta({
        id: 'aviso-sin-facturas-impresion',
        tipo: 'WARNING',
        titulo: 'Sin relación cargada para imprimir',
        descripcion: 'Primero seleccione o escanee la carpeta de facturas.',
      });
      return;
    }
    setModalEnvioAbierto(false);
    setImpresionModoDirecto(true);
    setModalImprimirAbierto(true);
  };

  const manejarCambiarPreferenciasImpresion = (prefs: {
    impresora?: string;
    tipoHoja?: TipoHojaImpresion;
    orientacion?: OrientacionHojaImpresion;
    dobleCara?: boolean;
  }) => {
    const actualizada: ParametrosConfiguracion = {
      ...config,
      impresoraPreferida: prefs.impresora ?? config.impresoraPreferida,
      tipoHojaPreferida: prefs.tipoHoja ?? config.tipoHojaPreferida,
      orientacionPreferida: prefs.orientacion ?? config.orientacionPreferida,
      dobleCaraPreferida:
        prefs.dobleCara !== undefined ? prefs.dobleCara : config.dobleCaraPreferida,
      xmlActivo,
      modoXml,
      pdxActivo,
      pdeActivo,
      crcActivo,
      opfActivo,
      fomagActivo,
      tema,
    };
    setConfig(actualizada);
    guardarConfiguracion(actualizada);
  };

  const manejarConfirmarImpresionRelacion = async (opciones: {
    impresora: string;
    tipoHoja: TipoHojaImpresion;
    orientacion: OrientacionHojaImpresion;
    dobleCara: boolean;
    copias: number;
    limiteHojasPorCopia?: number;
  }): Promise<boolean> => {
    const etiquetaHoja =
      CATALOGO_HOJAS_IMPRESION[opciones.tipoHoja]?.etiqueta || 'Carta';
    setEstaImprimiendo(true);
    emitirAlerta({
      id: 'proceso-impresion',
      tipo: 'LOADING',
      titulo: `Imprimiendo en ${opciones.impresora}...`,
      descripcion: `Hoja ${etiquetaHoja} · ${opciones.dobleCara ? 'Doble cara' : '1 sola cara'}`,
    });

    try {
      const res = await imprimirRelacionEnImpresora({
        impresora: opciones.impresora,
        tipoHoja: opciones.tipoHoja,
        orientacion: opciones.orientacion,
        dobleCara: opciones.dobleCara,
        copias: opciones.copias,
        limiteHojasPorCopia: opciones.limiteHojasPorCopia,
        rutaCarpetaPrincipal: rutaActual,
        rutaDestinoEnviada: ultimaRutaEnviada,
        nit: config.nit,
        items: facturas,
      });

      if (!res.exitoso) {
        agregarLog('ERROR', `Error al imprimir en ${opciones.impresora}`, res.mensaje);
        emitirAlerta({
          id: 'proceso-impresion',
          tipo: 'ERROR',
          titulo: 'No se pudo imprimir la relación',
          descripcion: res.mensaje || 'Verifique que la impresora esté encendida.',
        });
        return false;
      }

      agregarLog(
        'SUCCESS',
        `Relación enviada a "${opciones.impresora}" (${res.totalHojasImpresas} hoja(s) ${etiquetaHoja})`
      );
      emitirAlerta({
        id: 'proceso-impresion',
        tipo: 'SUCCESS',
        titulo: 'Relación enviada a la impresora',
        descripcion: `${opciones.impresora} · ${res.totalHojasImpresas} ${
          res.totalHojasImpresas === 1
            ? `hoja ${etiquetaHoja}`
            : `hojas ${etiquetaHoja}`
        }`,
      });
      return true;
    } catch (err) {
      const detalle = err instanceof Error ? err.message : String(err);
      agregarLog('ERROR', 'Fallo al imprimir relación', detalle);
      emitirAlerta({
        id: 'proceso-impresion',
        tipo: 'ERROR',
        titulo: 'Error al imprimir relación',
        descripcion: detalle,
      });
      return false;
    } finally {
      setEstaImprimiendo(false);
    }
  };

  const manejarGuardarPdfRelacion = async (opciones: {
    tipoHoja: TipoHojaImpresion;
    orientacion: OrientacionHojaImpresion;
    limiteHojasPorCopia?: number;
  }): Promise<boolean> => {
    const etiquetaHoja =
      CATALOGO_HOJAS_IMPRESION[opciones.tipoHoja]?.etiqueta || 'Carta';
    setEstaGuardandoPdfRelacion(true);

    try {
      const res = await guardarRelacionComoPdf({
        tipoHoja: opciones.tipoHoja,
        orientacion: opciones.orientacion,
        limiteHojasPorCopia: opciones.limiteHojasPorCopia,
        rutaCarpetaPrincipal: rutaActual,
        rutaDestinoEnviada: ultimaRutaEnviada,
        nit: config.nit,
        items: facturas,
      });

      if (res.cancelado) {
        return false;
      }

      if (!res.exitoso) {
        agregarLog('ERROR', 'Error al guardar relación en PDF', res.mensaje);
        emitirAlerta({
          id: 'proceso-pdf-relacion',
          tipo: 'ERROR',
          titulo: 'No se pudo guardar el PDF de la relación',
          descripcion: res.mensaje || 'Verifique los permisos de la carpeta elegida.',
        });
        return false;
      }

      agregarLog(
        'SUCCESS',
        `Relación guardada en PDF (${res.totalPaginas || 1} pág. ${etiquetaHoja}): ${res.rutaGuardada}`
      );
      emitirAlerta({
        id: 'proceso-pdf-relacion',
        tipo: 'SUCCESS',
        titulo: 'Relación guardada en PDF',
        descripcion: res.rutaGuardada || `Formato ${etiquetaHoja}`,
      });
      return true;
    } catch (err) {
      const detalle = err instanceof Error ? err.message : String(err);
      agregarLog('ERROR', 'Fallo al generar PDF de la relación', detalle);
      emitirAlerta({
        id: 'proceso-pdf-relacion',
        tipo: 'ERROR',
        titulo: 'Error al guardar PDF de la relación',
        descripcion: detalle,
      });
      return false;
    } finally {
      setEstaGuardandoPdfRelacion(false);
    }
  };

  const resumen = useMemo(() => calcularResumenSesion(facturas), [facturas]);
  const resumenAuditoriaActual = useMemo(
    () => resumirAuditoriaLote(facturas),
    [facturas]
  );

  const manejarAbrirAuditoriaManual = async () => {
    if (facturas.length === 0) return;
    const refrescadas = await refrescarArchivosEnCarpetas(facturas);
    const opcionesAudit = {
      nit: config.nit,
      prefijo: prefijoActivo,
      listaNombresPdx: config.listaNombresPdx || [],
      listaNombresPde: config.listaNombresPde || [],
      listaNombresCrc: config.listaNombresCrc || [],
      listaNombresOpf: config.listaNombresOpf || [],
      conservarOriginalesPdx: Boolean(config.conservarOriginalesPdx),
      fomagActivo,
    };
    setFacturas(
      refrescadas.map((f) => ({
        ...f,
        novedadesAuditoria: auditarArchivosCarpetaFactura(f, opcionesAudit),
      }))
    );
    setModalAuditoriaAbierto(true);
  };

  const facturasVisibles = useMemo(() => {
    return facturas.filter((item) => {
      if (filtroTabla === 'PENDIENTES' && item.estado !== 'PENDIENTE') return false;
      if (
        filtroTabla === 'EXITOSAS' &&
        item.estado !== 'EXITOSO' &&
        item.estado !== 'OMITIDO'
      ) {
        return false;
      }
      if (
        filtroTabla === 'OBSERVACIONES' &&
        (item.novedadesAuditoria?.length || 0) === 0
      ) {
        return false;
      }
      if (busquedaFactura.trim()) {
        const q = busquedaFactura.trim().toLowerCase();
        return (
          item.codigoFactura.toLowerCase().includes(q) ||
          item.nuevoNombrePdf.toLowerCase().includes(q) ||
          (item.archivoXmlOriginal || '').toLowerCase().includes(q) ||
          (item.nuevoNombreXml || '').toLowerCase().includes(q) ||
          item.nombrePdxObjetivo.toLowerCase().includes(q) ||
          item.nombrePdeObjetivo.toLowerCase().includes(q) ||
          (item.nombreCrcObjetivo || '').toLowerCase().includes(q) ||
          (item.nombreOpfObjetivo || '').toLowerCase().includes(q) ||
          (item.novedadesAuditoria || []).some((n) =>
            n.archivo.toLowerCase().includes(q)
          )
        );
      }
      return true;
    });
  }, [facturas, filtroTabla, busquedaFactura]);

  return (
    <div className="min-h-screen lg:h-screen w-full lg:overflow-hidden bg-alabaster dark:bg-carbon-950 text-ink dark:text-[#F2F0EA] flex flex-col transition-colors duration-300">
      <Navbar
        config={config}
        versionActual={versionApp}
        hayActualizacion={Boolean(infoActualizacion?.updateAvailable)}
        verificandoActualizacion={verificandoUpdate}
        onVerificarActualizacion={manejarVerificarActualizacionManual}
        tema={tema}
        onAlternarTema={cambiarTema}
        onAbrirEnvio={() => setModalEnvioAbierto(true)}
        tieneCarpetaCargada={Boolean(rutaActual.trim())}
        estaEnviando={estaEnviando}
        onAbrirParametrizacion={() => abrirParametrizacion('PDX')}
        estaProcesando={estaProcesando}
        logs={logs}
        onLimpiarLogs={() => setLogs([])}
      />

      <main className="flex-1 min-h-0 w-full max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 py-2.5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 lg:h-full min-h-0">
          {/* Columna de controles ergonómica: cabe íntegra sin scroll en escritorio */}
          <aside className="lg:col-span-4 xl:col-span-4 min-h-0 flex flex-col gap-3.5">
            <FolderSelector
              rutaActual={rutaActual}
              prefijoActivo={prefijoActivo}
              onCambiarRuta={setRutaActual}
              onEscanear={manejarEscanear}
              onLimpiar={manejarLimpiar}
              rutasRecientes={config.rutasRecientes}
              estaEscaneando={estaEscaneando}
              estaProcesando={estaProcesando}
            />

            <QuickControls
              config={config}
              prefijoSeleccionado={prefijoActivo}
              onCambiarPrefijo={manejarCambiarPrefijo}
              xmlActivo={xmlActivo}
              onToggleXml={manejarToggleXml}
              modoXml={modoXml}
              onCambiarModoXml={manejarCambiarModoXml}
              pdxActivo={pdxActivo}
              onTogglePdx={manejarTogglePdx}
              pdeActivo={pdeActivo}
              onTogglePde={manejarTogglePde}
              crcActivo={crcActivo}
              onToggleCrc={manejarToggleCrc}
              opfActivo={opfActivo}
              onToggleOpf={manejarToggleOpf}
              fomagActivo={fomagActivo}
              onToggleFomag={manejarToggleFomag}
              onAbrirParametrizacion={abrirParametrizacion}
              totalPendientes={resumen.pendientes}
              progresoPorcentaje={progresoPorcentaje}
              onEjecutar={manejarEjecutarRenombramiento}
              estaProcesando={estaProcesando}
            />
          </aside>

          <section className="lg:col-span-8 xl:col-span-8 min-w-0 min-h-0 flex flex-col gap-3.5">
            <SummaryCards resumen={resumen} />

            <PreviewTable
              items={facturasVisibles}
              resumen={resumen}
              xmlActivo={xmlActivo}
              fomagActivo={fomagActivo}
              pdxActivo={pdxActivo}
              pdeActivo={pdeActivo}
              crcActivo={crcActivo}
              opfActivo={opfActivo}
              unirConExistente={Boolean(config.unirConExistentePdx)}
              prefijoActivo={prefijoActivo}
              estaProcesando={estaProcesando}
              onToggleRenombrarFactura={manejarToggleRenombrarFactura}
              onToggleTodasFacturas={manejarToggleTodasFacturas}
              filtroActivo={filtroTabla}
              onCambiarFiltro={setFiltroTabla}
              busqueda={busquedaFactura}
              onCambiarBusqueda={setBusquedaFactura}
              totalConObservaciones={resumenAuditoriaActual.carpetasConNovedades.length}
              onAbrirAuditoria={() => void manejarAbrirAuditoriaManual()}
            />
          </section>
        </div>
      </main>

      <footer className="w-full border-t border-stonehair/75 dark:border-carbon-800/90 bg-porcelain/80 dark:bg-carbon-900/80 backdrop-blur-sm shrink-0">
        <div className="max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 h-7 flex items-center justify-between gap-3 text-[11px] text-graphite dark:text-stone-400">
          <div className="flex items-center gap-2 min-w-0 truncate">
            <span className="w-1.5 h-1.5 rounded-full bg-forest-500 shrink-0" />
            <span className="truncate">
              Estudio de Renombramiento Clínico CEC · v{versionApp}
            </span>
          </div>
          <p className="font-medium text-ink/85 dark:text-[#F2F0EA]/85 tracking-tight shrink-0">
            © {new Date().getFullYear()} Copyright{' '}
            <span className="font-semibold text-ink dark:text-[#F2F0EA]">
              Carlos Eduardo Correa Baloco
            </span>
          </p>
        </div>
      </footer>

      <SettingsModal
        abierto={modalSettingsAbierto}
        tabConsolidadoInicial={tabConsolidadoSettings}
        onCerrar={() => setModalSettingsAbierto(false)}
        configActual={config}
        onGuardarConfig={manejarGuardarParametros}
      />

      <SendFolderModal
        abierto={modalEnvioAbierto}
        onCerrar={() => setModalEnvioAbierto(false)}
        rutaOrigen={rutaActual}
        rutaDestinoGuardada={config.rutaDestinoEnvio || ''}
        rutasDestinoRecientes={config.rutasDestinoRecientes || []}
        totalFacturas={resumen.totalDetectadas}
        totalPendientes={resumen.pendientes}
        estaEnviando={estaEnviando}
        estaProcesando={estaProcesando}
        estaImprimiendo={estaImprimiendo}
        onCambiarRutaDestino={manejarCambiarRutaDestino}
        onEnviarCopia={manejarEnviarCarpeta}
        onProcesarYEnviar={manejarProcesarYEnviar}
        onAbrirImpresion={manejarAbrirReimpresionDirecta}
      />

      <PrintRelationModal
        abierto={modalImprimirAbierto}
        modoDirecto={impresionModoDirecto}
        onCerrar={() => setModalImprimirAbierto(false)}
        rutaCarpetaPrincipal={rutaActual}
        rutaDestinoEnviada={ultimaRutaEnviada}
        nit={config.nit}
        items={facturas}
        impresoraPreferida={config.impresoraPreferida || ''}
        tipoHojaPreferida={config.tipoHojaPreferida || 'CARTA'}
        orientacionPreferida={config.orientacionPreferida || 'AUTO'}
        dobleCaraPreferida={Boolean(config.dobleCaraPreferida)}
        estaImprimiendo={estaImprimiendo}
        estaGuardandoPdf={estaGuardandoPdfRelacion}
        onCambiarPreferenciasImpresion={manejarCambiarPreferenciasImpresion}
        onConfirmarImpresion={manejarConfirmarImpresionRelacion}
        onGuardarPdf={manejarGuardarPdfRelacion}
      />

      <UpdateModal
        abierto={modalUpdateAbierto}
        info={infoActualizacion}
        estaActualizando={instalandoUpdate}
        errorActualizacion={errorUpdate}
        onCerrar={() => setModalUpdateAbierto(false)}
        onConfirmarActualizar={manejarConfirmarActualizacion}
      />

      <FolderAuditModal
        abierto={modalAuditoriaAbierto}
        totalRevisadas={resumenAuditoriaActual.totalCarpetasRevisadas}
        carpetasConNovedades={resumenAuditoriaActual.carpetasConNovedades}
        nitActual={config.nit}
        onCerrar={() => setModalAuditoriaAbierto(false)}
        onFiltrarObservaciones={() => setFiltroTabla('OBSERVACIONES')}
      />

      {mostrarPromptConfigOllama && (
        <div className="fixed bottom-5 right-5 z-50 w-[340px] max-w-[calc(100vw-2rem)] rounded-2xl bg-porcelain dark:bg-carbon-900 border border-forest-600/35 shadow-2xl p-4 space-y-2.5 text-xs">
          <div className="space-y-1">
            <p className="font-semibold text-ink dark:text-[#F2F0EA]">
              Ollama instalado · ¿Deseas configurar la IA?
            </p>
            <p className="text-[11px] text-graphite dark:text-stone-400 leading-relaxed">
              Se descargará el modelo local gratuito{' '}
              <span className="font-mono font-semibold">
                {config.iaOllamaModelo || 'qwen2.5:3b'}
              </span>{' '}
              una sola vez para apoyar el ordenamiento del PDE (100% privado en tu PC).
            </p>
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setMostrarPromptConfigOllama(false)}
              className="px-3 py-1.5 rounded-xl bg-alabaster dark:bg-carbon-950 hover:bg-stone-200/70 dark:hover:bg-carbon-800 border border-stonehair dark:border-carbon-800 text-[11px] font-medium text-graphite dark:text-stone-300"
            >
              Ahora no
            </button>
            <button
              type="button"
              onClick={() => void manejarConfirmarConfigOllama()}
              className="px-3.5 py-1.5 rounded-xl bg-forest-600 hover:bg-forest-700 text-white text-[11px] font-semibold shadow-sm"
            >
              Configurar IA
            </button>
          </div>
        </div>
      )}

      {visorRipsOcultoAbierto && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-ink/40 dark:bg-black/70 backdrop-blur-[2px]"
          onClick={() => setVisorRipsOcultoAbierto(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[78vh] rounded-2xl bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 shadow-2xl overflow-hidden flex flex-col text-xs"
          >
            <div className="px-5 py-3.5 border-b border-stonehair dark:border-carbon-800 flex items-center justify-between gap-2 shrink-0">
              <div>
                <h3 className="text-sm font-semibold text-ink dark:text-[#F2F0EA]">
                  Registro privado · Correcciones codServicio (RIPS)
                </h3>
                <p className="text-[11px] text-graphite dark:text-stone-400">
                  {historialRipsOculto.length}{' '}
                  {historialRipsOculto.length === 1
                    ? 'factura corregida'
                    : 'facturas corregidas'}{' '}
                  en esta sesión ·{' '}
                  {historialRipsOculto.reduce((acc, r) => acc + r.cambios.length, 0)}{' '}
                  ajustes totales
                </p>
              </div>
              <div className="flex items-center gap-2">
                {historialRipsOculto.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHistorialRipsOculto([])}
                    className="px-2.5 py-1 rounded-lg bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 text-[11px] text-graphite dark:text-stone-300 hover:text-ink"
                  >
                    Limpiar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setVisorRipsOcultoAbierto(false)}
                  className="px-3 py-1 rounded-lg bg-ink dark:bg-[#F2F0EA] text-porcelain dark:text-carbon-950 text-[11px] font-semibold"
                >
                  Cerrar (Esc)
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {historialRipsOculto.length === 0 ? (
                <div className="rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 p-4 text-center text-graphite dark:text-stone-400">
                  Aún no se han aplicado correcciones de <span className="font-mono">codServicio</span> en esta sesión.
                </div>
              ) : (
                historialRipsOculto.map((reg) => (
                  <div
                    key={reg.id}
                    className="rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 overflow-hidden"
                  >
                    <div className="px-3.5 py-2 border-b border-stonehair/70 dark:border-carbon-800 flex items-center justify-between gap-2 bg-porcelain/70 dark:bg-carbon-900/70">
                      <span className="font-mono font-semibold text-ink dark:text-[#F2F0EA]">
                        {reg.codigoFactura} · {reg.archivoRips}
                      </span>
                      <span className="font-mono text-[10px] text-graphite dark:text-stone-400">
                        {reg.timestamp} · {reg.cambios.length}{' '}
                        {reg.cambios.length === 1 ? 'cambio' : 'cambios'}
                      </span>
                    </div>
                    <div className="divide-y divide-stonehair/50 dark:divide-carbon-800/60">
                      {reg.cambios.map((c, idx) => (
                        <div
                          key={`${reg.id}-${idx}`}
                          className="px-3.5 py-1.5 flex items-center justify-between gap-3 font-mono text-[11px]"
                        >
                          <span className="text-ink dark:text-stone-200">
                            CUPS <span className="font-semibold">{c.cups}</span>
                          </span>
                          <span className="text-graphite dark:text-stone-400">
                            codServicio:{' '}
                            <span className="text-amber-700 dark:text-amber-400 line-through">
                              {c.anterior}
                            </span>{' '}
                            →{' '}
                            <span className="text-forest-700 dark:text-forest-400 font-semibold">
                              {c.nuevo}
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <ProcessAlerts alertas={alertas} onCerrar={cerrarAlerta} />
    </div>
  );
};
