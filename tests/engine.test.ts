import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extraerCodigoFactura,
  construirNuevoNombreFactura,
  planificarRenombradoXmlEnCarpeta,
} from '../src/services/renameEngine';
import {
  esConsolidadoPdxPrevio,
  obtenerOrdenSufijoPdx,
  resolverGruposConsolidadosEnOrden,
} from '../src/services/pdxEngine';
import { auditarArchivosCarpetaFactura } from '../src/services/auditService';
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
