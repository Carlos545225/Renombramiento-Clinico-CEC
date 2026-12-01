/**
 * ============================================================================
 * CONTRATOS Y TIPOS DE DATOS: MÓDULO CLÍNICO DE RENOMBRAMIENTO CEC
 * ============================================================================
 * Define las estructuras para la parametrización persistente, facturas FCXXXXXX,
 * consolidación ordenada y comprimida para PDX y PDE, e inserción LDP.
 */

export type PrefijoFactura = 'FVS' | 'FEV' | 'FEV_FC' | string;

export type EstadoProcesamiento =
  | 'PENDIENTE'
  | 'PROCESANDO'
  | 'EXITOSO'
  | 'OMITIDO'
  | 'ERROR';

export type NivelCompresionPdx = 'equilibrada' | 'alta' | 'maxima';

export type TamanoHojaUnificacionPdf = 'CARTA' | 'OFICIO' | 'A4';

export type TipoConsolidadoClinico = 'PDX' | 'PDE' | 'CRC' | 'OPF';

export type ModoRenombradoXml = 'FC' | 'XML_NIT_FC';

export type TipoHojaImpresion =
  | 'CARTA'
  | 'OFICIO'
  | 'A4'
  | 'MEDIA_CARTA'
  | 'LEGAL'
  | 'TABLOIDE';

export type OrientacionHojaImpresion = 'AUTO' | 'VERTICAL' | 'HORIZONTAL';

export interface ParametrosConfiguracion {
  nit: string;
  prefijoPorDefecto: PrefijoFactura;
  prefijosDisponibles: string[];
  formatoMascara: string;

  /** Estado guardado del renombrador de .xml (activo por defecto) */
  xmlActivo: boolean;
  /** Opción de formato para .xml: 'FC' (FCXXXXXX.xml) o 'XML_NIT_FC' (XML_NIT_FCXXXXXX.xml) */
  modoXml: ModoRenombradoXml;

  /** Estado guardado del check Anexo LDP (inactivo al instalar por primera vez) */
  fomagActivo: boolean;
  archivoFomagRuta: string;
  archivoFomagNombre: string;
  archivoFomagBase64?: string;

  /** Estado guardado del check Unión PDX (inactivo al instalar por primera vez) */
  pdxActivo: boolean;
  /** Lista ordenada de nombres PDF para unir en PDX_NIT_FCXXXXXX.pdf */
  listaNombresPdx: string[];

  /** Estado guardado del check Unión PDE (inactivo al instalar por primera vez) */
  pdeActivo: boolean;
  /** Lista ordenada de nombres PDF para unir en PDE_NIT_FCXXXXXX.pdf */
  listaNombresPde: string[];

  /** Estado guardado del check Unión CRC (inactivo al instalar por primera vez) */
  crcActivo: boolean;
  /** Lista ordenada de nombres PDF para unir en CRC_NIT_FCXXXXXX.pdf */
  listaNombresCrc: string[];

  /** Estado guardado del check Unión OPF (inactivo al instalar por primera vez) */
  opfActivo: boolean;
  /** Lista ordenada de nombres PDF para unir en OPF_NIT_FCXXXXXX.pdf */
  listaNombresOpf: string[];

  /** Nivel de compresión optimizada para lectura humana y motores OCR */
  nivelCompresionPdx: NivelCompresionPdx;

  /** Tamaño único de hoja al que se ajustan todas las páginas al unir PDFs (Carta por defecto) */
  tamanoHojaPdx?: TamanoHojaUnificacionPdf;

  /** Si es false (por defecto), retira los PDFs sueltos tras consolidar PDX/PDE */
  conservarOriginalesPdx: boolean;

  /**
   * Si es true, cuando ya exista un consolidado previo (PDX/PDE/CRC/OPF) en la carpeta,
   * une los PDFs nuevos agregándolos de último al final del PDF existente.
   * Si es false (por defecto), no une ni modifica el PDF consolidado existente.
   */
  unirConExistentePdx?: boolean;

  /**
   * Si es true, al unir PDFs convierte vectores e imágenes a escala de grises
   * preservando intactas las capas de texto vectorial, nitidez y lectura OCR.
   */
  escalaGrisesPdx?: boolean;

  /**
   * IA local gratuita (Ollama en 127.0.0.1:11434) para apoyar la clasificación
   * de soportes difíciles en PDE (Autorización primero; ADRES, Cédula y Registro Civil de último).
   * 100% local sin enviar datos clínicos a internet.
   */
  iaLocalActiva?: boolean;
  iaOllamaUrl?: string;
  iaOllamaModelo?: string;

  ultimaRutaExplorada: string;
  rutasRecientes: string[];
  /** Última ruta destino donde se enviaron copias de carpetas de facturas */
  rutaDestinoEnvio?: string;
  /** Historial reciente de rutas destino de envío */
  rutasDestinoRecientes?: string[];
  /** Impresora preferida seleccionada en este equipo para imprimir la relación */
  impresoraPreferida?: string;
  /** Tipo de papel preferido para imprimir la relación (Carta por defecto) */
  tipoHojaPreferida?: TipoHojaImpresion;
  /** Orientación preferida al imprimir (AUTO por defecto) */
  orientacionPreferida?: OrientacionHojaImpresion;
  /** Si es true imprime a doble cara; por defecto false (1 sola cara) */
  dobleCaraPreferida?: boolean;
  tema?: 'dark' | 'light';
  /** Marca de tiempo (ms) de la última modificación guardada por el usuario */
  actualizadoEn?: number;
}

export interface NovedadArchivoCarpeta {
  archivo: string;
  tipo:
    | 'SUELTO_ESTRUCTURA'
    | 'PENDIENTE_PARAMETRIZACION'
    | 'FACTURA_SIN_RENOMBRAR'
    | 'FALTA_LDP'
    | 'VALIDACION_PDE_RIPS';
  detalle: string;
}

export type CategoriaSoportePde =
  | 'AUTORIZACION_RIPS'
  | 'AUTORIZACION'
  | 'OTRO'
  | 'ADRES'
  | 'CEDULA';

export interface ValidacionPdeRips {
  ejecutada: boolean;
  archivoRips?: string;
  numAutorizacionesRips: string[];
  encontradaEnFactura: boolean;
  archivosAutorizacion: string[];
  archivosSoporteFinal: string[];
  clasificacionPorArchivo: Record<string, CategoriaSoportePde>;
  novedades: NovedadArchivoCarpeta[];
}

export interface ItemFactura {
  id: string;
  codigoFactura: string;
  nombreCarpeta: string;
  rutaCarpeta: string;
  /** Lista real de archivos presentes en la carpeta en disco (para auditoría de sueltos y estructura) */
  archivosEnCarpeta?: string[];
  /** Novedades detectadas: archivos sueltos, pendientes por parametrización o sin estructura SIGLA_[NIT_]FACTURA */
  novedadesAuditoria?: NovedadArchivoCarpeta[];

  archivoPdfOriginal: string;
  rutaPdfOriginal: string;
  nuevoNombrePdf: string;
  rutaPdfNuevo: string;
  /** Si es true (por defecto), renombra el PDF de la factura (FCXXXXXX.pdf); si es false, lo conserva igual */
  renombrarPdf?: boolean;
  /** Indica si el PDF de la factura fue renombrado durante la sesión */
  pdfRenombrado?: boolean;

  /** Archivos .xml detectados en la carpeta para renombrado masivo */
  archivosXmlEnCarpeta?: string[];
  archivoXmlOriginal?: string;
  rutaXmlOriginal?: string;
  nuevoNombreXml?: string;
  rutaXmlNuevo?: string;
  xmlRenombrado?: boolean;

  tieneFomag: boolean;
  fomagCopiado: boolean;
  /** Nombre destino reglamentario para el anexo LDP: LDP_NIT_FCXXXXXX.pdf */
  nombreLdpObjetivo?: string;

  /** Secuencia ordenada para PDX_NIT_FCXXXXXX.pdf */
  archivosPdxOrdenados: string[];
  nombrePdxObjetivo: string;
  tienePdxGenerado: boolean;
  archivoPdxExistente?: string;
  pdxUnido: boolean;
  tamanoPdxResultante?: string;

  /** Secuencia ordenada para PDE_NIT_FCXXXXXX.pdf */
  archivosPdeOrdenados: string[];
  nombrePdeObjetivo: string;
  tienePdeGenerado: boolean;
  archivoPdeExistente?: string;
  pdeUnido: boolean;
  tamanoPdeResultante?: string;
  /** Resultado de validación RIPS (numAutorizacion) contra factura y soportes ADC para PDE */
  validacionPdeRips?: ValidacionPdeRips;

  /** Secuencia ordenada para CRC_NIT_FCXXXXXX.pdf */
  archivosCrcOrdenados: string[];
  nombreCrcObjetivo: string;
  tieneCrcGenerado: boolean;
  archivoCrcExistente?: string;
  crcUnido: boolean;
  tamanoCrcResultante?: string;

  /** Secuencia ordenada para OPF_NIT_FCXXXXXX.pdf */
  archivosOpfOrdenados: string[];
  nombreOpfObjetivo: string;
  tieneOpfGenerado: boolean;
  archivoOpfExistente?: string;
  opfUnido: boolean;
  tamanoOpfResultante?: string;

  estado: EstadoProcesamiento;
  mensajeError?: string;
  tamanoLegible?: string;
}

export interface RegistroLog {
  id: string;
  timestamp: string;
  tipo: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  mensaje: string;
  detalle?: string;
}

export type FiltroEstadoTabla = 'TODAS' | 'PENDIENTES' | 'EXITOSAS' | 'OBSERVACIONES';

export type TipoAlertaProceso = 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO' | 'LOADING';

export interface AlertaProceso {
  id: string;
  tipo: TipoAlertaProceso;
  titulo: string;
  descripcion?: string;
  duracionMs?: number;
}

export interface ResumenSesion {
  totalDetectadas: number;
  pendientes: number;
  exitosas: number;
  omitidas: number;
  errores: number;
  fomagInsertados: number;
  xmlRenombrados?: number;
  pdxGenerados: number;
  pdeGenerados: number;
  crcGenerados: number;
  opfGenerados: number;
}
