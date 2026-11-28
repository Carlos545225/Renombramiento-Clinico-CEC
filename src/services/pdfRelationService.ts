/**
 * ============================================================================
 * GENERADOR DE REPORTE PDF VECTORIAL DE LA RELACIÓN DE FACTURAS
 * ============================================================================
 * Construye un documento PDF vectorial nítido (idéntico al formato impreso)
 * adaptable a Carta, Oficio, A4, Media Carta, Legal y Tabloide, incluyendo
 * encabezados por carpeta, totales y líneas de Firma del Radicador y Empaquetador.
 */

import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import type {
  ItemFactura,
  OrientacionHojaImpresion,
  TipoHojaImpresion,
} from '../types/clinical';
import {
  agruparFacturasPorCarpeta,
  obtenerNombreCarpetaRaiz,
} from './excelReportService';

export interface OpcionesGeneracionPdfRelacion {
  tipoHoja: TipoHojaImpresion;
  orientacion?: OrientacionHojaImpresion;
  limiteHojas?: number;
  rutaCarpetaPrincipal: string;
  rutaDestinoEnviada?: string;
  nit: string;
  items: ItemFactura[];
}

interface GeometriaHojaRelacion {
  etiqueta: string;
  ancho100: number;
  alto100: number;
  filasVertical: number;
  filasHorizontal: number;
  maxColsVertical: number;
  maxColsHorizontal: number;
  margen100: number;
  escala: number;
}

const GEOMETRIA_PAPEL: Record<TipoHojaImpresion, GeometriaHojaRelacion> = {
  CARTA: {
    etiqueta: 'Carta',
    ancho100: 850,
    alto100: 1100,
    filasVertical: 38,
    filasHorizontal: 26,
    maxColsVertical: 4,
    maxColsHorizontal: 8,
    margen100: 36,
    escala: 1.0,
  },
  OFICIO: {
    etiqueta: 'Oficio',
    ancho100: 850,
    alto100: 1300,
    filasVertical: 48,
    filasHorizontal: 26,
    maxColsVertical: 4,
    maxColsHorizontal: 8,
    margen100: 36,
    escala: 1.0,
  },
  LEGAL: {
    etiqueta: 'Legal',
    ancho100: 850,
    alto100: 1400,
    filasVertical: 52,
    filasHorizontal: 26,
    maxColsVertical: 4,
    maxColsHorizontal: 8,
    margen100: 36,
    escala: 1.0,
  },
  A4: {
    etiqueta: 'A4',
    ancho100: 827,
    alto100: 1169,
    filasVertical: 41,
    filasHorizontal: 25,
    maxColsVertical: 4,
    maxColsHorizontal: 8,
    margen100: 35,
    escala: 0.98,
  },
  MEDIA_CARTA: {
    etiqueta: 'Media Carta',
    ancho100: 550,
    alto100: 850,
    filasVertical: 25,
    filasHorizontal: 16,
    maxColsVertical: 3,
    maxColsHorizontal: 5,
    margen100: 26,
    escala: 0.84,
  },
  TABLOIDE: {
    etiqueta: 'Tabloide',
    ancho100: 1100,
    alto100: 1700,
    filasVertical: 66,
    filasHorizontal: 38,
    maxColsVertical: 6,
    maxColsHorizontal: 11,
    margen100: 40,
    escala: 1.08,
  },
};

function limpiarTextoWinAnsi(texto: string): string {
  return (texto || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

function truncarTextoAlAncho(
  texto: string,
  fuente: { widthOfTextAtSize: (t: string, s: number) => number },
  tamanoFuente: number,
  anchoMaxPt: number
): string {
  const limpio = limpiarTextoWinAnsi(texto);
  if (!limpio || anchoMaxPt <= 4) return '';
  if (fuente.widthOfTextAtSize(limpio, tamanoFuente) <= anchoMaxPt) {
    return limpio;
  }
  const sufijo = '...';
  let izq = 0;
  let der = limpio.length;
  let mejor = '';
  while (izq <= der) {
    const mid = Math.floor((izq + der) / 2);
    const cand = `${limpio.slice(0, mid)}${sufijo}`;
    if (fuente.widthOfTextAtSize(cand, tamanoFuente) <= anchoMaxPt) {
      mejor = cand;
      izq = mid + 1;
    } else {
      der = mid - 1;
    }
  }
  return mejor;
}

export function construirNombreArchivoPdfRelacion(rutaRaiz: string): string {
  const base = obtenerNombreCarpetaRaiz(rutaRaiz)
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
    .trim();
  return `Relacion_Facturas_${base || 'CEC'}.pdf`;
}

export async function generarBytesPdfRelacion(
  opciones: OpcionesGeneracionPdfRelacion
): Promise<{ bytes: Uint8Array; totalPaginas: number }> {
  const geom = GEOMETRIA_PAPEL[opciones.tipoHoja] || GEOMETRIA_PAPEL.CARTA;
  const rawCols = agruparFacturasPorCarpeta(
    opciones.items,
    opciones.rutaCarpetaPrincipal
  );
  if (rawCols.length === 0) {
    throw new Error('No hay facturas para incluir en el PDF de la relación.');
  }

  const totalFacturas = rawCols.reduce((acc, c) => acc + c.facturas.length, 0);
  const nombrePrincipal = obtenerNombreCarpetaRaiz(opciones.rutaCarpetaPrincipal);

  interface ColumnaVisual {
    nombreCarpeta: string;
    facturas: string[];
    totalReal: number;
  }

  const displayCols: ColumnaVisual[] = [];
  if (rawCols.length === 1 && rawCols[0].facturas.length > geom.filasVertical) {
    const todas = rawCols[0].facturas;
    const baseName = rawCols[0].nombreCarpeta;
    const numSub = Math.min(
      geom.maxColsVertical,
      Math.ceil(todas.length / geom.filasVertical)
    );
    const porSub = Math.ceil(todas.length / numSub);
    for (let s = 0; s < numSub; s++) {
      const ini = s * porSub;
      if (ini >= todas.length) break;
      const corte = todas.slice(ini, ini + porSub);
      displayCols.push({
        nombreCarpeta: numSub > 1 ? `${baseName} (${s + 1}/${numSub})` : baseName,
        facturas: corte,
        totalReal: corte.length,
      });
    }
  } else {
    for (const c of rawCols) {
      displayCols.push({
        nombreCarpeta: c.nombreCarpeta,
        facturas: c.facturas,
        totalReal: c.facturas.length,
      });
    }
  }

  const prefOrient = opciones.orientacion || 'AUTO';
  const usarHorizontal =
    prefOrient === 'HORIZONTAL'
      ? true
      : prefOrient === 'VERTICAL'
      ? false
      : displayCols.length > geom.maxColsVertical;

  const maxColsGrupo = usarHorizontal ? geom.maxColsHorizontal : geom.maxColsVertical;
  const filasPorPagina = usarHorizontal ? geom.filasHorizontal : geom.filasVertical;

  interface PaginaLogica {
    cols: ColumnaVisual[];
    rowStart: number;
    rowCount: number;
    showTotals: boolean;
  }

  let paginasLogicas: PaginaLogica[] = [];
  for (let i = 0; i < displayCols.length; i += maxColsGrupo) {
    const grp = displayCols.slice(i, i + maxColsGrupo);
    const maxFilasGrp = Math.max(1, ...grp.map((c) => c.facturas.length));
    const vPages = Math.ceil(maxFilasGrp / filasPorPagina);
    for (let vp = 0; vp < vPages; vp++) {
      paginasLogicas.push({
        cols: grp,
        rowStart: vp * filasPorPagina,
        rowCount: filasPorPagina,
        showTotals: vp === vPages - 1,
      });
    }
  }

  if (opciones.limiteHojas && opciones.limiteHojas > 0 && paginasLogicas.length > opciones.limiteHojas) {
    paginasLogicas = paginasLogicas.slice(0, opciones.limiteHojas);
  }

  // Conversión de unidades 1/100 in (GDI+) a puntos PDF (1/72 in): factor = 0.72
  const U = 0.72;
  const pageW = (usarHorizontal ? geom.alto100 : geom.ancho100) * U;
  const pageH = (usarHorizontal ? geom.ancho100 : geom.alto100) * U;
  const margen = geom.margen100 * U;
  const x0 = margen;
  const w = pageW - 2 * margen;
  const topStart = margen;
  const bottomLimit = pageH - margen;

  const pdfDoc = await PDFDocument.create();
  const fontSans = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontSansBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  const colForestDark = rgb(22 / 255, 58 / 255, 44 / 255);
  const colForestHeader = rgb(31 / 255, 81 / 255, 61 / 255);
  const colMetaBg = rgb(235 / 255, 243 / 255, 239 / 255);
  const colZebra = rgb(246 / 255, 250 / 255, 248 / 255);
  const colTotalBg = rgb(220 / 255, 236 / 255, 228 / 255);
  const colWhite = rgb(1, 1, 1);
  const colInk = rgb(15 / 255, 23 / 255, 42 / 255);
  const colMuted = rgb(71 / 255, 85 / 255, 105 / 255);
  const colBorder = rgb(203 / 255, 213 / 255, 225 / 255);
  const colSignLine = rgb(30 / 255, 41 / 255, 59 / 255);

  const ahora = new Date();
  const fechaStr = `${String(ahora.getDate()).padStart(2, '0')}/${String(
    ahora.getMonth() + 1
  ).padStart(2, '0')}/${ahora.getFullYear()} ${String(ahora.getHours()).padStart(
    2,
    '0'
  )}:${String(ahora.getMinutes()).padStart(2, '0')}`;

  // Helpers para coordenadas desde arriba hacia abajo -> coordenadas PDF (origen inferior-izquierdo)
  const rectTop = (
    page: ReturnType<typeof pdfDoc.addPage>,
    rx: number,
    ryTop: number,
    rw: number,
    rh: number,
    opts: {
      fill?: ReturnType<typeof rgb>;
      border?: ReturnType<typeof rgb>;
      borderWidth?: number;
    }
  ) => {
    page.drawRectangle({
      x: rx,
      y: pageH - ryTop - rh,
      width: rw,
      height: rh,
      color: opts.fill,
      borderColor: opts.border,
      borderWidth: opts.border ? opts.borderWidth ?? 0.6 : undefined,
    });
  };

  const textInBox = (
    page: ReturnType<typeof pdfDoc.addPage>,
    texto: string,
    rx: number,
    ryTop: number,
    rw: number,
    rh: number,
    font: typeof fontSans,
    sizePt: number,
    color: ReturnType<typeof rgb>,
    align: 'left' | 'center' | 'right' = 'left'
  ) => {
    const ajustado = truncarTextoAlAncho(texto, font, sizePt, rw);
    if (!ajustado) return;
    const tw = font.widthOfTextAtSize(ajustado, sizePt);
    let tx = rx;
    if (align === 'center') tx = rx + (rw - tw) / 2;
    else if (align === 'right') tx = rx + rw - tw;
    const ty = pageH - ryTop - rh / 2 - sizePt * 0.34;
    page.drawText(ajustado, {
      x: tx,
      y: ty,
      size: sizePt,
      font,
      color,
    });
  };

  const totalPaginas = paginasLogicas.length;
  const sf = geom.escala;

  for (let pIdx = 0; pIdx < totalPaginas; pIdx++) {
    const spec = paginasLogicas[pIdx];
    const cols = spec.cols;
    const page = pdfDoc.addPage([pageW, pageH]);

    const colWUnit100 = w / U / Math.max(1, cols.length);
    const density = colWUnit100 < 125 ? 0.85 : colWUnit100 < 160 ? 0.92 : 1.0;
    const finalScale = sf * density;

    const sizeTitle = 11.2 * sf;
    const sizeMeta = 8.0 * sf;
    const sizeColHeader = Math.max(7.0, 9.0 * finalScale);
    const sizeCell = Math.max(7.2, 9.0 * finalScale);
    const sizeTotal = Math.max(7.2, 8.5 * finalScale);
    const sizeSign = Math.max(7.5, 8.5 * sf);
    const sizeFooter = 7.5 * sf;

    let y = topStart;

    // 1. Banner superior institucional
    const bannerH = 28 * sf * U;
    rectTop(page, x0, y, w, bannerH, { fill: colForestDark });
    textInBox(
      page,
      `RELACIÓN DE FACTURAS - ${nombrePrincipal.toUpperCase()}`,
      x0 + 6,
      y,
      w - 12,
      bannerH,
      fontSansBold,
      sizeTitle,
      colWhite,
      'left'
    );
    y += bannerH;

    // 2. Barra de metadatos
    const metaH = 19 * sf * U;
    rectTop(page, x0, y, w, metaH, {
      fill: colMetaBg,
      border: colBorder,
      borderWidth: 0.6,
    });
    const destTxt = opciones.rutaDestinoEnviada?.trim()
      ? `  ·  Enviado a: ${opciones.rutaDestinoEnviada.trim()}`
      : '';
    const metaStr = `NIT: ${opciones.nit}  ·  Total facturas: ${totalFacturas}  ·  Fecha: ${fechaStr}${destTxt}`;
    textInBox(
      page,
      metaStr,
      x0 + 6,
      y,
      w - 12,
      metaH,
      fontSans,
      sizeMeta,
      colInk,
      'left'
    );
    y += metaH + 6 * sf * U;

    // 3. Encabezados de columnas
    const colCount = cols.length;
    const colW = w / colCount;
    const headerH = 26 * sf * U;

    for (let c = 0; c < colCount; c++) {
      const cx = x0 + c * colW;
      rectTop(page, cx, y, colW, headerH, {
        fill: colForestHeader,
        border: colBorder,
        borderWidth: 0.6,
      });
      textInBox(
        page,
        cols[c].nombreCarpeta,
        cx + 3,
        y,
        colW - 6,
        headerH,
        fontSansBold,
        sizeColHeader,
        colWhite,
        'center'
      );
    }
    y += headerH;

    // 4. Filas de facturas escaladas al alto disponible
    const totBarH = 21 * sf * U;
    const sigAreaH = 62 * sf * U;
    const footBarH = 18 * sf * U;
    const footerReserve =
      (spec.showTotals ? totBarH + 8 * sf * U : 6 * sf * U) + sigAreaH + footBarH;
    const availH = bottomLimit - y - footerReserve;

    let maxRowsPage = 1;
    for (let c = 0; c < colCount; c++) {
      const vis = Math.min(
        spec.rowCount,
        Math.max(0, cols[c].facturas.length - spec.rowStart)
      );
      if (vis > maxRowsPage) maxRowsPage = vis;
    }

    const rowH = Math.min(
      20 * sf * U,
      Math.max(12.5 * sf * U, availH / maxRowsPage)
    );

    for (let r = 0; r < maxRowsPage; r++) {
      const ry = y + r * rowH;
      const bg = r % 2 === 0 ? colWhite : colZebra;
      const globalRow = spec.rowStart + r;

      for (let c = 0; c < colCount; c++) {
        const cx = x0 + c * colW;
        rectTop(page, cx, ry, colW, rowH, {
          fill: bg,
          border: colBorder,
          borderWidth: 0.55,
        });
        if (globalRow < cols[c].facturas.length) {
          textInBox(
            page,
            cols[c].facturas[globalRow],
            cx + 3,
            ry,
            colW - 6,
            rowH,
            fontMono,
            sizeCell,
            colInk,
            'center'
          );
        }
      }
    }
    y += maxRowsPage * rowH;

    // 5. Fila de totales
    if (spec.showTotals) {
      for (let c = 0; c < colCount; c++) {
        const cx = x0 + c * colW;
        rectTop(page, cx, y, colW, totBarH, {
          fill: colTotalBg,
          border: colForestDark,
          borderWidth: 0.9,
        });
        const cantCol = cols[c].totalReal;
        const lbl = cantCol === 1 ? 'Total: 1 factura' : `Total: ${cantCol} facturas`;
        textInBox(
          page,
          lbl,
          cx + 3,
          y,
          colW - 6,
          totBarH,
          fontSansBold,
          sizeTotal,
          colForestDark,
          'center'
        );
      }
    }

    // 6. Líneas inferiores de firma: Radicador y Empaquetador
    const footerY = bottomLimit - footBarH;
    const sigLineW = Math.min(230 * sf * U, w * 0.36);
    const sigLeftX = x0 + (w * 0.5 - sigLineW) * 0.5;
    const sigRightX = x0 + w * 0.5 + (w * 0.5 - sigLineW) * 0.5;
    const sigLineYTop = footerY - 22 * sf * U;
    const sigLineYPdf = pageH - sigLineYTop;
    const sigLblH = 16 * sf * U;

    page.drawLine({
      start: { x: sigLeftX, y: sigLineYPdf },
      end: { x: sigLeftX + sigLineW, y: sigLineYPdf },
      thickness: 0.85,
      color: colSignLine,
    });
    textInBox(
      page,
      'FIRMA DEL RADICADOR',
      sigLeftX - 8,
      sigLineYTop + 2 * sf * U,
      sigLineW + 16,
      sigLblH,
      fontSansBold,
      sizeSign,
      colInk,
      'center'
    );

    page.drawLine({
      start: { x: sigRightX, y: sigLineYPdf },
      end: { x: sigRightX + sigLineW, y: sigLineYPdf },
      thickness: 0.85,
      color: colSignLine,
    });
    textInBox(
      page,
      'FIRMA DEL EMPAQUETADOR',
      sigRightX - 8,
      sigLineYTop + 2 * sf * U,
      sigLineW + 16,
      sigLblH,
      fontSansBold,
      sizeSign,
      colInk,
      'center'
    );

    // 7. Pie de página
    const orientLbl = usarHorizontal ? 'Horizontal' : 'Vertical';
    textInBox(
      page,
      `Facturación Clínica CEC · Hoja ${geom.etiqueta} (${orientLbl})`,
      x0,
      footerY,
      w * 0.65,
      footBarH,
      fontSans,
      sizeFooter,
      colMuted,
      'left'
    );
    textInBox(
      page,
      `Página ${pIdx + 1} de ${totalPaginas}`,
      x0 + w * 0.65,
      footerY,
      w * 0.35,
      footBarH,
      fontSans,
      sizeFooter,
      colMuted,
      'right'
    );
  }

  const bytes = await pdfDoc.save({ useObjectStreams: true });
  return { bytes, totalPaginas };
}
