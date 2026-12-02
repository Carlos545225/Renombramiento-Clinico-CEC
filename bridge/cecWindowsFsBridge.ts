/**
 * ============================================================================
 * PUENTE LOCAL WINDOWS PARA SERVIDOR DE DESARROLLO (VITE)
 * ============================================================================
 * Soporta selección de carpetas en primer plano, detección estricta de
 * FCXXXXXX.pdf, ordenamiento jerárquico infinito PDX y lectura/escritura de PDFs.
 */

import type { Plugin } from "vite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";

export function cecWindowsFsBridge(): Plugin {
  const regexExactFolder = /^FC\d+$/i;
  const regexTokenFolder = /(?:^|[\s_-])(FC\d+)(?:$|[\s_-])/i;
  const regexExactPdf = /^(?:FEV_)?(FC\d+)\.pdf$/i;

  const normalizarClave = (t: string): string =>
    (t || "")
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "")
      .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\t]+/g, " ")
      .replace(/[\u2010-\u2015\u2212]/g, "-")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  const normalizarNombrePdfCmp = (nombre: string): string =>
    (nombre || "")
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "")
      .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\t]+/g, " ")
      .replace(/[\u2010-\u2015\u2212]/g, "-")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\s+\.pdf$/i, ".pdf")
      .toUpperCase();

  const escaparRegex = (t: string): string =>
    t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const buscarConsolidadoExistente = (
    archivos: string[],
    pref: string,
    nombreObjetivo: string,
    factura: string,
    exigirFactura: boolean
  ): string | undefined => {
    const objUp = nombreObjetivo.trim().toUpperCase();
    const exacto = archivos.find((n) => n.trim().toUpperCase() === objUp);
    if (exacto) return exacto;
    const rxFac = new RegExp(
      `^${escaparRegex(pref)}_.*${escaparRegex(factura.trim())}\\.pdf$`,
      "i"
    );
    const porFac = archivos.find((n) => rxFac.test(n.trim()));
    if (porFac) return porFac;
    if (!exigirFactura) {
      const rxGen = new RegExp(`^${escaparRegex(pref)}_[^\\\\/]+\\.pdf$`, "i");
      return archivos.find((n) => rxGen.test(n.trim()));
    }
    return undefined;
  };

  const extraerCodigoCarpeta = (nombre: string): string | null => {
    const limpio = (nombre || "").trim();
    if (regexExactFolder.test(limpio)) return limpio.toUpperCase();
    const m = limpio.match(regexTokenFolder);
    return m ? m[1].toUpperCase() : null;
  };

  const construirNombre = (
    prefijo: string,
    nit: string,
    factura: string,
    mascara: string
  ): string => {
    const prefLimpio = (prefijo || "FVS").trim().toUpperCase();
    const facLimpia = factura.trim().toUpperCase();
    if (prefLimpio === "FEV_FC" || prefLimpio === "FEV_FCXXXXXX") {
      return `FEV_${facLimpia}.pdf`;
    }
    let res = (mascara || "{PREFIJO}_{NIT}_{FACTURA}.pdf")
      .replace(/\{PREFIJO\}/gi, prefLimpio)
      .replace(/\{NIT\}/gi, (nit || "").trim())
      .replace(/\{FACTURA\}/gi, facLimpia);
    if (!res.toLowerCase().endsWith(".pdf")) res += ".pdf";
    return res;
  };

  const esArchivoXml = (n: string): boolean =>
    Boolean(n && n.trim().toLowerCase().endsWith(".xml"));

  const extraerCodigoDeXml = (nombre: string): string | null => {
    if (!esArchivoXml(nombre)) return null;
    const sinExt = nombre.trim().slice(0, -4);
    if (regexExactFolder.test(sinExt)) return sinExt.toUpperCase();
    const m = sinExt.match(/(?:^|[^A-Z0-9])(FC\d+)(?:$|[^A-Z0-9])/i);
    return m ? m[1].toUpperCase() : null;
  };

  const construirNombreXml = (
    modoXml: string,
    nit: string,
    factura: string,
    idxExtra = 0
  ): string => {
    const nitLimpio = (nit || "").trim();
    const facLimpia = factura.trim().toUpperCase();
    const base =
      modoXml === "XML_NIT_FC" ? `XML_${nitLimpio}_${facLimpia}` : facLimpia;
    const sufijo = idxExtra > 0 ? `_${idxExtra + 1}` : "";
    return `${base}${sufijo}.xml`;
  };

  const planificarXmlCarpeta = (
    archivosXml: string[],
    modoXml: string,
    nit: string,
    factura: string
  ): { origen: string; destino: string }[] => {
    const limpios = archivosXml.filter(esArchivoXml);
    if (!limpios.length) return [];
    const principalUpper = construirNombreXml(modoXml, nit, factura, 0).toUpperCase();
    const ordenados = [...limpios].sort((a, b) => {
      const aP = a.trim().toUpperCase() === principalUpper ? 0 : 1;
      const bP = b.trim().toUpperCase() === principalUpper ? 0 : 1;
      if (aP !== bP) return aP - bP;
      return a.localeCompare(b, "es", { numeric: true });
    });
    return ordenados.map((origen, idx) => ({
      origen,
      destino: construirNombreXml(modoXml, nit, factura, idx),
    }));
  };

  const interpolarPatron = (
    patron: string,
    factura: string,
    nit: string,
    prefijo: string
  ): string => {
    let res = (patron || "").trim();
    if (!res) return res;
    if (factura) {
      res = res.replace(/\{\s*FACTURA\s*\}/gi, factura.trim().toUpperCase());
    }
    res = res.replace(/\{\s*NIT\s*\}/gi, (nit || "").trim());
    if (prefijo) {
      res = res.replace(/\{\s*PREFIJO\s*\}/gi, prefijo.trim().toUpperCase());
    }
    return res;
  };

  const obtenerOrdenSufijoPdx = (
    archivo: string,
    baseParam: string,
    factura: string,
    nit: string,
    prefijo: string
  ): number | null => {
    const limpio = (archivo || "")
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "")
      .trim();
    if (!limpio.toLowerCase().endsWith(".pdf")) return null;
    const interpolado = interpolarPatron(baseParam, factura, nit, prefijo);
    if (/\{\s*(?:FACTURA|NIT|PREFIJO)\s*\}/i.test(interpolado)) return null;

    const sinExt = normalizarClave(limpio.slice(0, -4));
    const base = normalizarClave(
      interpolado.toLowerCase().endsWith(".pdf") ? interpolado.slice(0, -4) : interpolado
    );
    if (!base) return null;
    if (sinExt === base) return -1;

    const terminaEnDigito = /\d$/.test(base);
    const rx = new RegExp(
      terminaEnDigito
        ? `^${escaparRegex(base)}(?:[\\s_-]+(\\d+)|\\s*\\((\\d+)\\))$`
        : `^${escaparRegex(base)}(?:[\\s_-]*(\\d+)|\\s*\\((\\d+)\\))$`,
      "i"
    );
    const m = sinExt.match(rx);
    if (!m) return null;
    const n = Number.parseInt(m[1] ?? m[2], 10);
    return Number.isNaN(n) ? null : n;
  };

  const resolverPdxEnOrden = (
    archivos: string[],
    listaPdx: string[],
    excluidos: string[],
    factura: string,
    nit: string,
    prefijo: string
  ): string[] => {
    if (!listaPdx.length) return [];
    const ex = new Set(excluidos.filter(Boolean).map((x) => x.trim().toUpperCase()));
    const usados = new Set<string>();
    const salida: string[] = [];

    for (const entrada of listaPdx) {
      if (!entrada || !entrada.trim()) continue;
      const grupo: { nombre: string; orden: number }[] = [];
      for (const arch of archivos) {
        const up = arch.trim().toUpperCase();
        if (ex.has(up) || usados.has(up) || /^(?:PDX|PDE|CRC|OPF|LDP)_[^\\/]+\.PDF$/i.test(up)) continue;
        const ord = obtenerOrdenSufijoPdx(arch, entrada, factura, nit, prefijo);
        if (ord !== null) grupo.push({ nombre: arch, orden: ord });
      }
      grupo.sort((a, b) =>
        a.orden !== b.orden
          ? a.orden - b.orden
          : a.nombre.localeCompare(b.nombre, "es", { numeric: true })
      );
      for (const g of grupo) {
        usados.add(g.nombre.trim().toUpperCase());
        salida.push(g.nombre);
      }
    }
    return salida;
  };

  const resolverCuatroGrupos = (
    archivos: string[],
    pdxList: string[],
    pdeList: string[],
    crcList: string[],
    opfList: string[],
    excluidosBase: string[],
    factura: string,
    nit: string,
    prefijo: string
  ) => {
    const listas = [pdxList, pdeList, crcList, opfList];
    const exBaseSet = new Set(excluidosBase.filter(Boolean).map((x) => x.trim().toUpperCase()));
    const exactosPorGrupo = listas.map((lista) => {
      const set = new Set<string>();
      for (const arch of archivos) {
        const up = arch.trim().toUpperCase();
        if (exBaseSet.has(up) || /^(?:PDX|PDE|CRC|OPF|LDP)_[^\\/]+\.PDF$/i.test(up)) continue;
        for (const entrada of lista) {
          if (!entrada || !entrada.trim()) continue;
          if (obtenerOrdenSufijoPdx(arch, entrada, factura, nit, prefijo) === -1) {
            set.add(up);
            break;
          }
        }
      }
      return set;
    });

    const yaTomados: string[] = [];
    const resultados: string[][] = [[], [], [], []];
    for (let i = 0; i < 4; i++) {
      const propios = exactosPorGrupo[i];
      const exactosPosteriores: string[] = [];
      for (let j = i + 1; j < 4; j++) {
        for (const up of exactosPorGrupo[j]) {
          if (!propios.has(up)) exactosPosteriores.push(up);
        }
      }
      const resGrupo = resolverPdxEnOrden(
        archivos,
        listas[i],
        [...excluidosBase, ...yaTomados, ...exactosPosteriores],
        factura,
        nit,
        prefijo
      );
      resultados[i] = resGrupo;
      yaTomados.push(...resGrupo);
    }

    return {
      archivosPdxOrdenados: resultados[0],
      archivosPdeOrdenados: resultados[1],
      archivosCrcOrdenados: resultados[2],
      archivosOpfOrdenados: resultados[3],
    };
  };

  const formatearBytes = (bytes: number): string => {
    if (!bytes) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  };

  const leerBodyJson = (req: IncomingMessage): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer | string) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      req.on("end", () => {
        try {
          const data = chunks.length > 0 ? Buffer.concat(chunks).toString("utf8") : "";
          resolve(data ? JSON.parse(data) : {});
        } catch (e) {
          reject(e);
        }
      });
      req.on("error", reject);
    });

  const escanearRecursivo = (
    dirActual: string,
    prefijo: string,
    nit: string,
    mascara: string,
    fomagName: string,
    prefijosPermitidos: string[],
    pdxList: string[],
    pdeList: string[],
    crcList: string[],
    opfList: string[],
    modoXml: string,
    resultados: Record<string, unknown>[]
  ) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dirActual, { withFileTypes: true });
    } catch {
      return;
    }

    const archivos = entries.filter((e) => e.isFile()).map((e) => e.name);
    const subdirs = entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b, "es", { numeric: true }));

    const nombreCarpeta = path.basename(dirActual) || dirActual;
    const codigoCarpeta = extraerCodigoCarpeta(nombreCarpeta);

    if (codigoCarpeta) {
      const nombreLdpObjetivo = `LDP_${(nit || "").trim()}_${codigoCarpeta}.pdf`;
      const tieneFomag = archivos.some(
        (n) => n.trim().toUpperCase() === nombreLdpObjetivo.toUpperCase()
      );
      const reservadosSoportes = new Set(
        resolverPdxEnOrden(
          archivos,
          [...pdxList, ...pdeList, ...crcList, ...opfList],
          [`${codigoCarpeta}.PDF`, nombreLdpObjetivo, fomagName],
          codigoCarpeta,
          nit,
          prefijo
        ).map((x) => x.trim().toUpperCase())
      );

      const objetivoOriginal = normalizarNombrePdfCmp(`${codigoCarpeta}.PDF`);
      let archivoElegido =
        archivos.find((n) => normalizarNombrePdfCmp(n) === objetivoOriginal) || null;

      if (!archivoElegido) {
        const ordenPrefijos = Array.from(
          new Set([prefijo, "FVS", "FEV", "FEV_FC", ...prefijosPermitidos])
        );
        for (const p of ordenPrefijos) {
          const candUpper = normalizarNombrePdfCmp(
            construirNombre(p, nit, codigoCarpeta, mascara)
          );
          const esBase =
            p.trim().toUpperCase() === prefijo.trim().toUpperCase() ||
            p.trim().toUpperCase() === "FVS" ||
            p.trim().toUpperCase() === "FEV" ||
            p.trim().toUpperCase() === "FEV_FC";
          const hallado = archivos.find((n) => {
            const up = normalizarNombrePdfCmp(n);
            if (up !== candUpper) return false;
            if (!esBase && reservadosSoportes.has(n.trim().toUpperCase())) return false;
            return true;
          });
          if (hallado) {
            archivoElegido = hallado;
            break;
          }
        }
      }

      const nuevoNombre = construirNombre(prefijo, nit, codigoCarpeta, mascara);
      const nombrePdxObjetivo = `PDX_${(nit || "").trim()}_${codigoCarpeta}.pdf`;
      const nombrePdeObjetivo = `PDE_${(nit || "").trim()}_${codigoCarpeta}.pdf`;
      const nombreCrcObjetivo = `CRC_${(nit || "").trim()}_${codigoCarpeta}.pdf`;
      const nombreOpfObjetivo = `OPF_${(nit || "").trim()}_${codigoCarpeta}.pdf`;
      const archivoPdxExistente = buscarConsolidadoExistente(
        archivos,
        "PDX",
        nombrePdxObjetivo,
        codigoCarpeta,
        false
      );
      const archivoPdeExistente = buscarConsolidadoExistente(
        archivos,
        "PDE",
        nombrePdeObjetivo,
        codigoCarpeta,
        false
      );
      const archivoCrcExistente = buscarConsolidadoExistente(
        archivos,
        "CRC",
        nombreCrcObjetivo,
        codigoCarpeta,
        false
      );
      const archivoOpfExistente = buscarConsolidadoExistente(
        archivos,
        "OPF",
        nombreOpfObjetivo,
        codigoCarpeta,
        false
      );
      const tienePdxGenerado = Boolean(archivoPdxExistente);
      const tienePdeGenerado = Boolean(archivoPdeExistente);
      const tieneCrcGenerado = Boolean(archivoCrcExistente);
      const tieneOpfGenerado = Boolean(archivoOpfExistente);

      const excluidosBase = [
        archivoElegido || "",
        nuevoNombre,
        nombrePdxObjetivo,
        nombrePdeObjetivo,
        nombreCrcObjetivo,
        nombreOpfObjetivo,
        archivoPdxExistente || "",
        archivoPdeExistente || "",
        archivoCrcExistente || "",
        archivoOpfExistente || "",
        nombreLdpObjetivo,
        fomagName,
      ];
      const {
        archivosPdxOrdenados,
        archivosPdeOrdenados,
        archivosCrcOrdenados,
        archivosOpfOrdenados,
      } = resolverCuatroGrupos(
        archivos,
        pdxList,
        pdeList,
        crcList,
        opfList,
        excluidosBase,
        codigoCarpeta,
        nit,
        prefijo
      );

      const archivosXmlEnCarpeta = archivos.filter(esArchivoXml);
      const planXml = planificarXmlCarpeta(
        archivosXmlEnCarpeta,
        modoXml,
        nit,
        codigoCarpeta
      );
      const parXmlPrincipal = planXml[0];
      const xmlPendiente = planXml.some((p) => p.origen.trim() !== p.destino.trim());

      if (
        archivoElegido ||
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
        const rutaOrig = archivoElegido ? path.join(dirActual, archivoElegido) : "";
        const rutaNuevo = archivoElegido ? path.join(dirActual, nuevoNombre) : "";
        const rutaXmlOrig = parXmlPrincipal
          ? path.join(dirActual, parXmlPrincipal.origen)
          : "";
        const rutaXmlNuevo = parXmlPrincipal
          ? path.join(dirActual, parXmlPrincipal.destino)
          : "";
        const tamanoLegible = archivoElegido
          ? formatearBytes(fs.statSync(rutaOrig).size)
          : rutaXmlOrig && fs.existsSync(rutaXmlOrig)
          ? formatearBytes(fs.statSync(rutaXmlOrig).size)
          : "SOPORTES";

        const facturaPendiente = archivoElegido
          ? archivoElegido.trim().toLowerCase() !== nuevoNombre.trim().toLowerCase()
          : false;

        resultados.push({
          id: `node-${dirActual}-${codigoCarpeta}`,
          codigoFactura: codigoCarpeta,
          nombreCarpeta,
          rutaCarpeta: dirActual,
          archivosEnCarpeta: archivos,
          archivoPdfOriginal: archivoElegido || "",
          rutaPdfOriginal: rutaOrig,
          nuevoNombrePdf: archivoElegido
            ? nuevoNombre
            : parXmlPrincipal
            ? parXmlPrincipal.destino
            : archivosPdxOrdenados.length > 0
            ? nombrePdxObjetivo
            : archivosPdeOrdenados.length > 0
            ? nombrePdeObjetivo
            : archivosCrcOrdenados.length > 0
            ? nombreCrcObjetivo
            : nombreOpfObjetivo,
          rutaPdfNuevo: rutaNuevo,
          archivosXmlEnCarpeta,
          archivoXmlOriginal: parXmlPrincipal ? parXmlPrincipal.origen : "",
          rutaXmlOriginal: rutaXmlOrig,
          nuevoNombreXml: parXmlPrincipal ? parXmlPrincipal.destino : "",
          rutaXmlNuevo,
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
          estado: facturaPendiente || xmlPendiente ? "PENDIENTE" : "OMITIDO",
          tamanoLegible,
        });
      }
    } else {
      const pdxConFactura = pdxList.filter((x) => /\{\s*FACTURA\s*\}/i.test(x || ""));
      const pdeConFactura = pdeList.filter((x) => /\{\s*FACTURA\s*\}/i.test(x || ""));
      const crcConFactura = crcList.filter((x) => /\{\s*FACTURA\s*\}/i.test(x || ""));
      const opfConFactura = opfList.filter((x) => /\{\s*FACTURA\s*\}/i.test(x || ""));

      const xmlPorCodigo = new Map<string, string[]>();
      for (const n of archivos) {
        const codXml = extraerCodigoDeXml(n);
        if (codXml) {
          const arr = xmlPorCodigo.get(codXml) || [];
          arr.push(n);
          xmlPorCodigo.set(codXml, arr);
        }
      }

      for (const nombreArch of archivos) {
        const m = normalizarNombrePdfCmp(nombreArch).match(regexExactPdf);
        if (!m) continue;
        const codigoExacto = m[1].toUpperCase();
        const rutaOrig = path.join(dirActual, nombreArch);
        const nuevoNombre = construirNombre(prefijo, nit, codigoExacto, mascara);
        const rutaNuevo = path.join(dirActual, nuevoNombre);
        const stat = fs.statSync(rutaOrig);
        const yaRenombrado =
          nombreArch.trim().toLowerCase() === nuevoNombre.trim().toLowerCase();

        const xmlAsociados = xmlPorCodigo.get(codigoExacto) || [];
        xmlPorCodigo.delete(codigoExacto);
        const planXml = planificarXmlCarpeta(xmlAsociados, modoXml, nit, codigoExacto);
        const parXmlPrincipal = planXml[0];
        const xmlPendiente = planXml.some((p) => p.origen.trim() !== p.destino.trim());

        const nombrePdxObjetivo = `PDX_${(nit || "").trim()}_${codigoExacto}.pdf`;
        const nombrePdeObjetivo = `PDE_${(nit || "").trim()}_${codigoExacto}.pdf`;
        const nombreCrcObjetivo = `CRC_${(nit || "").trim()}_${codigoExacto}.pdf`;
        const nombreOpfObjetivo = `OPF_${(nit || "").trim()}_${codigoExacto}.pdf`;
        const nombreLdpFac = `LDP_${(nit || "").trim()}_${codigoExacto}.pdf`;
        const tieneFomagFac = archivos.some(
          (n) => n.trim().toUpperCase() === nombreLdpFac.toUpperCase()
        );
        const archPdxEx = buscarConsolidadoExistente(
          archivos,
          "PDX",
          nombrePdxObjetivo,
          codigoExacto,
          true
        );
        const archPdeEx = buscarConsolidadoExistente(
          archivos,
          "PDE",
          nombrePdeObjetivo,
          codigoExacto,
          true
        );
        const archCrcEx = buscarConsolidadoExistente(
          archivos,
          "CRC",
          nombreCrcObjetivo,
          codigoExacto,
          true
        );
        const archOpfEx = buscarConsolidadoExistente(
          archivos,
          "OPF",
          nombreOpfObjetivo,
          codigoExacto,
          true
        );
        const excluidosPlano = [
          nombreArch,
          nuevoNombre,
          nombrePdxObjetivo,
          nombrePdeObjetivo,
          nombreCrcObjetivo,
          nombreOpfObjetivo,
          archPdxEx || "",
          archPdeEx || "",
          archCrcEx || "",
          archOpfEx || "",
          nombreLdpFac,
          fomagName,
        ];
        const {
          archivosPdxOrdenados,
          archivosPdeOrdenados,
          archivosCrcOrdenados,
          archivosOpfOrdenados,
        } = resolverCuatroGrupos(
          archivos,
          pdxConFactura,
          pdeConFactura,
          crcConFactura,
          opfConFactura,
          excluidosPlano,
          codigoExacto,
          nit,
          prefijo
        );

        resultados.push({
          id: `node-${dirActual}-${nombreArch}`,
          codigoFactura: codigoExacto,
          nombreCarpeta,
          rutaCarpeta: dirActual,
          archivosEnCarpeta: archivos,
          archivoPdfOriginal: nombreArch,
          rutaPdfOriginal: rutaOrig,
          nuevoNombrePdf: nuevoNombre,
          rutaPdfNuevo: rutaNuevo,
          archivosXmlEnCarpeta: xmlAsociados,
          archivoXmlOriginal: parXmlPrincipal ? parXmlPrincipal.origen : "",
          rutaXmlOriginal: parXmlPrincipal
            ? path.join(dirActual, parXmlPrincipal.origen)
            : "",
          nuevoNombreXml: parXmlPrincipal ? parXmlPrincipal.destino : "",
          rutaXmlNuevo: parXmlPrincipal
            ? path.join(dirActual, parXmlPrincipal.destino)
            : "",
          xmlRenombrado: false,
          tieneFomag: tieneFomagFac,
          fomagCopiado: false,
          nombreLdpObjetivo: nombreLdpFac,
          archivosPdxOrdenados,
          nombrePdxObjetivo,
          tienePdxGenerado: Boolean(archPdxEx),
          archivoPdxExistente: archPdxEx,
          pdxUnido: false,
          archivosPdeOrdenados,
          nombrePdeObjetivo,
          tienePdeGenerado: Boolean(archPdeEx),
          archivoPdeExistente: archPdeEx,
          pdeUnido: false,
          archivosCrcOrdenados,
          nombreCrcObjetivo,
          tieneCrcGenerado: Boolean(archCrcEx),
          archivoCrcExistente: archCrcEx,
          crcUnido: false,
          archivosOpfOrdenados,
          nombreOpfObjetivo,
          tieneOpfGenerado: Boolean(archOpfEx),
          archivoOpfExistente: archOpfEx,
          opfUnido: false,
          estado: !yaRenombrado || xmlPendiente ? "PENDIENTE" : "OMITIDO",
          tamanoLegible: formatearBytes(stat.size),
        });
      }

      for (const [codigoXml, xmlSueltos] of xmlPorCodigo.entries()) {
        const planXml = planificarXmlCarpeta(xmlSueltos, modoXml, nit, codigoXml);
        const parXml = planXml[0];
        if (!parXml) continue;
        const xmlPendiente = planXml.some((p) => p.origen.trim() !== p.destino.trim());
        const nombreLdpXml = `LDP_${(nit || "").trim()}_${codigoXml}.pdf`;
        const tieneFomagXml = archivos.some(
          (n) => n.trim().toUpperCase() === nombreLdpXml.toUpperCase()
        );
        const rutaXmlOrig = path.join(dirActual, parXml.origen);
        const statXml = fs.existsSync(rutaXmlOrig) ? fs.statSync(rutaXmlOrig).size : 0;

        resultados.push({
          id: `node-${dirActual}-xml-${codigoXml}`,
          codigoFactura: codigoXml,
          nombreCarpeta,
          rutaCarpeta: dirActual,
          archivosEnCarpeta: archivos,
          archivoPdfOriginal: "",
          rutaPdfOriginal: "",
          nuevoNombrePdf: parXml.destino,
          rutaPdfNuevo: "",
          archivosXmlEnCarpeta: xmlSueltos,
          archivoXmlOriginal: parXml.origen,
          rutaXmlOriginal: rutaXmlOrig,
          nuevoNombreXml: parXml.destino,
          rutaXmlNuevo: path.join(dirActual, parXml.destino),
          xmlRenombrado: false,
          tieneFomag: tieneFomagXml,
          fomagCopiado: false,
          nombreLdpObjetivo: nombreLdpXml,
          archivosPdxOrdenados: [],
          nombrePdxObjetivo: `PDX_${(nit || "").trim()}_${codigoXml}.pdf`,
          tienePdxGenerado: false,
          pdxUnido: false,
          archivosPdeOrdenados: [],
          nombrePdeObjetivo: `PDE_${(nit || "").trim()}_${codigoXml}.pdf`,
          tienePdeGenerado: false,
          pdeUnido: false,
          archivosCrcOrdenados: [],
          nombreCrcObjetivo: `CRC_${(nit || "").trim()}_${codigoXml}.pdf`,
          tieneCrcGenerado: false,
          crcUnido: false,
          archivosOpfOrdenados: [],
          nombreOpfObjetivo: `OPF_${(nit || "").trim()}_${codigoXml}.pdf`,
          tieneOpfGenerado: false,
          opfUnido: false,
          estado: xmlPendiente ? "PENDIENTE" : "OMITIDO",
          tamanoLegible: statXml ? formatearBytes(statXml) : "XML",
        });
      }
    }

    for (const sub of subdirs) {
      escanearRecursivo(
        path.join(dirActual, sub),
        prefijo,
        nit,
        mascara,
        fomagName,
        prefijosPermitidos,
        pdxList,
        pdeList,
        crcList,
        opfList,
        modoXml,
        resultados
      );
    }
  };

  const registrarMiddleware = (middlewares: {
    use: (
      fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void
    ) => void;
  }) => {
    middlewares.use(async (req, res, next) => {
      const url = req.url?.split("?")[0] || "";
      if (!url.includes("/__cec_fs/")) {
        next();
        return;
      }

      res.setHeader("Content-Type", "application/json; charset=utf-8");

      if (url.endsWith("/__cec_fs/ping")) {
        let pkgVer = "1.0.0";
        try {
          const pkgRaw = fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf-8");
          pkgVer = (JSON.parse(pkgRaw) as { version?: string }).version || "1.0.0";
        } catch {
          // Usar versión base si no se pudo leer
        }
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            ok: true,
            cecBridge: "cec-v2",
            version: pkgVer,
            isExe: false,
            repo: "Carlos545225/Renombramiento-Clinico-CEC",
          })
        );
        return;
      }

      if (url.endsWith("/__cec_fs/check-update") && req.method === "GET") {
        const repoSlug = "Carlos545225/Renombramiento-Clinico-CEC";
        const repoUrl = `https://github.com/${repoSlug}`;
        let currentVersion = "1.0.0";
        try {
          const pkgRaw = fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf-8");
          currentVersion = (JSON.parse(pkgRaw) as { version?: string }).version || "1.0.0";
        } catch {
          // Mantener versión por defecto
        }

        const compararSemVer = (a: string, b: string): number => {
          const pa = a.replace(/^[vV]/, "").split("-")[0].split(".").map((x) => Number(x) || 0);
          const pb = b.replace(/^[vV]/, "").split("-")[0].split(".").map((x) => Number(x) || 0);
          const len = Math.max(pa.length, pb.length);
          for (let i = 0; i < len; i++) {
            const na = pa[i] || 0;
            const nb = pb[i] || 0;
            if (na !== nb) return na > nb ? 1 : -1;
          }
          return 0;
        };

        try {
          const ghResp = await fetch(
            `https://api.github.com/repos/${repoSlug}/releases/latest`,
            {
              headers: {
                "User-Agent": `Renombramiento-Clinico-CEC/${currentVersion}`,
                Accept: "application/vnd.github+json",
              },
            }
          );
          if (ghResp.status === 404) {
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                ok: true,
                isExe: false,
                justUpdated: false,
                currentVersion,
                latestVersion: currentVersion,
                updateAvailable: false,
                repoUrl,
              })
            );
            return;
          }
          if (!ghResp.ok) {
            throw new Error(`HTTP ${ghResp.status}`);
          }
          const rel = (await ghResp.json()) as {
            tag_name?: string;
            name?: string;
            body?: string;
            published_at?: string;
            html_url?: string;
            assets?: { name?: string; browser_download_url?: string; size?: number }[];
          };
          const latestVersion = (rel.tag_name || "").replace(/^[vV]/, "").trim() || currentVersion;
          const exeAsset =
            (rel.assets || []).find(
              (a) => (a.name || "").toLowerCase() === "renombramiento-clinico-cec.exe"
            ) || (rel.assets || []).find((a) => (a.name || "").toLowerCase().endsWith(".exe"));
          const downloadUrl = exeAsset?.browser_download_url || "";
          const updateAvailable =
            compararSemVer(latestVersion, currentVersion) > 0 && Boolean(downloadUrl);

          res.statusCode = 200;
          res.end(
            JSON.stringify({
              ok: true,
              isExe: false,
              justUpdated: false,
              currentVersion,
              latestVersion,
              updateAvailable,
              releaseName: rel.name || `Versión ${latestVersion}`,
              releaseNotes: rel.body || "",
              publishedAt: rel.published_at || "",
              releaseUrl: rel.html_url || `${repoUrl}/releases`,
              downloadUrl,
              assetName: exeAsset?.name || "",
              assetSize: exeAsset?.size || 0,
              repoUrl,
            })
          );
        } catch {
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              ok: false,
              isExe: false,
              justUpdated: false,
              currentVersion,
              latestVersion: currentVersion,
              updateAvailable: false,
              error: "No se pudo consultar GitHub Releases.",
              repoUrl,
            })
          );
        }
        return;
      }

      if (url.endsWith("/__cec_fs/read-fomag") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          const candidatePaths = [
            String(body.fomagSourcePath || "").trim(),
            path.join(
              process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"),
              "Renombramiento-CEC",
              "fomag_permanente.pdf"
            ),
            path.join(
              process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"),
              "Renombramiento-CEC",
              "fomag_permanente.pdf"
            ),
            path.resolve(process.cwd(), ".cec-config", "fomag_permanente.pdf"),
          ].filter(Boolean);

          const found = candidatePaths.find((p) => fs.existsSync(p) && fs.statSync(p).isFile());
          if (!found) {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: "Archivo LDP no encontrado en disco." }));
            return;
          }
          const bytes = fs.readFileSync(found);
          res.statusCode = 200;
          res.end(JSON.stringify({ base64: bytes.toString("base64"), path: found }));
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(e) }));
        }
        return;
      }

      if (url.endsWith("/__cec_fs/config")) {
        const appDataBase =
          process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
        const localDataBase =
          process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");

        // Tres directorios físicos redundantes:
        // 1. %APPDATA%\Renombramiento-CEC (perfil Roaming de Windows)
        // 2. %LOCALAPPDATA%\Renombramiento-CEC (perfil Local de la máquina)
        // 3. <carpeta-proyecto>\.cec-config (portátil al copiar carpeta entre computadores)
        const configDirs = [
          path.join(appDataBase, "Renombramiento-CEC"),
          path.join(localDataBase, "Renombramiento-CEC"),
          path.resolve(process.cwd(), ".cec-config"),
        ];

        const leerCandidatoJson = (filePath: string): Record<string, unknown> | null => {
          try {
            if (!fs.existsSync(filePath)) return null;
            const raw = fs.readFileSync(filePath, "utf-8");
            if (!raw || !raw.trim()) return null;
            const parsed = JSON.parse(raw) as Record<string, unknown>;
            return parsed && typeof parsed === "object" && parsed.nit ? parsed : null;
          } catch {
            return null;
          }
        };

        const escribirJsonAtomico = (dir: string, obj: Record<string, unknown>) => {
          fs.mkdirSync(dir, { recursive: true });
          const target = path.join(dir, "parametrizacion.json");
          const backup = path.join(dir, "parametrizacion.json.bak");
          const temp = path.join(
            dir,
            `parametrizacion.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
          );
          const serializado = JSON.stringify(obj, null, 2);
          fs.writeFileSync(temp, serializado, "utf-8");
          if (fs.existsSync(target)) {
            try {
              fs.copyFileSync(target, backup);
            } catch {
              // Ignorar si no se pudo copiar el .bak
            }
          }
          fs.renameSync(temp, target);
        };

        if (req.method === "GET") {
          try {
            let mejorConfig: Record<string, unknown> | null = null;
            let mejorTimestamp = -1;

            for (const dir of configDirs) {
              const principal = leerCandidatoJson(path.join(dir, "parametrizacion.json"));
              const respaldo = leerCandidatoJson(
                path.join(dir, "parametrizacion.json.bak")
              );
              for (const cand of [principal, respaldo]) {
                if (!cand) continue;
                const ts =
                  typeof cand.actualizadoEn === "number" ? cand.actualizadoEn : 0;
                if (!mejorConfig || ts > mejorTimestamp) {
                  mejorConfig = cand;
                  mejorTimestamp = ts;
                }
              }
            }

            if (mejorConfig) {
              // Verificar que la ruta física del PDF LDP exista; si se movió de computador,
              // resolver automáticamente contra la copia fomag_permanente.pdf disponible.
              const rutaActual = String(mejorConfig.archivoFomagRuta || "").trim();
              if (!rutaActual || !fs.existsSync(rutaActual)) {
                for (const dir of configDirs) {
                  const candidatoFomag = path.join(dir, "fomag_permanente.pdf");
                  if (fs.existsSync(candidatoFomag)) {
                    mejorConfig.archivoFomagRuta = candidatoFomag;
                    break;
                  }
                }
              }

              // Autorreparar cualquier ubicación desactualizada o faltante
              for (const dir of configDirs) {
                try {
                  escribirJsonAtomico(dir, mejorConfig);
                } catch {
                  // Continuar si algún directorio tiene permisos restringidos
                }
              }

              res.statusCode = 200;
              res.end(JSON.stringify(mejorConfig));
            } else {
              res.statusCode = 200;
              res.end(JSON.stringify({ empty: true }));
            }
          } catch (e) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(e) }));
          }
          return;
        }

        if (req.method === "POST") {
          try {
            const body = await leerBodyJson(req);
            let fomagSavedPath = String(body.archivoFomagRuta || "").trim();
            const rawB64 = body.archivoFomagBase64
              ? String(body.archivoFomagBase64).trim()
              : "";

            // Si viene PDF LDP en Base64 (o archivo físico existente), guardar binario físico
            // en todas las ubicaciones para no depender de límites de memoria ni de rutas temporales
            let bytesFomag: Buffer | null = null;
            if (rawB64) {
              const b64Limpio = rawB64.includes(",") ? rawB64.split(",")[1] : rawB64;
              const buf = Buffer.from(b64Limpio, "base64");
              if (buf.byteLength > 32) {
                bytesFomag = buf;
              }
            } else if (fomagSavedPath && fs.existsSync(fomagSavedPath)) {
              try {
                bytesFomag = fs.readFileSync(fomagSavedPath);
              } catch {
                bytesFomag = null;
              }
            }

            if (bytesFomag) {
              for (const dir of configDirs) {
                try {
                  fs.mkdirSync(dir, { recursive: true });
                  const destinoPdf = path.join(dir, "fomag_permanente.pdf");
                  if (path.resolve(fomagSavedPath || "") !== path.resolve(destinoPdf)) {
                    const tmpPdf = path.join(
                      dir,
                      `fomag_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.tmp`
                    );
                    fs.writeFileSync(tmpPdf, bytesFomag);
                    fs.renameSync(tmpPdf, destinoPdf);
                  }
                  fomagSavedPath = destinoPdf;
                } catch {
                  // Continuar con las demás ubicaciones
                }
              }
            } else if (!fomagSavedPath || !fs.existsSync(fomagSavedPath)) {
              for (const dir of configDirs) {
                const existente = path.join(dir, "fomag_permanente.pdf");
                if (fs.existsSync(existente)) {
                  fomagSavedPath = existente;
                  break;
                }
              }
            }

            // Almacenar JSON liviano y ultrarrápido apuntando al PDF físico permanente
            const paraDisco: Record<string, unknown> = {
              ...body,
              archivoFomagRuta: fomagSavedPath || body.archivoFomagRuta || "",
              archivoFomagBase64: "",
              actualizadoEn:
                typeof body.actualizadoEn === "number" && body.actualizadoEn > 0
                  ? body.actualizadoEn
                  : Date.now(),
            };

            let guardados = 0;
            let ultimaRutaJson = "";
            for (const dir of configDirs) {
              try {
                escribirJsonAtomico(dir, paraDisco);
                ultimaRutaJson = path.join(dir, "parametrizacion.json");
                guardados++;
              } catch {
                // Continuar con las demás rutas de respaldo
              }
            }

            if (guardados === 0) {
              throw new Error("No fue posible escribir la parametrización en disco.");
            }

            res.statusCode = 200;
            res.end(
              JSON.stringify({
                ok: true,
                path: ultimaRutaJson,
                fomagSavedPath: fomagSavedPath || undefined,
              })
            );
          } catch (e) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(e) }));
          }
          return;
        }
      }

      if (url.endsWith("/__cec_fs/pick-folder") && req.method === "POST") {
        // Explorador moderno nativo de Windows 10/11 (IFileOpenDialog + FOS_PICKFOLDERS):
        // idéntico al explorador moderno, devuelve la ruta completa y no muestra avisos de permisos del navegador.
        const csharpPicker = `
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;

[ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
internal class FileOpenDialogRCW { }

[ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IFileOpenDialog {
    [PreserveSig] int Show([In] IntPtr parent);
    void SetFileTypes();
    void SetFileTypeIndex([In] uint iFileType);
    void GetFileTypeIndex(out uint piFileType);
    void Advise();
    void Unadvise();
    void SetOptions([In] uint fos);
    void GetOptions(out uint pfos);
    void SetDefaultFolder(IShellItem psi);
    void SetFolder(IShellItem psi);
    void GetFolder(out IShellItem ppsi);
    void GetCurrentSelection(out IShellItem ppsi);
    void SetFileName([In, MarshalAs(UnmanagedType.LPWStr)] string pszName);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
    void SetTitle([In, MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
    void SetOkButtonLabel([In, MarshalAs(UnmanagedType.LPWStr)] string pszText);
    void SetFileNameLabel([In, MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
    void GetResult(out IShellItem ppsi);
}

[ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IShellItem {
    void BindToHandler();
    void GetParent(out IShellItem ppsi);
    void GetDisplayName([In] uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
    void GetAttributes([In] uint sfgaoMask, out uint psfgaoAttribs);
    void Compare(IShellItem psi, uint hint, out int piOrder);
}

public static class CecModernFolderDialog {
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);

    public static string PickFolder(string title) {
        using (var owner = new Form()) {
            owner.TopMost = true;
            owner.ShowInTaskbar = false;
            owner.Width = 1;
            owner.Height = 1;
            owner.Opacity = 0.01;
            owner.FormBorderStyle = FormBorderStyle.None;
            owner.StartPosition = FormStartPosition.CenterScreen;
            owner.Show();
            SetForegroundWindow(owner.Handle);

            var dlg = (IFileOpenDialog)(new FileOpenDialogRCW());
            try {
                uint opts;
                dlg.GetOptions(out opts);
                // FOS_PICKFOLDERS (0x20) | FOS_FORCEFILESYSTEM (0x40) | FOS_NOCHANGEDIR (0x08)
                dlg.SetOptions(opts | 0x20u | 0x40u | 0x08u);
                if (!string.IsNullOrEmpty(title)) {
                    dlg.SetTitle(title);
                }
                int hr = dlg.Show(owner.Handle);
                if (hr != 0) return "";
                IShellItem item;
                dlg.GetResult(out item);
                if (item == null) return "";
                string selectedPath;
                // SIGDN_FILESYSPATH = 0x80058000
                item.GetDisplayName(0x80058000u, out selectedPath);
                Marshal.ReleaseComObject(item);
                return selectedPath ?? "";
            } finally {
                Marshal.ReleaseComObject(dlg);
                owner.Close();
            }
        }
    }
}
`;

        let customTitle = "Seleccionar carpeta";
        try {
          const reqBody = await leerBodyJson(req);
          if (reqBody.title) customTitle = String(reqBody.title);
        } catch {
          // Usar título por defecto
        }

        const psScript = [
          "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
          "Add-Type -AssemblyName System.Windows.Forms",
          `Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'\n${csharpPicker}\n'@`,
          `$res = [CecModernFolderDialog]::PickFolder('${customTitle.replace(/'/g, "''")}')`,
          "if ($res) { Write-Output $res }",
        ].join("\n");

        execFile(
          "powershell.exe",
          ["-NoProfile", "-WindowStyle", "Hidden", "-Sta", "-Command", psScript],
          (err, stdout) => {
            if (err) {
              res.statusCode = 500;
              res.end(JSON.stringify({ path: null, error: String(err) }));
              return;
            }
            const ruta = stdout.trim();
            res.statusCode = 200;
            res.end(JSON.stringify({ path: ruta || null }));
          }
        );
        return;
      }

      if (url.endsWith("/__cec_fs/scan") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          const rootDir = String(body.rootDir || "").trim();
          if (!rootDir || !fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
            res.statusCode = 400;
            res.end(
              JSON.stringify({
                error: `La carpeta "${rootDir}" no existe o no es un directorio válido.`,
              })
            );
            return;
          }

          const items: Record<string, unknown>[] = [];
          escanearRecursivo(
            rootDir,
            String(body.prefix || "FVS"),
            String(body.nit || ""),
            String(body.mask || "{PREFIJO}_{NIT}_{FACTURA}.pdf"),
            String(body.fomagName || ""),
            Array.isArray(body.allowedPrefixes)
              ? (body.allowedPrefixes as string[])
              : ["FVS", "FEV", "FEV_FC"],
            Array.isArray(body.pdxList) ? (body.pdxList as string[]) : [],
            Array.isArray(body.pdeList) ? (body.pdeList as string[]) : [],
            Array.isArray(body.crcList) ? (body.crcList as string[]) : [],
            Array.isArray(body.opfList) ? (body.opfList as string[]) : [],
            body.xmlMode === "XML_NIT_FC" ? "XML_NIT_FC" : "FC",
            items
          );
          res.statusCode = 200;
          res.end(JSON.stringify({ items }));
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(e) }));
        }
        return;
      }

      if (url.endsWith("/__cec_fs/read-pdfs") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          const folderPath = String(body.folderPath || "");
          const orderedNames = Array.isArray(body.orderedNames)
            ? (body.orderedNames as string[])
            : [];
          const files: { nombre: string; base64: string }[] = [];
          for (const nombre of orderedNames) {
            const fullPath = path.join(folderPath, nombre);
            const bytes = fs.readFileSync(fullPath);
            files.push({ nombre, base64: bytes.toString("base64") });
          }
          res.statusCode = 200;
          res.end(JSON.stringify({ files }));
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(e) }));
        }
        return;
      }

      if (url.endsWith("/__cec_fs/ollama") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          const action = String(body.action || "tags").trim().toLowerCase();
          const baseUrl = String(body.baseUrl || "http://127.0.0.1:11434")
            .trim()
            .replace(/\/+$/, "");

          if (action === "ensure" || action === "setup-status" || action === "pull-model") {
            const targetModel = String(body.model || "qwen2.5:3b").trim();
            if (action === "pull-model") {
              try {
                const pullResp = await fetch(`${baseUrl}/api/pull`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ name: targetModel, stream: false }),
                  signal: AbortSignal.timeout(600000),
                });
                if (!pullResp.ok) {
                  res.statusCode = 200;
                  res.end(
                    JSON.stringify({
                      ok: false,
                      state: "error",
                      message: `No se pudo descargar ${targetModel} (HTTP ${pullResp.status}).`,
                      activeModel: targetModel,
                      models: [],
                    })
                  );
                  return;
                }
              } catch (e) {
                res.statusCode = 200;
                res.end(
                  JSON.stringify({
                    ok: false,
                    state: "error",
                    message: String(e),
                    activeModel: targetModel,
                    models: [],
                  })
                );
                return;
              }
            }
            try {
              const resp = await fetch(`${baseUrl}/api/tags`, {
                method: "GET",
                signal: AbortSignal.timeout(3000),
              });
              if (resp.ok) {
                const data = (await resp.json()) as { models?: { name?: string }[] };
                const models = (data.models || [])
                  .map((m) => String(m.name || "").trim())
                  .filter(Boolean);
                const chosen = models.includes(targetModel)
                  ? targetModel
                  : models[0] || targetModel;
                res.statusCode = 200;
                res.end(
                  JSON.stringify({
                    ok: true,
                    state: models.length > 0 ? "ready" : "needs_model",
                    message:
                      models.length > 0
                        ? `IA local Ollama lista y activa (${chosen}).`
                        : "Ollama está instalado. ¿Deseas configurar la IA local ahora?",
                    activeModel: chosen,
                    models,
                  })
                );
                return;
              }
            } catch {
              // En modo Vite dev solo reportar si Ollama no está corriendo
            }
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                ok: true,
                state: "error",
                message:
                  "Ollama no está activo en 127.0.0.1:11434 (la auto-instalación automática aplica al abrir el .exe).",
                activeModel: targetModel,
                models: [],
              })
            );
            return;
          }

          if (action === "tags") {
            const resp = await fetch(`${baseUrl}/api/tags`, {
              method: "GET",
              signal: AbortSignal.timeout(4000),
            });
            if (!resp.ok) {
              res.statusCode = 200;
              res.end(JSON.stringify({ ok: false, models: [], error: `HTTP ${resp.status}` }));
              return;
            }
            const data = (await resp.json()) as { models?: { name?: string }[] };
            const models = (data.models || [])
              .map((m) => String(m.name || "").trim())
              .filter(Boolean);
            res.statusCode = 200;
            res.end(JSON.stringify({ ok: true, models }));
            return;
          }

          if (action === "generate") {
            const payload: Record<string, unknown> = {
              model: String(body.model || "qwen2.5:3b"),
              prompt: String(body.prompt || ""),
              stream: false,
              format: "json",
              options: { temperature: 0, num_predict: 96 },
            };
            if (Array.isArray(body.images) && body.images.length > 0) {
              payload.images = body.images;
            }
            const resp = await fetch(`${baseUrl}/api/generate`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
              signal: AbortSignal.timeout(25000),
            });
            if (!resp.ok) {
              res.statusCode = 200;
              res.end(JSON.stringify({ ok: false, response: "", error: `HTTP ${resp.status}` }));
              return;
            }
            const data = (await resp.json()) as { response?: string };
            res.statusCode = 200;
            res.end(JSON.stringify({ ok: true, response: String(data.response || "") }));
            return;
          }

          res.statusCode = 400;
          res.end(JSON.stringify({ ok: false, error: "Acción Ollama no soportada" }));
        } catch (e) {
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: false, models: [], response: "", error: String(e) }));
        }
        return;
      }

      if (url.endsWith("/__cec_fs/ocr-image") && req.method === "POST") {
        let tmpPng = "";
        try {
          const body = await leerBodyJson(req);
          const rawB64 = String(body.imageBase64 || "").trim();
          const cleanB64 = rawB64.includes(",") ? rawB64.split(",")[1] : rawB64;
          if (!cleanB64) {
            res.statusCode = 200;
            res.end(JSON.stringify({ ok: true, text: "" }));
            return;
          }
          tmpPng = path.join(
            os.tmpdir(),
            `cec_ocr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`
          );
          fs.writeFileSync(tmpPng, Buffer.from(cleanB64, "base64"));

          const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, $rt) { $t = $asTask.MakeGenericMethod($rt).Invoke($null, @($op)); $t.Wait(); return $t.Result }
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null
[Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime] | Out-Null
$fs = [System.IO.File]::OpenRead('${tmpPng.replace(/'/g, "''")}')
try {
  $ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fs)
  $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $sb = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language('es-ES')))
  if (-not $eng) { $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language('es-MX'))) }
  if (-not $eng) { $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
  if ($eng) {
    $res = Await ($eng.RecognizeAsync($sb)) ([Windows.Media.Ocr.OcrResult])
    Write-Output $res.Text
  }
} finally {
  $fs.Dispose()
}
`;
          const encoded = Buffer.from(psScript, "utf16le").toString("base64");
          const ocrText = await new Promise<string>((resolve) => {
            execFile(
              "powershell.exe",
              ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
              { windowsHide: true, maxBuffer: 4 * 1024 * 1024, timeout: 25000 },
              (_err, stdout) => {
                resolve((stdout || "").trim());
              }
            );
          });

          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, text: ocrText }));
        } catch (e) {
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: false, text: "", error: String(e) }));
        } finally {
          if (tmpPng) {
            try {
              fs.unlinkSync(tmpPng);
            } catch {
              // Ignorar error de limpieza temporal
            }
          }
        }
        return;
      }

      if (url.endsWith("/__cec_fs/write-text-file") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          const folderPath = String(body.folderPath || "").trim();
          const fileName = path.basename(String(body.fileName || "").trim());
          const content = String(body.content ?? "");
          if (!folderPath || !fileName || !fs.existsSync(folderPath)) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false }));
            return;
          }
          const fullPath = path.join(folderPath, fileName);
          const tmpPath = `${fullPath}.tmp`;
          fs.writeFileSync(tmpPath, content, "utf8");
          fs.renameSync(tmpPath, fullPath);
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true }));
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, error: String(e) }));
        }
        return;
      }

      if (url.endsWith("/__cec_fs/write-pdx") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          const folderPath = String(body.folderPath || "");
          const consolidatedPrefix = String(body.consolidatedPrefix || "PDX")
            .trim()
            .toUpperCase();
          const invoiceCode = String(body.invoiceCode || "").trim();
          const outputName = String(body.outputName || "");
          const pdfBase64 = String(body.pdfBase64 || "");
          const sourceNames = Array.isArray(body.sourceNames)
            ? (body.sourceNames as string[])
            : [];
          const keepOriginals = Boolean(body.keepOriginals);

          const bufferSalida = Buffer.from(pdfBase64, "base64");
          if (bufferSalida.byteLength < 64) {
            throw new Error(
              `El archivo ${consolidatedPrefix} generado está vacío o incompleto.`
            );
          }

          // Eliminar el consolidado anterior (PDX o PDE según corresponda) antes de colocar el nuevo
          const rxPrevio = invoiceCode
            ? new RegExp(
                `^${escaparRegex(consolidatedPrefix)}_.*${escaparRegex(invoiceCode)}\\.pdf$`,
                "i"
              )
            : new RegExp(`^${escaparRegex(consolidatedPrefix)}_[^\\\\/]+\\.pdf$`, "i");

          if (fs.existsSync(folderPath)) {
            for (const entry of fs.readdirSync(folderPath, { withFileTypes: true })) {
              if (!entry.isFile()) continue;
              const esMismoObjetivo =
                entry.name.trim().toUpperCase() === outputName.trim().toUpperCase();
              if (esMismoObjetivo || rxPrevio.test(entry.name.trim())) {
                fs.unlinkSync(path.join(folderPath, entry.name));
              }
            }
          }

          const outPath = path.join(folderPath, outputName);
          fs.writeFileSync(outPath, bufferSalida);

          if (!keepOriginals) {
            for (const srcName of sourceNames) {
              if (srcName.trim().toUpperCase() !== outputName.trim().toUpperCase()) {
                const srcPath = path.join(folderPath, srcName);
                if (fs.existsSync(srcPath)) {
                  fs.unlinkSync(srcPath);
                }
              }
            }
          }

          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true }));
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(e) }));
        }
        return;
      }

      if (url.endsWith("/__cec_fs/rename") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          const item = body.item as Record<string, unknown>;
          const origPath = String(item.rutaPdfOriginal || "");
          const targetPath = String(item.rutaPdfNuevo || "");
          const carpeta = String(item.rutaCarpeta || "");

          if (origPath) {
            if (!fs.existsSync(origPath)) {
              res.statusCode = 400;
              res.end(
                JSON.stringify({
                  exitoso: false,
                  mensaje: `No se encontró el archivo original: ${origPath}`,
                })
              );
              return;
            }
            if (origPath.toLowerCase() !== targetPath.toLowerCase()) {
              if (fs.existsSync(targetPath)) {
                fs.unlinkSync(targetPath);
              }
              fs.renameSync(origPath, targetPath);
            } else if (path.basename(origPath) !== path.basename(targetPath)) {
              const tmpPdf = path.join(
                carpeta,
                `__cec_tmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.pdf`
              );
              fs.renameSync(origPath, tmpPdf);
              fs.renameSync(tmpPdf, targetPath);
            }
          }

          let xmlRenombrado = false;
          const xmlRenames = Array.isArray(body.xmlRenames)
            ? (body.xmlRenames as { origName?: string; targetName?: string }[])
            : [];
          if (xmlRenames.length > 0 && carpeta) {
            const paresPendientes = xmlRenames
              .map((xr) => ({
                origName: String(xr.origName || "").trim(),
                targetName: String(xr.targetName || "").trim(),
              }))
              .filter((p) => p.origName && p.targetName && p.origName !== p.targetName);

            for (const p of paresPendientes) {
              const srcXml = path.join(carpeta, p.origName);
              if (!fs.existsSync(srcXml)) {
                throw new Error(`No se encontró el archivo XML original: ${srcXml}`);
              }
            }

            const temporales: { srcXml: string; tmpXml: string; dstXml: string }[] = [];
            try {
              for (let idx = 0; idx < paresPendientes.length; idx++) {
                const p = paresPendientes[idx];
                const srcXml = path.join(carpeta, p.origName);
                const dstXml = path.join(carpeta, p.targetName);
                const tmpXml = path.join(
                  carpeta,
                  `__cec_tmp_xml_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 8)}.xml`
                );
                fs.renameSync(srcXml, tmpXml);
                temporales.push({ srcXml, tmpXml, dstXml });
              }
            } catch (phase1Err) {
              for (const t of temporales) {
                try {
                  if (fs.existsSync(t.tmpXml) && !fs.existsSync(t.srcXml)) {
                    fs.renameSync(t.tmpXml, t.srcXml);
                  }
                } catch {
                  // Mejor esfuerzo en reversión
                }
              }
              throw phase1Err;
            }

            for (const t of temporales) {
              if (fs.existsSync(t.dstXml)) {
                fs.unlinkSync(t.dstXml);
              }
              fs.renameSync(t.tmpXml, t.dstXml);
              xmlRenombrado = true;
            }
          }

          let fomagCopiado = false;
          const fomagActive = Boolean(body.fomagActive);
          const tieneFomag = Boolean(item.tieneFomag);
          const fomagFileName = String(body.fomagFileName || "").trim();
          const fomagSourcePath = String(body.fomagSourcePath || "").trim();
          const fomagBase64 = body.fomagBase64 ? String(body.fomagBase64) : "";

          if (fomagActive && !tieneFomag && fomagFileName && carpeta) {
            const destFomag = path.join(carpeta, fomagFileName);
            if (!fs.existsSync(destFomag)) {
              if (fomagSourcePath && fs.existsSync(fomagSourcePath)) {
                fs.copyFileSync(fomagSourcePath, destFomag);
                fomagCopiado = true;
              } else if (fomagBase64) {
                const rawB64 = fomagBase64.includes(",")
                  ? fomagBase64.split(",")[1]
                  : fomagBase64;
                fs.writeFileSync(destFomag, Buffer.from(rawB64, "base64"));
                fomagCopiado = true;
              } else {
                const fallbackCandidates = [
                  path.join(
                    process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"),
                    "Renombramiento-CEC",
                    "fomag_permanente.pdf"
                  ),
                  path.join(
                    process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"),
                    "Renombramiento-CEC",
                    "fomag_permanente.pdf"
                  ),
                  path.resolve(process.cwd(), ".cec-config", "fomag_permanente.pdf"),
                ];
                const fbFound = fallbackCandidates.find(
                  (p) => fs.existsSync(p) && fs.statSync(p).isFile()
                );
                if (fbFound) {
                  fs.copyFileSync(fbFound, destFomag);
                  fomagCopiado = true;
                }
              }
            }
          }

          res.statusCode = 200;
          res.end(
            JSON.stringify({
              exitoso: true,
              mensaje: `Factura ${item.codigoFactura} renombrada a ${item.nuevoNombrePdf}`,
              fomagCopiado,
              xmlRenombrado,
            })
          );
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ exitoso: false, mensaje: String(e) }));
        }
        return;
      }

      if (url.endsWith("/__cec_fs/copy-folder") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          const sourceDir = String(body.sourceDir || "").trim();
          const targetParentDir = String(body.targetParentDir || "").trim();

          if (!sourceDir || !fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
            res.statusCode = 400;
            res.end(
              JSON.stringify({
                ok: false,
                error: `La carpeta de origen "${sourceDir}" no existe o no es válida.`,
              })
            );
            return;
          }

          if (!targetParentDir) {
            res.statusCode = 400;
            res.end(
              JSON.stringify({
                ok: false,
                error: "Indique la ruta de destino donde se enviará la carpeta.",
              })
            );
            return;
          }

          const resolvedSrc = path.resolve(sourceDir);
          const srcFolderName =
            path.basename(resolvedSrc) ||
            resolvedSrc.replace(/[:\\/]+/g, "_") ||
            "Facturas_Enviadas";
          const resolvedParentDst = path.resolve(targetParentDir);
          const finalDestination = path.join(resolvedParentDst, srcFolderName);

          // Prevenir recursión infinita si el destino está dentro de la misma carpeta de origen
          const relToSrc = path.relative(resolvedSrc, finalDestination);
          if (
            resolvedSrc.toLowerCase() === finalDestination.toLowerCase() ||
            (relToSrc !== "" && !relToSrc.startsWith("..") && !path.isAbsolute(relToSrc))
          ) {
            res.statusCode = 400;
            res.end(
              JSON.stringify({
                ok: false,
                error:
                  "La carpeta de destino no puede ser la misma carpeta de origen ni estar dentro de ella.",
              })
            );
            return;
          }

          await fs.promises.mkdir(resolvedParentDst, { recursive: true });
          await fs.promises.cp(resolvedSrc, finalDestination, {
            recursive: true,
            force: true,
          });

          // Contar carpetas y archivos copiados para confirmación de auditoría
          let filesCopied = 0;
          let foldersCopied = 0;
          const contar = (dir: string) => {
            const entries = fs.readdirSync(dir, { withFileTypes: true });
            for (const e of entries) {
              if (e.isDirectory()) {
                foldersCopied++;
                contar(path.join(dir, e.name));
              } else if (e.isFile()) {
                filesCopied++;
              }
            }
          };
          contar(finalDestination);

          res.statusCode = 200;
          res.end(
            JSON.stringify({
              ok: true,
              destinationPath: finalDestination,
              filesCopied,
              foldersCopied,
            })
          );
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, error: String(e) }));
        }
        return;
      }

      if (url.endsWith("/__cec_fs/write-tree-file") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          const targetParentDir = String(body.targetParentDir || "").trim();
          const rootFolderName = String(body.rootFolderName || "").trim();
          const relativeFilePath = String(body.relativeFilePath || "").trim();
          const fileBase64 = String(body.fileBase64 || "");

          if (!targetParentDir || !rootFolderName || !relativeFilePath) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: "Parámetros incompletos." }));
            return;
          }

          const baseRoot = path.join(path.resolve(targetParentDir), rootFolderName);
          const fullDestFile = path.resolve(baseRoot, relativeFilePath);
          const relCheck = path.relative(baseRoot, fullDestFile);
          if (relCheck.startsWith("..") || path.isAbsolute(relCheck)) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: "Ruta relativa inválida." }));
            return;
          }

          await fs.promises.mkdir(path.dirname(fullDestFile), { recursive: true });
          await fs.promises.writeFile(fullDestFile, Buffer.from(fileBase64, "base64"));
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, destinationRoot: baseRoot }));
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, error: String(e) }));
        }
        return;
      }

      if (url.endsWith("/__cec_fs/read-tree-manifest") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          const sourceDir = String(body.sourceDir || "").trim();
          if (!sourceDir || !fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: "Carpeta de origen no válida." }));
            return;
          }
          const resolvedSrc = path.resolve(sourceDir);
          const rootName = path.basename(resolvedSrc) || "Facturas_Enviadas";
          const dirs: string[] = [];
          const files: string[] = [];

          const recorrer = (actual: string, relBase: string) => {
            for (const entry of fs.readdirSync(actual, { withFileTypes: true })) {
              const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
              if (entry.isDirectory()) {
                dirs.push(rel);
                recorrer(path.join(actual, entry.name), rel);
              } else if (entry.isFile()) {
                files.push(rel);
              }
            }
          };
          recorrer(resolvedSrc, "");

          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, rootName, dirs, files }));
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, error: String(e) }));
        }
        return;
      }

      if (url.endsWith("/__cec_fs/read-tree-file") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          const sourceDir = String(body.sourceDir || "").trim();
          const relativeFilePath = String(body.relativeFilePath || "").trim();
          const resolvedSrc = path.resolve(sourceDir);
          const fullFile = path.resolve(resolvedSrc, relativeFilePath);
          const relCheck = path.relative(resolvedSrc, fullFile);
          if (relCheck.startsWith("..") || path.isAbsolute(relCheck) || !fs.existsSync(fullFile)) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: "Archivo relativo inválido." }));
            return;
          }
          const bytes = await fs.promises.readFile(fullFile);
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, base64: bytes.toString("base64") }));
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, error: String(e) }));
        }
        return;
      }

      if (url.endsWith("/__cec_fs/write-excel-report") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          const rootDir = String(body.rootDir || "").trim();
          const fileName = String(body.fileName || "Reporte_Facturas.xlsx").trim();
          const fallbackFileName = String(
            body.fallbackFileName || `Reporte_Facturas_${Date.now()}.xlsx`
          ).trim();
          const excelBase64 = String(body.excelBase64 || "");

          if (!rootDir || !fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: "Carpeta principal no válida." }));
            return;
          }

          const bufferExcel = Buffer.from(excelBase64, "base64");
          const primaryPath = path.join(path.resolve(rootDir), path.basename(fileName));

          try {
            await fs.promises.writeFile(primaryPath, bufferExcel);
            res.statusCode = 200;
            res.end(JSON.stringify({ ok: true, savedFileName: path.basename(fileName) }));
          } catch {
            // Si el archivo está bloqueado porque Excel lo tiene abierto, guardar copia alterna
            const altPath = path.join(
              path.resolve(rootDir),
              path.basename(fallbackFileName)
            );
            await fs.promises.writeFile(altPath, bufferExcel);
            res.statusCode = 200;
            res.end(
              JSON.stringify({ ok: true, savedFileName: path.basename(fallbackFileName) })
            );
          }
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, error: String(e) }));
        }
        return;
      }

      if (url.endsWith("/__cec_fs/printers") && req.method === "GET") {
        const psPrinters = [
          "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
          "Add-Type -AssemblyName System.Drawing",
          "$def = (New-Object System.Drawing.Printing.PrinterSettings).PrinterName",
          "$list = @([System.Drawing.Printing.PrinterSettings]::InstalledPrinters)",
          "[PSCustomObject]@{ defaultPrinter = $def; printers = $list } | ConvertTo-Json -Compress",
        ].join("; ");

        execFile(
          "powershell.exe",
          ["-NoProfile", "-WindowStyle", "Hidden", "-Command", psPrinters],
          (err, stdout) => {
            if (err) {
              res.statusCode = 500;
              res.end(
                JSON.stringify({ ok: false, printers: [], defaultPrinter: "", error: String(err) })
              );
              return;
            }
            try {
              const parsed = JSON.parse(stdout.trim() || "{}") as {
                defaultPrinter?: string;
                printers?: string[];
              };
              res.statusCode = 200;
              res.end(
                JSON.stringify({
                  ok: true,
                  defaultPrinter: parsed.defaultPrinter || "",
                  printers: Array.isArray(parsed.printers) ? parsed.printers : [],
                })
              );
            } catch (parseErr) {
              res.statusCode = 500;
              res.end(
                JSON.stringify({ ok: false, printers: [], defaultPrinter: "", error: String(parseErr) })
              );
            }
          }
        );
        return;
      }

      if (url.endsWith("/__cec_fs/print-relation") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          const printerName = String(body.printerName || "").trim();
          const copies = Math.min(50, Math.max(1, Number(body.copies) || 1));
          const maxSheetsPerCopy = Number(body.maxSheetsPerCopy) || 0;
          const printToFilePath = body.printToFilePath ? String(body.printToFilePath).trim() : "";

          if (!printerName) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: "Seleccione una impresora." }));
            return;
          }

          const tmpJobDir = path.join(os.tmpdir(), "cec-print-jobs");
          fs.mkdirSync(tmpJobDir, { recursive: true });
          const jobJsonPath = path.join(
            tmpJobDir,
            `print_job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.json`
          );
          const jobPs1Path = jobJsonPath.replace(/\.json$/, ".ps1");

          const payloadImpresion = {
            printerName,
            paperType: String(body.paperType || "CARTA").trim().toUpperCase(),
            orientation: String(body.orientation || "AUTO").trim().toUpperCase(),
            duplex: Boolean(body.duplex),
            copies,
            maxSheetsPerCopy,
            printToFilePath,
            mainFolderName: String(body.mainFolderName || "CARPETA PRINCIPAL"),
            destinationPath: String(body.destinationPath || ""),
            nit: String(body.nit || ""),
            generatedAt: new Date().toLocaleString("es-CO"),
            columns: Array.isArray(body.columns) ? body.columns : [],
          };

          fs.writeFileSync(jobJsonPath, JSON.stringify(payloadImpresion), "utf-8");

          const psPrintScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'

$rawJson = [System.IO.File]::ReadAllText('${jobJsonPath.replace(/'/g, "''")}', [System.Text.Encoding]::UTF8)
$job = $rawJson | ConvertFrom-Json

# Geometria adaptable segun el tipo de hoja seleccionado (unidades en 1/100 de pulgada)
$paperType = ([string]$job.paperType).ToUpper()
$paperLabel = "Carta"
$paperKindTarget = [System.Drawing.Printing.PaperKind]::Letter
$paperW100 = 850
$paperH100 = 1100
$rowsPortrait = 38
$rowsLandscape = 26
$maxColsPortrait = 4
$maxColsLandscape = 8
$marginVal = 36
$scaleFactor = 1.0

switch ($paperType) {
  "OFICIO" {
    $paperLabel = "Oficio"
    $paperKindTarget = [System.Drawing.Printing.PaperKind]::Folio
    $paperW100 = 850; $paperH100 = 1300
    $rowsPortrait = 48; $rowsLandscape = 26
    $maxColsPortrait = 4; $maxColsLandscape = 8
    $marginVal = 36; $scaleFactor = 1.0
  }
  "LEGAL" {
    $paperLabel = "Legal"
    $paperKindTarget = [System.Drawing.Printing.PaperKind]::Legal
    $paperW100 = 850; $paperH100 = 1400
    $rowsPortrait = 52; $rowsLandscape = 26
    $maxColsPortrait = 4; $maxColsLandscape = 8
    $marginVal = 36; $scaleFactor = 1.0
  }
  "A4" {
    $paperLabel = "A4"
    $paperKindTarget = [System.Drawing.Printing.PaperKind]::A4
    $paperW100 = 827; $paperH100 = 1169
    $rowsPortrait = 41; $rowsLandscape = 25
    $maxColsPortrait = 4; $maxColsLandscape = 8
    $marginVal = 35; $scaleFactor = 0.98
  }
  "MEDIA_CARTA" {
    $paperLabel = "Media Carta"
    $paperKindTarget = [System.Drawing.Printing.PaperKind]::Statement
    $paperW100 = 550; $paperH100 = 850
    $rowsPortrait = 25; $rowsLandscape = 16
    $maxColsPortrait = 3; $maxColsLandscape = 5
    $marginVal = 26; $scaleFactor = 0.84
  }
  "TABLOIDE" {
    $paperLabel = "Tabloide"
    $paperKindTarget = [System.Drawing.Printing.PaperKind]::Tabloid
    $paperW100 = 1100; $paperH100 = 1700
    $rowsPortrait = 66; $rowsLandscape = 38
    $maxColsPortrait = 6; $maxColsLandscape = 11
    $marginVal = 40; $scaleFactor = 1.08
  }
}

$rawCols = @($job.columns)
$totalInvoices = 0
foreach ($c in $rawCols) { $totalInvoices += @($c.facturas).Count }

# Si solo hay 1 carpeta con mas facturas de las que caben en una columna, repartir en subcolumnas adaptadas a la hoja
$displayCols = New-Object System.Collections.ArrayList
if ($rawCols.Count -eq 1 -and @($rawCols[0].facturas).Count -gt $rowsPortrait) {
  $allInv = @($rawCols[0].facturas)
  $baseName = [string]$rawCols[0].nombreCarpeta
  $numSub = [Math]::Min($maxColsPortrait, [Math]::Ceiling($allInv.Count / [double]$rowsPortrait))
  $perSub = [int][Math]::Ceiling($allInv.Count / [double]$numSub)
  for ($s = 0; $s -lt $numSub; $s++) {
    $start = $s * $perSub
    if ($start -ge $allInv.Count) { break }
    $take = [Math]::Min($perSub, $allInv.Count - $start)
    $slice = @($allInv[$start..($start + $take - 1)])
    $label = if ($numSub -gt 1) { "$baseName ($($s + 1)/$numSub)" } else { $baseName }
    [void]$displayCols.Add([PSCustomObject]@{ nombreCarpeta = $label; facturas = $slice; totalReal = $slice.Count })
  }
} else {
  foreach ($c in $rawCols) {
    [void]$displayCols.Add([PSCustomObject]@{ nombreCarpeta = [string]$c.nombreCarpeta; facturas = @($c.facturas); totalReal = @($c.facturas).Count })
  }
}

if ($displayCols.Count -eq 0) {
  throw "No hay facturas para imprimir en la relacion."
}

$orientPref = ([string]$job.orientation).ToUpper()
$useLandscape = if ($orientPref -eq "HORIZONTAL") {
  $true
} elseif ($orientPref -eq "VERTICAL") {
  $false
} else {
  ($displayCols.Count -gt $maxColsPortrait)
}

$maxColsPerGroup = if ($useLandscape) { $maxColsLandscape } else { $maxColsPortrait }

$colGroups = New-Object System.Collections.ArrayList
for ($i = 0; $i -lt $displayCols.Count; $i += $maxColsPerGroup) {
  $endIdx = [Math]::Min($i + $maxColsPerGroup - 1, $displayCols.Count - 1)
  [void]$colGroups.Add(@($displayCols[$i..$endIdx]))
}

$rowsPerPage = if ($useLandscape) { $rowsLandscape } else { $rowsPortrait }
$logicalPages = New-Object System.Collections.ArrayList

foreach ($grp in $colGroups) {
  $maxRowsGrp = 1
  foreach ($col in $grp) {
    if (@($col.facturas).Count -gt $maxRowsGrp) { $maxRowsGrp = @($col.facturas).Count }
  }
  $numVerticalPages = [int][Math]::Ceiling($maxRowsGrp / [double]$rowsPerPage)
  for ($vp = 0; $vp -lt $numVerticalPages; $vp++) {
    $rowStart = $vp * $rowsPerPage
    $isLastVertical = ($vp -eq ($numVerticalPages - 1))
    [void]$logicalPages.Add([PSCustomObject]@{
      cols = $grp
      rowStart = $rowStart
      rowCount = $rowsPerPage
      showTotals = $isLastVertical
    })
  }
}

$maxSheets = [int]$job.maxSheetsPerCopy
if ($maxSheets -gt 0 -and $logicalPages.Count -gt $maxSheets) {
  $logicalPages = New-Object System.Collections.ArrayList(@($logicalPages[0..($maxSheets - 1)]))
}

$totalLogicalPages = $logicalPages.Count
$copiesCount = [int]$job.copies
$useDuplex = [bool]$job.duplex
$isPrintToFile = ([string]$job.printToFilePath -ne "")

function Invoke-SingleCopyJob {
  param(
    [int]$copyIndex,
    [int]$totalCopiesCount,
    [array]$pagesToPrint
  )

  $doc = New-Object System.Drawing.Printing.PrintDocument
  $doc.DocumentName = "Relacion_Facturas_$($job.mainFolderName)"
  $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController
  $doc.PrinterSettings.PrinterName = [string]$job.printerName
  $doc.PrinterSettings.Copies = 1

  if (-not $doc.PrinterSettings.IsValid) {
    throw "La impresora seleccionada '$($job.printerName)' no esta disponible."
  }

  # Configurar explicitamente 1 sola cara (Simplex) o Doble cara (Duplex) en el driver (ej. Kyocera)
  if ($doc.PrinterSettings.CanDuplex) {
    if ($useDuplex) {
      $doc.PrinterSettings.Duplex = if ($useLandscape) {
        [System.Drawing.Printing.Duplex]::Horizontal
      } else {
        [System.Drawing.Printing.Duplex]::Vertical
      }
    } else {
      $doc.PrinterSettings.Duplex = [System.Drawing.Printing.Duplex]::Simplex
    }
  }

  if ($isPrintToFile) {
    $doc.PrinterSettings.PrintToFile = $true
    $doc.PrinterSettings.PrintFileName = [string]$job.printToFilePath
  }

  # Seleccionar el PaperSize del driver que coincida con el tipo de hoja elegido
  $selectedPaper = $null
  foreach ($ps in $doc.PrinterSettings.PaperSizes) {
    if ($ps.Kind -eq $paperKindTarget) {
      $selectedPaper = $ps
      break
    }
  }
  if ($null -eq $selectedPaper) {
    foreach ($ps in $doc.PrinterSettings.PaperSizes) {
      if ([Math]::Abs($ps.Width - $paperW100) -le 18 -and [Math]::Abs($ps.Height - $paperH100) -le 25) {
        $selectedPaper = $ps
        break
      }
    }
  }
  if ($null -eq $selectedPaper) {
    $selectedPaper = New-Object System.Drawing.Printing.PaperSize($paperLabel, $paperW100, $paperH100)
  }
  $doc.DefaultPageSettings.PaperSize = $selectedPaper
  $doc.DefaultPageSettings.Landscape = $useLandscape
  $doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins($marginVal, $marginVal, $marginVal, $marginVal)

  $script:currentIdx = 0
  $printQueue = $pagesToPrint

  $doc.add_PrintPage({
    param($sender, $e)
    $g = $e.Graphics
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit

    $item = $printQueue[$script:currentIdx]
    $spec = $item.spec
    $cols = @($spec.cols)

    $pageB = $e.PageBounds
    if ($pageB.Width -le 0 -or $pageB.Height -le 0) {
      $bounds = $e.MarginBounds
    } else {
      $bounds = New-Object System.Drawing.Rectangle($marginVal, $marginVal, ($pageB.Width - 2 * $marginVal), ($pageB.Height - 2 * $marginVal))
    }
    $x0 = [float]$bounds.Left
    $y = [float]$bounds.Top
    $w = [float]$bounds.Width
    $bottomLimit = [float]$bounds.Bottom

    $brushForestDark = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(22, 58, 44))
    $brushForestHeader = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(31, 81, 61))
    $brushMetaBg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(235, 243, 239))
    $brushZebra = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(246, 250, 248))
    $brushTotalBg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(220, 236, 228))
    $brushWhite = [System.Drawing.Brushes]::White
    $brushInk = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(15, 23, 42))
    $brushMuted = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(71, 85, 105))
    $penBorder = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(203, 213, 225), 0.8)
    $penStrong = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(22, 58, 44), 1.2)
    $penSign = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(30, 41, 59), 1.0)

    $colWidthUnit = $w / [float]([Math]::Max(1, $cols.Count))
    $densityScale = if ($colWidthUnit -lt 125) { 0.85 } elseif ($colWidthUnit -lt 160) { 0.92 } else { 1.0 }
    $finalScale = $scaleFactor * $densityScale

    $fontTitle = New-Object System.Drawing.Font("Segoe UI", ([float](11.2 * $scaleFactor)), [System.Drawing.FontStyle]::Bold)
    $fontMeta = New-Object System.Drawing.Font("Segoe UI", ([float](8.0 * $scaleFactor)), [System.Drawing.FontStyle]::Regular)
    $fontColHeader = New-Object System.Drawing.Font("Segoe UI", ([float]([Math]::Max(7.0, 9.0 * $finalScale))), [System.Drawing.FontStyle]::Bold)
    $fontCell = New-Object System.Drawing.Font("Consolas", ([float]([Math]::Max(7.2, 9.0 * $finalScale))), [System.Drawing.FontStyle]::Regular)
    $fontTotal = New-Object System.Drawing.Font("Segoe UI", ([float]([Math]::Max(7.2, 8.5 * $finalScale))), [System.Drawing.FontStyle]::Bold)
    $fontSign = New-Object System.Drawing.Font("Segoe UI", ([float]([Math]::Max(7.5, 8.5 * $scaleFactor))), [System.Drawing.FontStyle]::Bold)
    $fontFooter = New-Object System.Drawing.Font("Segoe UI", ([float](7.5 * $scaleFactor)), [System.Drawing.FontStyle]::Regular)

    $sfLeft = New-Object System.Drawing.StringFormat
    $sfLeft.Alignment = [System.Drawing.StringAlignment]::Near
    $sfLeft.LineAlignment = [System.Drawing.StringAlignment]::Center
    $sfLeft.Trimming = [System.Drawing.StringTrimming]::EllipsisCharacter
    $sfLeft.FormatFlags = [System.Drawing.StringFormatFlags]::NoWrap

    $sfCenter = New-Object System.Drawing.StringFormat
    $sfCenter.Alignment = [System.Drawing.StringAlignment]::Center
    $sfCenter.LineAlignment = [System.Drawing.StringAlignment]::Center
    $sfCenter.Trimming = [System.Drawing.StringTrimming]::EllipsisCharacter

    $sfRight = New-Object System.Drawing.StringFormat
    $sfRight.Alignment = [System.Drawing.StringAlignment]::Far
    $sfRight.LineAlignment = [System.Drawing.StringAlignment]::Center

    # 1. Banner superior adaptado a la hoja
    $bannerH = [float](28.0 * $scaleFactor)
    $rectBanner = New-Object System.Drawing.RectangleF($x0, $y, $w, $bannerH)
    $g.FillRectangle($brushForestDark, $rectBanner)
    $rectBannerText = New-Object System.Drawing.RectangleF(($x0 + 8), $y, ($w - 16), $bannerH)
    $bannerTitle = "RELACI" + [char]0x00D3 + "N DE FACTURAS - " + ([string]$job.mainFolderName).ToUpper()
    $g.DrawString($bannerTitle, $fontTitle, $brushWhite, $rectBannerText, $sfLeft)
    $y += $bannerH

    # 2. Barra de metadatos adaptada
    $metaH = [float](19.0 * $scaleFactor)
    $rectMeta = New-Object System.Drawing.RectangleF($x0, $y, $w, $metaH)
    $g.FillRectangle($brushMetaBg, $rectMeta)
    $g.DrawRectangle($penBorder, $x0, $y, $w, $metaH)
    $sepDot = "  " + [char]0x00B7 + "  "
    $destInfo = if ([string]$job.destinationPath -ne "") { $sepDot + "Enviado a: " + [string]$job.destinationPath } else { "" }
    $metaStr = "NIT: $($job.nit)" + $sepDot + "Total facturas: $totalInvoices" + $sepDot + "Fecha: $($job.generatedAt)" + $destInfo
    $rectMetaText = New-Object System.Drawing.RectangleF(($x0 + 8), $y, ($w - 16), $metaH)
    $g.DrawString($metaStr, $fontMeta, $brushInk, $rectMetaText, $sfLeft)
    $y += ($metaH + (6.0 * $scaleFactor))

    # 3. Encabezados de columnas al 100% del ancho de la hoja elegida
    $colCount = $cols.Count
    $colW = $w / [float]$colCount
    $headerH = [float](26.0 * $scaleFactor)

    for ($c = 0; $c -lt $colCount; $c++) {
      $cx = $x0 + ($c * $colW)
      $rHead = New-Object System.Drawing.RectangleF($cx, $y, $colW, $headerH)
      $g.FillRectangle($brushForestHeader, $rHead)
      $g.DrawRectangle($penBorder, $cx, $y, $colW, $headerH)
      $rHeadPad = New-Object System.Drawing.RectangleF(($cx + 3), ($y + 2), ($colW - 6), ($headerH - 4))
      $g.DrawString([string]$cols[$c].nombreCarpeta, $fontColHeader, $brushWhite, $rHeadPad, $sfCenter)
    }
    $y += $headerH

    # 4. Filas de facturas escaladas dinamicamente al alto disponible de la hoja
    $totBarH = [float](21.0 * $scaleFactor)
    $sigAreaH = [float](62.0 * $scaleFactor)
    $footBarH = [float](18.0 * $scaleFactor)
    $footerReserve = (if ($spec.showTotals) { $totBarH + (8.0 * $scaleFactor) } else { 6.0 * $scaleFactor }) + $sigAreaH + $footBarH
    $availH = $bottomLimit - $y - $footerReserve

    $maxRowsThisPage = 0
    for ($c = 0; $c -lt $colCount; $c++) {
      $rem = @($cols[$c].facturas).Count - [int]$spec.rowStart
      $vis = [Math]::Min([int]$spec.rowCount, [Math]::Max(0, $rem))
      if ($vis -gt $maxRowsThisPage) { $maxRowsThisPage = $vis }
    }
    if ($maxRowsThisPage -lt 1) { $maxRowsThisPage = 1 }

    $maxIdealRowH = [float](20.0 * $scaleFactor)
    $minIdealRowH = [float](12.5 * $scaleFactor)
    $rowH = [Math]::Min($maxIdealRowH, [Math]::Max($minIdealRowH, $availH / [float]$maxRowsThisPage))

    for ($r = 0; $r -lt $maxRowsThisPage; $r++) {
      $ry = $y + ($r * $rowH)
      $bg = if (($r % 2) -eq 0) { $brushWhite } else { $brushZebra }
      $globalRow = [int]$spec.rowStart + $r

      for ($c = 0; $c -lt $colCount; $c++) {
        $cx = $x0 + ($c * $colW)
        $rCell = New-Object System.Drawing.RectangleF($cx, $ry, $colW, $rowH)
        $g.FillRectangle($bg, $rCell)
        $g.DrawRectangle($penBorder, $cx, $ry, $colW, $rowH)

        $arrFac = @($cols[$c].facturas)
        if ($globalRow -lt $arrFac.Count) {
          $g.DrawString([string]$arrFac[$globalRow], $fontCell, $brushInk, $rCell, $sfCenter)
        }
      }
    }
    $y += ($maxRowsThisPage * $rowH)

    # 5. Fila de totales adaptada
    if ($spec.showTotals) {
      for ($c = 0; $c -lt $colCount; $c++) {
        $cx = $x0 + ($c * $colW)
        $rTot = New-Object System.Drawing.RectangleF($cx, $y, $colW, $totBarH)
        $g.FillRectangle($brushTotalBg, $rTot)
        $g.DrawRectangle($penStrong, $cx, $y, $colW, $totBarH)
        $cantCol = [int]$cols[$c].totalReal
        $lblTot = if ($cantCol -eq 1) { "Total: 1 factura" } else { "Total: $cantCol facturas" }
        $g.DrawString($lblTot, $fontTotal, $brushForestDark, $rTot, $sfCenter)
      }
      $y += $totBarH
    }

    # 6. Firmas inferiores (Radicador y Empaquetador) + Pie de pagina
    $footerY = $bottomLimit - $footBarH
    $sigLineW = [float]([Math]::Min((230.0 * $scaleFactor), ($w * 0.36)))
    $sigLeftX = [float]($x0 + (($w * 0.5 - $sigLineW) * 0.5))
    $sigRightX = [float]($x0 + ($w * 0.5) + (($w * 0.5 - $sigLineW) * 0.5))
    $sigLineY = [float]($footerY - (22.0 * $scaleFactor))
    $sigLblH = [float](16.0 * $scaleFactor)

    $g.DrawLine($penSign, $sigLeftX, $sigLineY, ($sigLeftX + $sigLineW), $sigLineY)
    $rectSigL = New-Object System.Drawing.RectangleF(($sigLeftX - 10), ($sigLineY + (3.0 * $scaleFactor)), ($sigLineW + 20), $sigLblH)
    $g.DrawString("FIRMA DEL RADICADOR", $fontSign, $brushInk, $rectSigL, $sfCenter)

    $g.DrawLine($penSign, $sigRightX, $sigLineY, ($sigRightX + $sigLineW), $sigLineY)
    $rectSigR = New-Object System.Drawing.RectangleF(($sigRightX - 10), ($sigLineY + (3.0 * $scaleFactor)), ($sigLineW + 20), $sigLblH)
    $g.DrawString("FIRMA DEL EMPAQUETADOR", $fontSign, $brushInk, $rectSigR, $sfCenter)

    $rectFootL = New-Object System.Drawing.RectangleF($x0, $footerY, ($w * 0.65), $footBarH)
    $rectFootR = New-Object System.Drawing.RectangleF(($x0 + $w * 0.65), $footerY, ($w * 0.35), $footBarH)
    $copyTxt = if ($item.totalCopies -gt 1) { " - Copia $($item.copyNum)/$($item.totalCopies)" } else { "" }
    $orientLbl = if ($useLandscape) { "Horizontal" } else { "Vertical" }
    $footLeft = "Facturaci" + [char]0x00F3 + "n Cl" + [char]0x00ED + "nica CEC - Hoja $paperLabel ($orientLbl)"
    $footRight = "P" + [char]0x00E1 + "gina $($item.pageNum) de $($item.totalPages)$copyTxt"
    $g.DrawString($footLeft, $fontFooter, $brushMuted, $rectFootL, $sfLeft)
    $g.DrawString($footRight, $fontFooter, $brushMuted, $rectFootR, $sfRight)

    $script:currentIdx++
    $e.HasMorePages = ($script:currentIdx -lt $printQueue.Count)
  })

  $doc.Print()
  $doc.Dispose()
}

if ($isPrintToFile) {
  $allPages = New-Object System.Collections.ArrayList
  for ($cp = 1; $cp -le $copiesCount; $cp++) {
    for ($pgIdx = 0; $pgIdx -lt $totalLogicalPages; $pgIdx++) {
      [void]$allPages.Add([PSCustomObject]@{
        spec = $logicalPages[$pgIdx]
        pageNum = $pgIdx + 1
        totalPages = $totalLogicalPages
        copyNum = $cp
        totalCopies = $copiesCount
      })
    }
  }
  Invoke-SingleCopyJob -copyIndex 1 -totalCopiesCount $copiesCount -pagesToPrint @($allPages)
} else {
  # Enviar cada copia como un trabajo independiente + Duplex::Simplex cuando es 1 sola cara
  # evita al 100% que una impresora de oficina imprima la copia 2 al respaldo de la copia 1.
  for ($cp = 1; $cp -le $copiesCount; $cp++) {
    $singleCopyPages = New-Object System.Collections.ArrayList
    for ($pgIdx = 0; $pgIdx -lt $totalLogicalPages; $pgIdx++) {
      [void]$singleCopyPages.Add([PSCustomObject]@{
        spec = $logicalPages[$pgIdx]
        pageNum = $pgIdx + 1
        totalPages = $totalLogicalPages
        copyNum = $cp
        totalCopies = $copiesCount
      })
    }
    Invoke-SingleCopyJob -copyIndex $cp -totalCopiesCount $copiesCount -pagesToPrint @($singleCopyPages)
  }
}

$sheetsPerCopyPhysical = if ($useDuplex) { [int][Math]::Ceiling($totalLogicalPages / 2.0) } else { $totalLogicalPages }
$totalPhysicalSheets = $sheetsPerCopyPhysical * $copiesCount

Write-Output ([PSCustomObject]@{
  ok = $true
  sheetsPerCopy = $sheetsPerCopyPhysical
  totalSheetsPrinted = $totalPhysicalSheets
} | ConvertTo-Json -Compress)
`;

          fs.writeFileSync(jobPs1Path, "\uFEFF" + psPrintScript, "utf-8");

          execFile(
            "powershell.exe",
            [
              "-NoProfile",
              "-WindowStyle",
              "Hidden",
              "-ExecutionPolicy",
              "Bypass",
              "-File",
              jobPs1Path,
            ],
            (err, stdout, stderr) => {
              try {
                if (fs.existsSync(jobJsonPath)) fs.unlinkSync(jobJsonPath);
                if (fs.existsSync(jobPs1Path)) fs.unlinkSync(jobPs1Path);
              } catch {
                // Ignorar limpieza temporal
              }

              if (err) {
                res.statusCode = 500;
                res.end(
                  JSON.stringify({
                    ok: false,
                    error: (stderr || String(err)).trim(),
                  })
                );
                return;
              }

              try {
                const salida = JSON.parse(stdout.trim() || "{}") as {
                  ok?: boolean;
                  sheetsPerCopy?: number;
                  totalSheetsPrinted?: number;
                };
                res.statusCode = 200;
                res.end(
                  JSON.stringify({
                    ok: true,
                    sheetsPerCopy: salida.sheetsPerCopy || 1,
                    totalSheetsPrinted: salida.totalSheetsPrinted || copies,
                  })
                );
              } catch {
                res.statusCode = 200;
                res.end(JSON.stringify({ ok: true, totalSheetsPrinted: copies }));
              }
            }
          );
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, error: String(e) }));
        }
        return;
      }

      if (url.endsWith("/__cec_fs/save-pdf-relation") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          let suggestedName = path.basename(
            String(body.suggestedFileName || "Relacion_Facturas_CEC.pdf").trim()
          );
          if (!suggestedName) suggestedName = "Relacion_Facturas_CEC.pdf";
          if (!suggestedName.toLowerCase().endsWith(".pdf")) suggestedName += ".pdf";

          const defaultDir = String(body.defaultDir || "").trim();
          const rawB64 = String(body.pdfBase64 || "").trim();
          if (!rawB64) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: "El contenido PDF está vacío." }));
            return;
          }

          const cleanB64 = rawB64.includes(",") ? rawB64.split(",")[1] : rawB64;
          const pdfBuffer = Buffer.from(cleanB64, "base64");

          const initDirSafe =
            defaultDir && fs.existsSync(defaultDir) && fs.statSync(defaultDir).isDirectory()
              ? defaultDir.replace(/'/g, "''")
              : "";
          const fileSafe = suggestedName.replace(/'/g, "''");

          const psSaveDialog = [
            "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
            "Add-Type -AssemblyName System.Windows.Forms",
            "[System.Windows.Forms.Application]::EnableVisualStyles()",
            "$topOwner = New-Object System.Windows.Forms.Form",
            "$topOwner.TopMost = $true",
            "$topOwner.ShowInTaskbar = $false",
            "$topOwner.Opacity = 0",
            "$sfd = New-Object System.Windows.Forms.SaveFileDialog",
            "$sfd.Title = 'Guardar relacion de facturas en PDF'",
            "$sfd.Filter = 'Documento PDF (*.pdf)|*.pdf'",
            "$sfd.DefaultExt = 'pdf'",
            "$sfd.AddExtension = $true",
            "$sfd.OverwritePrompt = $true",
            `$sfd.FileName = '${fileSafe}'`,
            initDirSafe ? `$sfd.InitialDirectory = '${initDirSafe}'` : "",
            "$dr = $sfd.ShowDialog($topOwner)",
            "$topOwner.Dispose()",
            "if ($dr -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $sfd.FileName }",
          ]
            .filter(Boolean)
            .join("; ");

          execFile(
            "powershell.exe",
            ["-NoProfile", "-Sta", "-WindowStyle", "Hidden", "-Command", psSaveDialog],
            (err, stdout) => {
              if (err) {
                res.statusCode = 500;
                res.end(JSON.stringify({ ok: false, error: String(err) }));
                return;
              }
              const chosen = (stdout || "").trim();
              if (!chosen) {
                res.statusCode = 200;
                res.end(JSON.stringify({ ok: true, cancelled: true }));
                return;
              }
              try {
                fs.mkdirSync(path.dirname(chosen), { recursive: true });
                fs.writeFileSync(chosen, pdfBuffer);
                res.statusCode = 200;
                res.end(JSON.stringify({ ok: true, cancelled: false, savedPath: chosen }));
              } catch (writeErr) {
                res.statusCode = 500;
                res.end(JSON.stringify({ ok: false, error: String(writeErr) }));
              }
            }
          );
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, error: String(e) }));
        }
        return;
      }

      if (url.endsWith("/__cec_fs/list-folder-files") && req.method === "POST") {
        try {
          const body = await leerBodyJson(req);
          const folderPath = String(body.folderPath || "").trim();
          let files: string[] = [];
          if (folderPath && fs.existsSync(folderPath) && fs.statSync(folderPath).isDirectory()) {
            files = fs
              .readdirSync(folderPath, { withFileTypes: true })
              .filter((d) => d.isFile())
              .map((d) => d.name)
              .sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
          }
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true, files }));
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, files: [], error: String(e) }));
        }
        return;
      }

      next();
    });
  };

  return {
    name: "cec-windows-fs-bridge",
    configureServer(server) {
      registrarMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      registrarMiddleware(server.middlewares);
    },
  };
}
