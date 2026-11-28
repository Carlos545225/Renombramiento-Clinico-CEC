/**
 * ============================================================================
 * GENERADOR DE REPORTE EXCEL (.XLSX) EJECUTIVO DE FACTURAS POR CARPETA
 * ============================================================================
 * Construye un libro nativo OpenXML (.xlsx) compatible con Microsoft Excel,
 * LibreOffice y Google Sheets sin dependencias externas pesadas:
 * - Hoja 1 ("Facturas por Carpeta"): Cada columna tiene como encabezado el
 *   nombre de la carpeta de donde se tomaron las facturas, y debajo en orden
 *   ascendente los números de factura (FCXXXXXX), con fila de totales al pie.
 * - Hoja 2 ("Detalle de Análisis"): Relación consolidada de auditoría con
 *   carpeta origen, factura, PDF, XML y anexos detectados.
 */

import type { ItemFactura } from '../types/clinical';
import { esCarpetaFactura } from './renameEngine';

export interface ColumnaCarpetaFacturas {
  nombreCarpeta: string;
  facturas: string[];
}

export interface DatosReporteAnalisis {
  rutaCarpetaPrincipal: string;
  nombreCarpetaPrincipal: string;
  nit: string;
  items: ItemFactura[];
}

/**
 * Convierte un índice base 0 (0 -> A, 25 -> Z, 26 -> AA) a letra de columna Excel
 */
function indiceAColumnaExcel(idx: number): string {
  let n = idx + 1;
  let col = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

/**
 * Escapa caracteres especiales para XML válido según ECMA-376
 */
function escaparXml(valor: string): string {
  return (valor || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Obtiene el nombre limpio de la carpeta principal analizada
 */
export function obtenerNombreCarpetaRaiz(rutaRaiz: string): string {
  const limpia = (rutaRaiz || '').trim().replace(/[\\/]+$/, '');
  if (!limpia) return 'Carpeta_Principal';
  const partes = limpia.split(/[\\/]/).filter(Boolean);
  return partes[partes.length - 1] || 'Carpeta_Principal';
}

/**
 * Genera un nombre de archivo seguro para Windows para el reporte Excel
 */
export function construirNombreArchivoReporteExcel(rutaRaiz: string): string {
  const base = obtenerNombreCarpetaRaiz(rutaRaiz)
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
    .trim();
  return `Reporte_Facturas_${base || 'CEC'}.xlsx`;
}

/**
 * Determina el nombre de la carpeta contenedora ("de donde las tomó") para cada factura.
 * - Si está en <Principal>\<SubcarpetaGrupo>\FC729401 -> "SubcarpetaGrupo"
 * - Si está directamente en <Principal>\FC729401     -> "<Principal>"
 * - Si son PDFs sueltos en <Principal>\<Grupo>\FC729401.pdf -> "Grupo"
 */
export function resolverCarpetaContenedoraFactura(
  item: ItemFactura,
  rutaRaiz: string
): string {
  const nombreRaiz = obtenerNombreCarpetaRaiz(rutaRaiz);
  const raizNorm = (rutaRaiz || '').trim().replace(/\//g, '\\').replace(/\\+$/, '');
  const itemNorm = (item.rutaCarpeta || '').trim().replace(/\//g, '\\').replace(/\\+$/, '');

  if (!itemNorm) return nombreRaiz;

  const segmentosItem = itemNorm.split('\\').filter(Boolean);
  const ultimoSegmento = segmentosItem[segmentosItem.length - 1] || '';

  // Si la carpeta actual del ítem es la propia carpeta FCXXXXXX, subir a la carpeta que la contiene
  const rutaContenedora =
    esCarpetaFactura(ultimoSegmento) && segmentosItem.length > 1
      ? segmentosItem.slice(0, -1).join('\\')
      : itemNorm;

  if (raizNorm) {
    const raizLower = raizNorm.toLowerCase();
    const contLower = rutaContenedora.toLowerCase();

    if (contLower === raizLower) {
      return nombreRaiz;
    }

    if (contLower.startsWith(`${raizLower}\\`)) {
      const relativa = rutaContenedora.slice(raizNorm.length + 1).trim();
      if (!relativa) return nombreRaiz;
      return relativa.replace(/\\/g, ' / ');
    }
  }

  const partesCont = rutaContenedora.split('\\').filter(Boolean);
  const candidato = partesCont[partesCont.length - 1] || nombreRaiz;
  return esCarpetaFactura(candidato) ? nombreRaiz : candidato;
}

/**
 * Agrupa las facturas analizadas en columnas por carpeta de origen
 */
export function agruparFacturasPorCarpeta(
  items: ItemFactura[],
  rutaRaiz: string
): ColumnaCarpetaFacturas[] {
  const mapa = new Map<string, Set<string>>();

  for (const item of items) {
    const codigo = (item.codigoFactura || '').trim().toUpperCase();
    if (!codigo) continue;
    const carpetaGrupo = resolverCarpetaContenedoraFactura(item, rutaRaiz);
    let conjunto = mapa.get(carpetaGrupo);
    if (!conjunto) {
      conjunto = new Set<string>();
      mapa.set(carpetaGrupo, conjunto);
    }
    conjunto.add(codigo);
  }

  const columnas: ColumnaCarpetaFacturas[] = [];
  for (const [nombreCarpeta, conjuntoFacturas] of mapa.entries()) {
    const facturasOrdenadas = Array.from(conjuntoFacturas).sort((a, b) =>
      a.localeCompare(b, 'es', { numeric: true })
    );
    columnas.push({
      nombreCarpeta,
      facturas: facturasOrdenadas,
    });
  }

  return columnas;
}

/**
 * Construye la hoja de estilos corporativos OpenXML (xl/styles.xml)
 * Paleta ejecutiva CEC: Verde Bosque Clínico (#163A2C / #1F513D), Alabastro (#F3F7F5) y Pizarra.
 */
function construirStylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="7">
    <font><sz val="10"/><color rgb="FF1E293B"/><name val="Segoe UI"/></font>
    <font><b/><sz val="13"/><color rgb="FFFFFFFF"/><name val="Segoe UI"/></font>
    <font><sz val="9.5"/><color rgb="FF334155"/><name val="Segoe UI"/></font>
    <font><b/><sz val="10.5"/><color rgb="FFFFFFFF"/><name val="Segoe UI"/></font>
    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Consolas"/></font>
    <font><b/><sz val="10"/><color rgb="FF163A2C"/><name val="Segoe UI"/></font>
    <font><b/><sz val="9.5"/><color rgb="FF1F513D"/><name val="Segoe UI"/></font>
  </fonts>
  <fills count="8">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF163A2C"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEBF3EF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1F513D"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF6FAF8"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDCECE4"/></patternFill></fill>
  </fills>
  <borders count="4">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD5E2DC"/></left>
      <right style="thin"><color rgb="FFD5E2DC"/></right>
      <top style="thin"><color rgb="FFD5E2DC"/></top>
      <bottom style="thin"><color rgb="FFD5E2DC"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FF2D6A4F"/></left>
      <right style="thin"><color rgb="FF2D6A4F"/></right>
      <top style="medium"><color rgb="FF163A2C"/></top>
      <bottom style="medium"><color rgb="FF163A2C"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFB7D1C4"/></left>
      <right style="thin"><color rgb="FFB7D1C4"/></right>
      <top style="medium"><color rgb="FF1F513D"/></top>
      <bottom style="double"><color rgb="FF163A2C"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="9">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" indent="1"/>
    </xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center" indent="1"/>
    </xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="4" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="5" fillId="7" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="6" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
</styleSheet>`;
}

function celdaTexto(ref: string, estilo: number, texto: string): string {
  return `<c r="${ref}" s="${estilo}" t="inlineStr"><is><t>${escaparXml(texto)}</t></is></c>`;
}

function celdaVaciaEstilizada(ref: string, estilo: number): string {
  return `<c r="${ref}" s="${estilo}"/>`;
}

function celdaNumero(ref: string, estilo: number, valor: number): string {
  return `<c r="${ref}" s="${estilo}"><v>${valor}</v></c>`;
}

/**
 * Construye Hoja 1: Columnas con el nombre de cada carpeta y debajo los números de factura
 */
function construirHojaColumnasPorCarpeta(
  columnas: ColumnaCarpetaFacturas[],
  nombreCarpetaPrincipal: string,
  nit: string,
  fechaTexto: string
): string {
  const colsEfectivas: ColumnaCarpetaFacturas[] =
    columnas.length > 0
      ? columnas
      : [{ nombreCarpeta: nombreCarpetaPrincipal, facturas: [] }];

  const numColsTabla = colsEfectivas.length;
  // Para que el encabezado superior siempre luzca amplio incluso si solo hay 1 o 2 carpetas
  const spanBanner = Math.max(numColsTabla, 3);
  const ultimaLetraBanner = indiceAColumnaExcel(spanBanner - 1);
  const ultimaLetraTabla = indiceAColumnaExcel(numColsTabla - 1);

  const totalFacturas = colsEfectivas.reduce((acc, c) => acc + c.facturas.length, 0);
  const maxFilasFacturas = Math.max(
    1,
    ...colsEfectivas.map((c) => c.facturas.length)
  );

  // Anchos dinámicos por columna basados en el nombre de la carpeta
  const defsCols: string[] = [];
  for (let c = 0; c < spanBanner; c++) {
    const colInfo = colsEfectivas[c];
    const largoTitulo = colInfo ? colInfo.nombreCarpeta.length : 18;
    const ancho = colInfo
      ? Math.min(44, Math.max(24, largoTitulo + 8))
      : 20;
    defsCols.push(
      `<col min="${c + 1}" max="${c + 1}" width="${ancho}" customWidth="1"/>`
    );
  }

  const filasXml: string[] = [];

  // Fila 1: Banner principal ejecutivo
  const celdasFila1: string[] = [];
  for (let c = 0; c < spanBanner; c++) {
    const ref = `${indiceAColumnaExcel(c)}1`;
    if (c === 0) {
      celdasFila1.push(
        celdaTexto(
          ref,
          1,
          `REPORTE DE FACTURAS ANALIZADAS — ${nombreCarpetaPrincipal.toUpperCase()}`
        )
      );
    } else {
      celdasFila1.push(celdaVaciaEstilizada(ref, 1));
    }
  }
  filasXml.push(`<row r="1" ht="32" customHeight="1">${celdasFila1.join('')}</row>`);

  // Fila 2: Barra de metadatos clínicos
  const resumenMeta = `NIT: ${nit || 'N/A'}   ·   Carpetas: ${colsEfectivas.length}   ·   Total facturas: ${totalFacturas}   ·   Generado: ${fechaTexto}`;
  const celdasFila2: string[] = [];
  for (let c = 0; c < spanBanner; c++) {
    const ref = `${indiceAColumnaExcel(c)}2`;
    celdasFila2.push(c === 0 ? celdaTexto(ref, 2, resumenMeta) : celdaVaciaEstilizada(ref, 2));
  }
  filasXml.push(`<row r="2" ht="21" customHeight="1">${celdasFila2.join('')}</row>`);

  // Fila 3: Separador limpio
  filasXml.push(`<row r="3" ht="8" customHeight="1"/>`);

  // Fila 4: Encabezados con el nombre exacto de cada carpeta de donde se tomaron las facturas
  const celdasEncabezado: string[] = [];
  for (let c = 0; c < numColsTabla; c++) {
    const ref = `${indiceAColumnaExcel(c)}4`;
    celdasEncabezado.push(celdaTexto(ref, 3, colsEfectivas[c].nombreCarpeta));
  }
  filasXml.push(`<row r="4" ht="28" customHeight="1">${celdasEncabezado.join('')}</row>`);

  // Filas 5..(4 + maxFilasFacturas): Números de factura debajo de su respectiva carpeta
  for (let f = 0; f < maxFilasFacturas; f++) {
    const numFilaExcel = 5 + f;
    const estiloCebra = f % 2 === 0 ? 4 : 5;
    const celdasFila: string[] = [];

    for (let c = 0; c < numColsTabla; c++) {
      const ref = `${indiceAColumnaExcel(c)}${numFilaExcel}`;
      const codigoFactura = colsEfectivas[c].facturas[f];
      if (codigoFactura) {
        celdasFila.push(celdaTexto(ref, estiloCebra, codigoFactura));
      } else {
        celdasFila.push(celdaVaciaEstilizada(ref, estiloCebra));
      }
    }
    filasXml.push(
      `<row r="${numFilaExcel}" ht="20" customHeight="1">${celdasFila.join('')}</row>`
    );
  }

  // Fila final: Totales por cada carpeta
  const filaTotalesNum = 5 + maxFilasFacturas;
  const celdasTotales: string[] = [];
  for (let c = 0; c < numColsTabla; c++) {
    const ref = `${indiceAColumnaExcel(c)}${filaTotalesNum}`;
    const cant = colsEfectivas[c].facturas.length;
    celdasTotales.push(
      celdaTexto(ref, 6, `Total: ${cant} ${cant === 1 ? 'factura' : 'facturas'}`)
    );
  }
  filasXml.push(
    `<row r="${filaTotalesNum}" ht="25" customHeight="1">${celdasTotales.join('')}</row>`
  );

  const orientacionHoja1 = numColsTabla > 4 ? 'landscape' : 'portrait';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr>
    <pageSetUpPr fitToPage="1"/>
  </sheetPr>
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0" showGridLines="1">
      <pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/>
      <selection pane="bottomLeft" activeCell="A5" sqref="A5"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20" defaultColWidth="24"/>
  <cols>${defsCols.join('')}</cols>
  <sheetData>${filasXml.join('')}</sheetData>
  <autoFilter ref="A4:${ultimaLetraTabla}${4 + maxFilasFacturas}"/>
  <mergeCells count="2">
    <mergeCell ref="A1:${ultimaLetraBanner}1"/>
    <mergeCell ref="A2:${ultimaLetraBanner}2"/>
  </mergeCells>
  <printOptions horizontalCentered="1"/>
  <pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.25" footer="0.25"/>
  <pageSetup paperSize="1" orientation="${orientacionHoja1}" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
}

/**
 * Construye Hoja 2: Relación detallada de auditoría de todas las facturas detectadas
 */
function construirHojaDetalleAuditoria(
  items: ItemFactura[],
  rutaRaiz: string,
  nombreCarpetaPrincipal: string,
  nit: string,
  fechaTexto: string
): string {
  const encabezados = [
    'N°',
    'Carpeta de Origen',
    'N° Factura',
    'PDF Factura',
    'Archivo XML',
    'Soportes (PDX / PDE / CRC / OPF)',
    'LDP',
  ];
  const anchos = [8, 28, 18, 32, 30, 28, 28];
  const ultimaCol = indiceAColumnaExcel(encabezados.length - 1);

  const defsCols = anchos
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const filasXml: string[] = [];

  // Banner
  const c1: string[] = [];
  const c2: string[] = [];
  for (let c = 0; c < encabezados.length; c++) {
    const letra = indiceAColumnaExcel(c);
    c1.push(
      c === 0
        ? celdaTexto(
            `${letra}1`,
            1,
            `DETALLE DE AUDITORÍA CLÍNICA — ${nombreCarpetaPrincipal.toUpperCase()}`
          )
        : celdaVaciaEstilizada(`${letra}1`, 1)
    );
    c2.push(
      c === 0
        ? celdaTexto(
            `${letra}2`,
            2,
            `NIT: ${nit || 'N/A'}   ·   Registros analizados: ${items.length}   ·   Fecha: ${fechaTexto}`
          )
        : celdaVaciaEstilizada(`${letra}2`, 2)
    );
  }
  filasXml.push(`<row r="1" ht="30" customHeight="1">${c1.join('')}</row>`);
  filasXml.push(`<row r="2" ht="20" customHeight="1">${c2.join('')}</row>`);
  filasXml.push(`<row r="3" ht="8" customHeight="1"/>`);

  // Cabecera
  const cab = encabezados.map((h, c) =>
    celdaTexto(`${indiceAColumnaExcel(c)}4`, 3, h)
  );
  filasXml.push(`<row r="4" ht="26" customHeight="1">${cab.join('')}</row>`);

  const ordenados = [...items].sort((a, b) => {
    const ca = resolverCarpetaContenedoraFactura(a, rutaRaiz);
    const cb = resolverCarpetaContenedoraFactura(b, rutaRaiz);
    if (ca !== cb) return ca.localeCompare(cb, 'es', { numeric: true });
    return a.codigoFactura.localeCompare(b.codigoFactura, 'es', { numeric: true });
  });

  ordenados.forEach((item, idx) => {
    const r = 5 + idx;
    const estCentro = idx % 2 === 0 ? 4 : 5;
    const carpeta = resolverCarpetaContenedoraFactura(item, rutaRaiz);
    const soportes = [
      item.tienePdxGenerado || item.archivosPdxOrdenados?.length
        ? `PDX(${item.archivosPdxOrdenados?.length || 'OK'})`
        : '',
      item.tienePdeGenerado || item.archivosPdeOrdenados?.length
        ? `PDE(${item.archivosPdeOrdenados?.length || 'OK'})`
        : '',
      item.tieneCrcGenerado || item.archivosCrcOrdenados?.length
        ? `CRC(${item.archivosCrcOrdenados?.length || 'OK'})`
        : '',
      item.tieneOpfGenerado || item.archivosOpfOrdenados?.length
        ? `OPF(${item.archivosOpfOrdenados?.length || 'OK'})`
        : '',
    ]
      .filter(Boolean)
      .join(' · ');

    const nombreLdp =
      item.nombreLdpObjetivo || `LDP_${(nit || '').trim()}_${item.codigoFactura}.pdf`;
    const celdas = [
      celdaNumero(`A${r}`, estCentro, idx + 1),
      celdaTexto(`B${r}`, 7, carpeta),
      celdaTexto(`C${r}`, estCentro, item.codigoFactura),
      celdaTexto(`D${r}`, 7, item.archivoPdfOriginal || '—'),
      celdaTexto(`E${r}`, 7, item.archivoXmlOriginal || '—'),
      celdaTexto(`F${r}`, estCentro, soportes || '—'),
      celdaTexto(`G${r}`, item.tieneFomag ? 7 : 8, item.tieneFomag ? nombreLdp : 'No'),
    ];
    filasXml.push(`<row r="${r}" ht="20" customHeight="1">${celdas.join('')}</row>`);
  });

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr>
    <pageSetUpPr fitToPage="1"/>
  </sheetPr>
  <sheetViews>
    <sheetView workbookViewId="0" showGridLines="1">
      <pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20" defaultColWidth="20"/>
  <cols>${defsCols}</cols>
  <sheetData>${filasXml.join('')}</sheetData>
  <autoFilter ref="A4:${ultimaCol}${Math.max(4, 4 + ordenados.length)}"/>
  <mergeCells count="2">
    <mergeCell ref="A1:${ultimaCol}1"/>
    <mergeCell ref="A2:${ultimaCol}2"/>
  </mergeCells>
  <printOptions horizontalCentered="1"/>
  <pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.25" footer="0.25"/>
  <pageSetup paperSize="1" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
}

/**
 * Empaquetador PKZIP ligero en memoria (CRC-32 IEEE 802.3) para generar el contenedor .xlsx
 */
const TABLA_CRC32 = (() => {
  const tabla = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tabla[i] = c >>> 0;
  }
  return tabla;
})();

function calcularCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = TABLA_CRC32[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function empaquetarZipXlsx(archivos: { ruta: string; contenido: string }[]): Uint8Array {
  const encoder = new TextEncoder();
  const entradas = archivos.map((a) => {
    const nombreBytes = encoder.encode(a.ruta);
    const datosBytes = encoder.encode(a.contenido);
    const crc = calcularCrc32(datosBytes);
    return { nombreBytes, datosBytes, crc };
  });

  let tamanoLocales = 0;
  let tamanoCentral = 0;
  for (const e of entradas) {
    tamanoLocales += 30 + e.nombreBytes.length + e.datosBytes.length;
    tamanoCentral += 46 + e.nombreBytes.length;
  }

  const totalBytes = tamanoLocales + tamanoCentral + 22;
  const salida = new Uint8Array(totalBytes);
  const view = new DataView(salida.buffer);

  let offsetLocal = 0;
  const offsetsCabeceras: number[] = [];

  for (const e of entradas) {
    offsetsCabeceras.push(offsetLocal);
    view.setUint32(offsetLocal, 0x04034b50, true); // Local file header signature
    view.setUint16(offsetLocal + 4, 20, true); // Version needed (2.0)
    view.setUint16(offsetLocal + 6, 0x0800, true); // UTF-8 flag
    view.setUint16(offsetLocal + 8, 0, true); // Compression method: 0 (Stored)
    view.setUint16(offsetLocal + 10, 0, true); // Mod time
    view.setUint16(offsetLocal + 12, 0x597a, true); // Mod date
    view.setUint32(offsetLocal + 14, e.crc, true); // CRC-32
    view.setUint32(offsetLocal + 18, e.datosBytes.length, true); // Compressed size
    view.setUint32(offsetLocal + 22, e.datosBytes.length, true); // Uncompressed size
    view.setUint16(offsetLocal + 26, e.nombreBytes.length, true); // File name length
    view.setUint16(offsetLocal + 28, 0, true); // Extra field length
    salida.set(e.nombreBytes, offsetLocal + 30);
    salida.set(e.datosBytes, offsetLocal + 30 + e.nombreBytes.length);
    offsetLocal += 30 + e.nombreBytes.length + e.datosBytes.length;
  }

  const inicioCentral = offsetLocal;
  let cursorCentral = inicioCentral;

  entradas.forEach((e, idx) => {
    view.setUint32(cursorCentral, 0x02014b50, true); // Central directory signature
    view.setUint16(cursorCentral + 4, 20, true); // Version made by
    view.setUint16(cursorCentral + 6, 20, true); // Version needed
    view.setUint16(cursorCentral + 8, 0x0800, true); // UTF-8 flag
    view.setUint16(cursorCentral + 10, 0, true); // Stored
    view.setUint16(cursorCentral + 12, 0, true);
    view.setUint16(cursorCentral + 14, 0x597a, true);
    view.setUint32(cursorCentral + 16, e.crc, true);
    view.setUint32(cursorCentral + 20, e.datosBytes.length, true);
    view.setUint32(cursorCentral + 24, e.datosBytes.length, true);
    view.setUint16(cursorCentral + 28, e.nombreBytes.length, true);
    view.setUint16(cursorCentral + 30, 0, true);
    view.setUint16(cursorCentral + 32, 0, true);
    view.setUint16(cursorCentral + 34, 0, true);
    view.setUint16(cursorCentral + 36, 0, true);
    view.setUint32(cursorCentral + 38, 0, true);
    view.setUint32(cursorCentral + 42, offsetsCabeceras[idx], true);
    salida.set(e.nombreBytes, cursorCentral + 46);
    cursorCentral += 46 + e.nombreBytes.length;
  });

  // End of Central Directory Record (EOCD)
  view.setUint32(cursorCentral, 0x06054b50, true);
  view.setUint16(cursorCentral + 4, 0, true);
  view.setUint16(cursorCentral + 6, 0, true);
  view.setUint16(cursorCentral + 8, entradas.length, true);
  view.setUint16(cursorCentral + 10, entradas.length, true);
  view.setUint32(cursorCentral + 12, tamanoCentral, true);
  view.setUint32(cursorCentral + 16, inicioCentral, true);
  view.setUint16(cursorCentral + 20, 0, true);

  return salida;
}

/**
 * Genera los bytes completos del archivo .xlsx estilizado listo para escribir en la carpeta principal
 */
export function generarBytesReporteExcel(datos: DatosReporteAnalisis): Uint8Array {
  const ahora = new Date();
  const fechaTexto = `${ahora.toLocaleDateString('es-CO')} ${ahora
    .toTimeString()
    .slice(0, 5)}`;

  const columnas = agruparFacturasPorCarpeta(datos.items, datos.rutaCarpetaPrincipal);
  const sheet1Xml = construirHojaColumnasPorCarpeta(
    columnas,
    datos.nombreCarpetaPrincipal,
    datos.nit,
    fechaTexto
  );
  const sheet2Xml = construirHojaDetalleAuditoria(
    datos.items,
    datos.rutaCarpetaPrincipal,
    datos.nombreCarpetaPrincipal,
    datos.nit,
    fechaTexto
  );

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Facturas por Carpeta" sheetId="1" r:id="rId1"/>
    <sheet name="Detalle de Analisis" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return empaquetarZipXlsx([
    { ruta: '[Content_Types].xml', contenido: contentTypesXml },
    { ruta: '_rels/.rels', contenido: rootRelsXml },
    { ruta: 'xl/workbook.xml', contenido: workbookXml },
    { ruta: 'xl/_rels/workbook.xml.rels', contenido: workbookRelsXml },
    { ruta: 'xl/styles.xml', contenido: construirStylesXml() },
    { ruta: 'xl/worksheets/sheet1.xml', contenido: sheet1Xml },
    { ruta: 'xl/worksheets/sheet2.xml', contenido: sheet2Xml },
  ]);
}
