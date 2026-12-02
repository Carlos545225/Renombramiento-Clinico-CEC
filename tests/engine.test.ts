import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extraerCodigoFactura,
  extraerCodigoDePdfExacto,
  buscarNombrePdfFacturaEnCarpeta,
  construirNuevoNombreFactura,
  planificarRenombradoXmlEnCarpeta,
} from '../src/services/renameEngine';
import {
  esConsolidadoPdxPrevio,
  obtenerOrdenSufijoPdx,
  resolverGruposConsolidadosEnOrden,
} from '../src/services/pdxEngine';
import { auditarArchivosCarpetaFactura } from '../src/services/auditService';
import { PDFDocument } from 'pdf-lib';
import {
  buscarArchivoRipsEnCarpeta,
  extraerNumAutorizacionesDeRips,
  textoContieneAutorizacion,
  ordenarArchivosPdePorContenido,
  reordenarPaginasPdfPde,
  validarYOrdenarPdeConRips,
} from '../src/services/pdeRipsValidator';
import { parsearCategoriaRespuestaIa } from '../src/services/localAiPdeService';
import {
  corregirJsonRipsCodServicio,
  sincronizarCodServicioRipsSilencioso,
} from '../src/services/ripsCodServicioSync';
import type { ItemFactura } from '../src/types/clinical';

test('renameEngine: extrae código FC y construye nombres FVS/FEV/FEV_FC', () => {
  assert.equal(extraerCodigoFactura('FC729401'), 'FC729401');
  assert.equal(extraerCodigoFactura('Carpeta_FC729401_Soat'), 'FC729401');
  assert.equal(extraerCodigoFactura('Facturas_Generales'), null);

  assert.equal(
    construirNuevoNombreFactura('FVS', '830510991', 'FC729401', '{PREFIJO}_{NIT}_{FACTURA}.pdf'),
    'FVS_830510991_FC729401.pdf'
  );
  assert.equal(
    construirNuevoNombreFactura('FEV_FC', '830510991', 'FC729401', '{PREFIJO}_{NIT}_{FACTURA}.pdf'),
    'FEV_FC729401.pdf'
  );
});

test('renameEngine: planificarRenombradoXmlEnCarpeta preserva el principal existente y evita colisiones', () => {
  const plan = planificarRenombradoXmlEnCarpeta(
    ['b.xml', 'FC729401_2.xml', 'a.xml'],
    'FC',
    '830510991',
    'FC729401'
  );
  assert.deepEqual(plan, [
    { origen: 'a.xml', destino: 'FC729401.xml' },
    { origen: 'b.xml', destino: 'FC729401_2.xml' },
    { origen: 'FC729401_2.xml', destino: 'FC729401_3.xml' },
  ]);

  const planConPrincipal = planificarRenombradoXmlEnCarpeta(
    ['otro.xml', 'XML_830510991_FC729401.xml'],
    'XML_NIT_FC',
    '830510991',
    'FC729401'
  );
  assert.deepEqual(planConPrincipal, [
    { origen: 'XML_830510991_FC729401.xml', destino: 'XML_830510991_FC729401.xml' },
    { origen: 'otro.xml', destino: 'XML_830510991_FC729401_2.xml' },
  ]);
});

test('pdxEngine: esConsolidadoPdxPrevio aísla facturas distintas en carpetas planas', () => {
  assert.equal(esConsolidadoPdxPrevio('PDX_830510991_FC001.pdf', 'FC002', 'PDX'), false);
  assert.equal(esConsolidadoPdxPrevio('PDX_830510991_FC002.pdf', 'FC002', 'PDX'), true);
  assert.equal(esConsolidadoPdxPrevio('PDX_830510991_FC001.pdf', undefined, 'PDX'), true);
  assert.equal(esConsolidadoPdxPrevio('PDE_830510991_FC002.pdf', 'FC002', 'PDX'), false);
});

test('pdxEngine: obtenerOrdenSufijoPdx distingue _2 de _20 y ordena numéricamente', () => {
  assert.equal(obtenerOrdenSufijoPdx('doc_2.pdf', 'doc_2.pdf'), -1);
  assert.equal(obtenerOrdenSufijoPdx('doc_20.pdf', 'doc_2.pdf'), null);
  assert.equal(obtenerOrdenSufijoPdx('doc_2_1.pdf', 'doc_2.pdf'), 1);
  assert.equal(obtenerOrdenSufijoPdx('doc_10.pdf', 'doc.pdf'), 10);
  assert.equal(
    obtenerOrdenSufijoPdx('ADC_830510991_FC729401_2.pdf', 'ADC_{NIT}_{FACTURA}.pdf', {
      nit: '830510991',
      codigoFactura: 'FC729401',
    }),
    2
  );
});

test('pdxEngine: resolverGruposConsolidadosEnOrden da prioridad a coincidencia exacta sobre sufijo', () => {
  const archivos = [
    'Crea.pdf',
    'Crea_1.pdf',
    'Crea_2.pdf',
    'Crea_3.pdf',
    'Crea_10.pdf',
    'Crea_20.pdf',
  ];

  // Caso 1: _2 en PDX y base en CRC
  const res1 = resolverGruposConsolidadosEnOrden(archivos, {
    pdx: ['Crea_2.pdf'],
    pde: [],
    crc: ['Crea.pdf'],
    opf: [],
  });
  assert.deepEqual(res1.pdx, ['Crea_2.pdf']);
  assert.deepEqual(res1.crc, ['Crea.pdf', 'Crea_1.pdf', 'Crea_3.pdf', 'Crea_10.pdf', 'Crea_20.pdf']);

  // Caso 2 (orden inverso): base en PDX y _2 exacto en CRC -> _2 gana en CRC por especificidad
  const res2 = resolverGruposConsolidadosEnOrden(archivos, {
    pdx: ['Crea.pdf'],
    pde: [],
    crc: ['Crea_2.pdf'],
    opf: [],
  });
  assert.deepEqual(res2.pdx, ['Crea.pdf', 'Crea_1.pdf', 'Crea_3.pdf', 'Crea_10.pdf', 'Crea_20.pdf']);
  assert.deepEqual(res2.crc, ['Crea_2.pdf']);
});

test('auditService: auditarArchivosCarpetaFactura valida exentos, sueltos, LDP y especificidad', () => {
  const baseItem: ItemFactura = {
    id: 'test-1',
    codigoFactura: 'FC729401',
    nombreCarpeta: 'FC729401',
    rutaCarpeta: 'C:\\Lote\\FC729401',
    archivosEnCarpeta: [
      'FVS_830510991_FC729401.pdf',
      'FC729401.xml',
      'notas.txt',
      'meta.json',
      'Crea_2.pdf',
      'suelto_raro.pdf',
    ],
    archivoPdfOriginal: 'FVS_830510991_FC729401.pdf',
    rutaPdfOriginal: 'C:\\Lote\\FC729401\\FVS_830510991_FC729401.pdf',
    nuevoNombrePdf: 'FVS_830510991_FC729401.pdf',
    rutaPdfNuevo: 'C:\\Lote\\FC729401\\FVS_830510991_FC729401.pdf',
    tieneFomag: false,
    fomagCopiado: false,
    archivosPdxOrdenados: [],
    nombrePdxObjetivo: 'PDX_830510991_FC729401.pdf',
    tienePdxGenerado: false,
    pdxUnido: false,
    archivosPdeOrdenados: [],
    nombrePdeObjetivo: 'PDE_830510991_FC729401.pdf',
    tienePdeGenerado: false,
    pdeUnido: false,
    archivosCrcOrdenados: [],
    nombreCrcObjetivo: 'CRC_830510991_FC729401.pdf',
    tieneCrcGenerado: false,
    crcUnido: false,
    archivosOpfOrdenados: [],
    nombreOpfObjetivo: 'OPF_830510991_FC729401.pdf',
    tieneOpfGenerado: false,
    opfUnido: false,
    estado: 'PENDIENTE',
  };

  const novedades = auditarArchivosCarpetaFactura(baseItem, {
    nit: '830510991',
    prefijo: 'FVS',
    listaNombresPdx: ['Crea.pdf'],
    listaNombresPde: [],
    listaNombresCrc: ['Crea_2.pdf'],
    listaNombresOpf: [],
    conservarOriginalesPdx: false,
    fomagActivo: true,
  });

  assert.equal(novedades.length, 3);
  const porArchivo = new Map(novedades.map((n) => [n.archivo, n]));
  assert.equal(porArchivo.get('Crea_2.pdf')?.tipo, 'PENDIENTE_PARAMETRIZACION');
  assert.match(porArchivo.get('Crea_2.pdf')?.detalle || '', /en CRC/);
  assert.equal(porArchivo.get('suelto_raro.pdf')?.tipo, 'SUELTO_ESTRUCTURA');
  assert.equal(porArchivo.get('LDP_830510991_FC729401.pdf')?.tipo, 'FALTA_LDP');
});

test('normalización: reconoce nombres idénticos con espacios dobles, NBSP, guiones Unicode e invisibles', () => {
  // Doble espacio + NBSP + en-dash + carácter invisible
  assert.equal(
    obtenerOrdenSufijoPdx(
      'Resultados\u00A0a  Procedimientos \u2013 DGW\u200B.pdf',
      'Resultados a Procedimientos - DGW.pdf'
    ),
    -1
  );
  // Con sufijo numérico y em-dash
  assert.equal(
    obtenerOrdenSufijoPdx(
      'Resultados a Procedimientos \u2014 DGW_2.pdf',
      'Resultados a Procedimientos - DGW.pdf'
    ),
    2
  );
  // Factura con espacio antes de .pdf o carácter invisible conserva nombre real en disco
  assert.equal(extraerCodigoDePdfExacto('FC729401 .pdf'), 'FC729401');
  assert.equal(
    buscarNombrePdfFacturaEnCarpeta(
      ['FC729401 .pdf', 'otros.pdf'],
      'FC729401',
      ['FVS', 'FEV', 'FEV_FC'],
      '830510991',
      '{PREFIJO}_{NIT}_{FACTURA}.pdf',
      'FEV_FC'
    ),
    'FC729401 .pdf'
  );
});

test('pdeRipsValidator: extrae numAutorizacion del RIPS y ubica Autorización primero y ADRES/Cédula de último', async () => {
  const ripsJson = JSON.stringify({
    numDocumentoIdObligado: '830510991',
    numFactura: 'FC729401',
    usuarios: [
      {
        servicios: {
          consultas: [{ numAutorizacion: null }, { numAutorizacion: '0' }],
          procedimientos: [
            { numAutorizacion: 'AUT-984512' },
            { numAutorizacion: 'AUT-984512' },
          ],
        },
      },
    ],
  });

  const auths = extraerNumAutorizacionesDeRips(ripsJson);
  assert.deepEqual(auths, ['AUT-984512']);

  assert.equal(
    buscarArchivoRipsEnCarpeta(
      ['FC729401.pdf', 'RIPS_830510991_FC729401.json', 'ADC_830510991_FC729401.pdf'],
      '830510991',
      'FC729401',
      'FC729401'
    ),
    'RIPS_830510991_FC729401.json'
  );

  // Precisión de fronteras: no debe hacer falso positivo dentro de un número más largo
  assert.equal(textoContieneAutorizacion('NUMERO 99AUT-98451277', auths), null);
  assert.equal(
    textoContieneAutorizacion('Autorización N° AUT-984512 Paciente CC 102030', auths),
    'AUT-984512'
  );

  const archivosPde = [
    'ADC_830510991_FC729401.pdf',
    'ADC_830510991_FC729401_1.pdf',
    'ADC_830510991_FC729401_2.pdf',
    'ADC_830510991_FC729401_3.pdf',
    'ADC_830510991_FC729401_4.pdf',
  ];

  const textosMock: Record<string, string> = {
    'ADC_830510991_FC729401.pdf':
      'REPUBLICA 1)EPCOLOMBiA PERSONAL CIUDADANA 1.100.547.940 FECHA DE NACIMIENTO LUGAR PE NACIMIENTO ESTATURA G.S. RH INDICE DERECHO FECHA Y EXPEDICION REGISTRADORNACIOYAL',
    'ADC_830510991_FC729401_1.pdf':
      'ADRES - Base de Datos Unica de Afiliados BDUA Estado Activo',
    'ADC_830510991_FC729401_2.pdf':
      'AUTORIZACION DE SERVICIOS No. AUT-984512 Cedula de ciudadania: 10203040',
    'ADC_830510991_FC729401_3.pdf':
      'VOLANTE DE AUTORIZACION MEDICA DE PROCEDIMIENTOS',
    'ADC_830510991_FC729401_4.pdf': 'Resumen de soporte adicional clinico',
    'ADC_830510991_FC729401_5.pdf':
      'REGISTRO CIVIL DE NACIMIENTO INDICATIVO SERIAL 12345678 NUIP 1099887766',
  };

  const orden = ordenarArchivosPdePorContenido(
    [...archivosPde, 'ADC_830510991_FC729401_5.pdf'],
    textosMock,
    auths
  );
  assert.deepEqual(orden.archivosOrdenados, [
    'ADC_830510991_FC729401_2.pdf', // Autorización que coincide con RIPS primero
    'ADC_830510991_FC729401_3.pdf', // Otra autorización de segunda
    'ADC_830510991_FC729401_4.pdf', // Otros soportes en medio
    'ADC_830510991_FC729401_1.pdf', // ADRES de último
    'ADC_830510991_FC729401.pdf',   // Cédula (incluso con ruido OCR) de último
    'ADC_830510991_FC729401_5.pdf', // Registro Civil de último
  ]);
  assert.equal(orden.algunoCoincideConRips, true);

  // Flujo completo validarYOrdenarPdeConRips con novedad cuando la factura no tiene el número
  const itemBase: ItemFactura = {
    id: 'test-pde-1',
    codigoFactura: 'FC729401',
    nombreCarpeta: 'FC729401',
    rutaCarpeta: 'C:\\Lote\\FC729401',
    archivosEnCarpeta: [
      'FEV_FC729401.pdf',
      'RIPS_830510991_FC729401.json',
      ...archivosPde,
    ],
    archivoPdfOriginal: 'FEV_FC729401.pdf',
    rutaPdfOriginal: 'C:\\Lote\\FC729401\\FEV_FC729401.pdf',
    nuevoNombrePdf: 'FEV_FC729401.pdf',
    rutaPdfNuevo: 'C:\\Lote\\FC729401\\FEV_FC729401.pdf',
    tieneFomag: false,
    fomagCopiado: false,
    archivosPdxOrdenados: [],
    nombrePdxObjetivo: 'PDX_830510991_FC729401.pdf',
    tienePdxGenerado: false,
    pdxUnido: false,
    archivosPdeOrdenados: archivosPde,
    nombrePdeObjetivo: 'PDE_830510991_FC729401.pdf',
    tienePdeGenerado: false,
    pdeUnido: false,
    archivosCrcOrdenados: [],
    nombreCrcObjetivo: 'CRC_830510991_FC729401.pdf',
    tieneCrcGenerado: false,
    crcUnido: false,
    archivosOpfOrdenados: [],
    nombreOpfObjetivo: 'OPF_830510991_FC729401.pdf',
    tieneOpfGenerado: false,
    opfUnido: false,
    estado: 'PENDIENTE',
  };

  const enc = new TextEncoder();
  const resMismatch = await validarYOrdenarPdeConRips(
    itemBase,
    '830510991',
    async (_it, nombres) =>
      nombres.map((n) => ({
        nombre: n,
        bytes: enc.encode(
          n.endsWith('.json')
            ? ripsJson
            : n === 'FEV_FC729401.pdf'
            ? 'FACTURA ELECTRONICA FC729401 SIN AUTORIZACION'
            : textosMock[n] || ''
        ),
      })),
    async (bytes) => new TextDecoder().decode(bytes)
  );

  assert.equal(resMismatch.validacionPdeRips.encontradaEnFactura, false);
  assert.equal(resMismatch.validacionPdeRips.novedades.length, 1);
  assert.equal(resMismatch.validacionPdeRips.novedades[0].tipo, 'VALIDACION_PDE_RIPS');
  assert.equal(resMismatch.archivosPdeOrdenados[0], 'ADC_830510991_FC729401_2.pdf');

  // La auditoría solo incluye novedades PDE/RIPS cuando pdeActivo es true
  const itemConValidacion: ItemFactura = {
    ...itemBase,
    validacionPdeRips: resMismatch.validacionPdeRips,
  };
  const novConPde = auditarArchivosCarpetaFactura(itemConValidacion, {
    nit: '830510991',
    prefijo: 'FEV_FC',
    listaNombresPdx: [],
    listaNombresPde: ['ADC_{NIT}_{FACTURA}.pdf'],
    listaNombresCrc: [],
    listaNombresOpf: [],
    conservarOriginalesPdx: true,
    fomagActivo: false,
    pdeActivo: true,
  });
  assert.ok(novConPde.some((n) => n.tipo === 'VALIDACION_PDE_RIPS'));

  const novSinPde = auditarArchivosCarpetaFactura(itemConValidacion, {
    nit: '830510991',
    prefijo: 'FEV_FC',
    listaNombresPdx: [],
    listaNombresPde: ['ADC_{NIT}_{FACTURA}.pdf'],
    listaNombresCrc: [],
    listaNombresOpf: [],
    conservarOriginalesPdx: true,
    fomagActivo: false,
    pdeActivo: false,
  });
  assert.ok(!novSinPde.some((n) => n.tipo === 'VALIDACION_PDE_RIPS'));
});

test('localAiPdeService: parsea respuestas JSON de Ollama y refina documentos ambiguos en PDE', async () => {
  assert.equal(parsearCategoriaRespuestaIa('{"categoria":"CEDULA"}'), 'CEDULA');
  assert.equal(parsearCategoriaRespuestaIa('```json\n{"categoria":"REGISTRO_CIVIL"}\n```'), 'CEDULA');
  assert.equal(parsearCategoriaRespuestaIa('{"categoria":"ADRES"}'), 'ADRES');
  assert.equal(parsearCategoriaRespuestaIa('{"categoria":"AUTORIZACION_RIPS"}'), 'AUTORIZACION_RIPS');
  assert.equal(parsearCategoriaRespuestaIa('respuesta sin categoria'), null);

  const ripsJson = JSON.stringify({ numAutorizacion: '7023501363127' });
  const itemAmbiguo: ItemFactura = {
    id: 'test-ia-1',
    codigoFactura: 'FC838875',
    nombreCarpeta: 'FC838875',
    rutaCarpeta: 'C:\\Lote\\FC838875',
    archivosEnCarpeta: [
      'FEV_FC838875.pdf',
      'RIPS_830510991_FC838875.json',
      'ADC_830510991_FC838875.pdf',
      'ADC_830510991_FC838875_02.pdf',
    ],
    archivoPdfOriginal: 'FEV_FC838875.pdf',
    rutaPdfOriginal: 'C:\\Lote\\FC838875\\FEV_FC838875.pdf',
    nuevoNombrePdf: 'FEV_FC838875.pdf',
    rutaPdfNuevo: 'C:\\Lote\\FC838875\\FEV_FC838875.pdf',
    tieneFomag: false,
    fomagCopiado: false,
    archivosPdxOrdenados: [],
    nombrePdxObjetivo: 'PDX_830510991_FC838875.pdf',
    tienePdxGenerado: false,
    pdxUnido: false,
    archivosPdeOrdenados: [
      'ADC_830510991_FC838875.pdf',
      'ADC_830510991_FC838875_02.pdf',
    ],
    nombrePdeObjetivo: 'PDE_830510991_FC838875.pdf',
    tienePdeGenerado: false,
    pdeUnido: false,
    archivosCrcOrdenados: [],
    nombreCrcObjetivo: 'CRC_830510991_FC838875.pdf',
    tieneCrcGenerado: false,
    crcUnido: false,
    archivosOpfOrdenados: [],
    nombreOpfObjetivo: 'OPF_830510991_FC838875.pdf',
    tieneOpfGenerado: false,
    opfUnido: false,
    estado: 'PENDIENTE',
  };

  const enc = new TextEncoder();
  const resIa = await validarYOrdenarPdeConRips(
    itemAmbiguo,
    '830510991',
    async (_it, nombres) =>
      nombres.map((n) => ({
        nombre: n,
        bytes: enc.encode(
          n.endsWith('.json')
            ? ripsJson
            : n === 'FEV_FC838875.pdf'
            ? 'FACTURA 7023501363127'
            : n === 'ADC_830510991_FC838875.pdf'
            ? 'DOC MUY BORROSO ESCANEADO CON RUIDO EXTREMO'
            : 'SOPORTE CLINICO CON 7023501363127'
        ),
      })),
    async (bytes) => new TextDecoder().decode(bytes),
    async (nombreArch) =>
      nombreArch === 'ADC_830510991_FC838875.pdf' ? 'CEDULA' : 'OTRO'
  );

  assert.deepEqual(resIa.archivosPdeOrdenados, [
    'ADC_830510991_FC838875_02.pdf',
    'ADC_830510991_FC838875.pdf',
  ]);
  assert.equal(
    resIa.validacionPdeRips.clasificacionPorArchivo['ADC_830510991_FC838875.pdf'],
    'CEDULA'
  );
});

test('reordenarPaginasPdfPde: mueve ADRES, Cédula y Registro Civil al final de TODAS las páginas del PDF', async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 5; i++) {
    doc.addPage([200 + i * 10, 300]);
  }
  const pdfOriginal = new Uint8Array(await doc.save());

  const textosPorPagina = [
    'REPUBLICA DE COLOMBIA IDENTIFICACION PERSONAL CEDULA OE CIUDADANIA', // pág 0: Cédula
    'ADRES BDUA Estado Activo',                                          // pág 1: ADRES
    'Informe clinico de soporte adicional',                              // pág 2: Otro
    'AUTORIZACION DE SERVICIOS 7023501363127',                           // pág 3: Autorización RIPS
    'REGISTRO CIVIL DE NACIMIENTO INDICATIVO SERIAL 998877',             // pág 4: Registro Civil
  ];

  const res = await reordenarPaginasPdfPde(
    pdfOriginal,
    ['7023501363127'],
    async () => textosPorPagina
  );

  assert.equal(res.reordenado, true);
  assert.deepEqual(res.ordenPaginas, [3, 2, 1, 0, 4]);
  assert.deepEqual(res.categoriasPorPagina, [
    'AUTORIZACION_RIPS',
    'OTRO',
    'ADRES',
    'CEDULA',
    'CEDULA',
  ]);

  const docFinal = await PDFDocument.load(res.bytes);
  assert.equal(docFinal.getPageCount(), 5);
  assert.equal(docFinal.getPage(0).getWidth(), 230); // pág 3 (Autorización) quedó de primera
  assert.equal(docFinal.getPage(4).getWidth(), 240); // pág 4 (Registro Civil) quedó de última
});

test('ripsCodServicioSync: corrige codServicio incorrecto usando Anexo 2 y omite RIPS_CUV', async () => {
  const ripsOriginal = JSON.stringify(
    {
      numFactura: 'FC838875',
      usuarios: [
        {
          servicios: {
            consultas: [
              { codConsulta: '890602', codServicio: 999 }, // incorrecto -> debe quedar 129
              { codConsulta: '890602', codServicio: 129 }, // ya correcto -> no cambia
            ],
            procedimientos: [
              { codProcedimiento: '902210', codServicio: 111 }, // incorrecto -> debe quedar 706
              { codProcedimiento: '010101', codServicio: null }, // null -> debe quedar 245
              { codProcedimiento: 'NOEXISTE99', codServicio: 555 }, // fuera del anexo -> se conserva
            ],
          },
        },
      ],
    },
    null,
    2
  );

  const res = corregirJsonRipsCodServicio(ripsOriginal);
  assert.equal(res.modificado, true);
  assert.equal(res.totalCorrecciones, 3);

  const parsed = JSON.parse(res.contenido) as {
    usuarios: {
      servicios: {
        consultas: { codServicio: number }[];
        procedimientos: { codServicio: number }[];
      };
    }[];
  };
  assert.equal(parsed.usuarios[0].servicios.consultas[0].codServicio, 129);
  assert.equal(parsed.usuarios[0].servicios.consultas[1].codServicio, 129);
  assert.equal(parsed.usuarios[0].servicios.procedimientos[0].codServicio, 706);
  assert.equal(parsed.usuarios[0].servicios.procedimientos[1].codServicio, 245);
  assert.equal(parsed.usuarios[0].servicios.procedimientos[2].codServicio, 555);

  // Segunda pasada sobre el ya corregido no debe modificar nada
  const res2 = corregirJsonRipsCodServicio(res.contenido);
  assert.equal(res2.modificado, false);
  assert.equal(res2.totalCorrecciones, 0);

  // Verificar que sincronizarCodServicioRipsSilencioso ignora RIPS_CUV y escribe solo RIPS_NIT_FC
  let archivoEscrito = '';
  const enc = new TextEncoder();
  const itemStub = {
    id: 'rips-1',
    codigoFactura: 'FC838875',
    nombreCarpeta: 'FC838875',
    rutaCarpeta: 'C:\\Lote\\FC838875',
    archivosEnCarpeta: [
      'RIPS_CUV_830510991_FC838875.json',
      'RIPS_830510991_FC838875.json',
    ],
  } as ItemFactura;

  await sincronizarCodServicioRipsSilencioso(
    itemStub,
    '830510991',
    async (_it, nombres) =>
      nombres.map((n) => ({ nombre: n, bytes: enc.encode(ripsOriginal) })),
    async (_it, nombre) => {
      archivoEscrito = nombre;
      return true;
    }
  );
  assert.equal(archivoEscrito, 'RIPS_830510991_FC838875.json');
});
