/**
 * ============================================================================
 * MOTOR NATIVO RUST: TAURI 2 - RENOMBRAMIENTO CLÍNICO CEC Y CONSOLIDACIÓN PDX
 * ============================================================================
 * Escaneo recursivo en subcarpetas identificando estrictamente FCXXXXXX.pdf,
 * ordenamiento jerárquico infinito de soportes PDX, lectura/escritura binaria
 * de PDFs unidos y copia atómica del anexo LDP.
 */

use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::Manager;
use walkdir::WalkDir;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ItemFactura {
    pub id: String,
    #[serde(rename = "codigoFactura")]
    pub codigo_factura: String,
    #[serde(rename = "nombreCarpeta")]
    pub nombre_carpeta: String,
    #[serde(rename = "rutaCarpeta")]
    pub ruta_carpeta: String,
    #[serde(rename = "archivosEnCarpeta", default)]
    pub archivos_en_carpeta: Vec<String>,
    #[serde(rename = "archivoPdfOriginal")]
    pub archivo_pdf_original: String,
    #[serde(rename = "rutaPdfOriginal")]
    pub ruta_pdf_original: String,
    #[serde(rename = "nuevoNombrePdf")]
    pub nuevo_nombre_pdf: String,
    #[serde(rename = "rutaPdfNuevo")]
    pub ruta_pdf_nuevo: String,
    #[serde(rename = "archivosXmlEnCarpeta", default)]
    pub archivos_xml_en_carpeta: Vec<String>,
    #[serde(rename = "archivoXmlOriginal", default)]
    pub archivo_xml_original: String,
    #[serde(rename = "rutaXmlOriginal", default)]
    pub ruta_xml_original: String,
    #[serde(rename = "nuevoNombreXml", default)]
    pub nuevo_nombre_xml: String,
    #[serde(rename = "rutaXmlNuevo", default)]
    pub ruta_xml_nuevo: String,
    #[serde(rename = "xmlRenombrado", default)]
    pub xml_renombrado: bool,
    #[serde(rename = "tieneFomag")]
    pub tiene_fomag: bool,
    #[serde(rename = "fomagCopiado")]
    pub fomag_copiado: bool,
    #[serde(rename = "nombreLdpObjetivo", default)]
    pub nombre_ldp_objetivo: String,
    #[serde(rename = "archivosPdxOrdenados")]
    pub archivos_pdx_ordenados: Vec<String>,
    #[serde(rename = "nombrePdxObjetivo")]
    pub nombre_pdx_objetivo: String,
    #[serde(rename = "tienePdxGenerado")]
    pub tiene_pdx_generado: bool,
    #[serde(rename = "archivoPdxExistente", default)]
    pub archivo_pdx_existente: Option<String>,
    #[serde(rename = "pdxUnido")]
    pub pdx_unido: bool,
    #[serde(rename = "tamanoPdxResultante")]
    pub tamano_pdx_resultante: Option<String>,
    #[serde(rename = "archivosPdeOrdenados")]
    pub archivos_pde_ordenados: Vec<String>,
    #[serde(rename = "nombrePdeObjetivo")]
    pub nombre_pde_objetivo: String,
    #[serde(rename = "tienePdeGenerado")]
    pub tiene_pde_generado: bool,
    #[serde(rename = "archivoPdeExistente", default)]
    pub archivo_pde_existente: Option<String>,
    #[serde(rename = "pdeUnido")]
    pub pde_unido: bool,
    #[serde(rename = "tamanoPdeResultante")]
    pub tamano_pde_resultante: Option<String>,
    #[serde(rename = "archivosCrcOrdenados", default)]
    pub archivos_crc_ordenados: Vec<String>,
    #[serde(rename = "nombreCrcObjetivo", default)]
    pub nombre_crc_objetivo: String,
    #[serde(rename = "tieneCrcGenerado", default)]
    pub tiene_crc_generado: bool,
    #[serde(rename = "archivoCrcExistente", default)]
    pub archivo_crc_existente: Option<String>,
    #[serde(rename = "crcUnido", default)]
    pub crc_unido: bool,
    #[serde(rename = "tamanoCrcResultante", default)]
    pub tamano_crc_resultante: Option<String>,
    #[serde(rename = "archivosOpfOrdenados", default)]
    pub archivos_opf_ordenados: Vec<String>,
    #[serde(rename = "nombreOpfObjetivo", default)]
    pub nombre_opf_objetivo: String,
    #[serde(rename = "tieneOpfGenerado", default)]
    pub tiene_opf_generado: bool,
    #[serde(rename = "archivoOpfExistente", default)]
    pub archivo_opf_existente: Option<String>,
    #[serde(rename = "opfUnido", default)]
    pub opf_unido: bool,
    #[serde(rename = "tamanoOpfResultante", default)]
    pub tamano_opf_resultante: Option<String>,
    pub estado: String,
    #[serde(rename = "mensajeError")]
    pub mensaje_error: Option<String>,
    #[serde(rename = "tamanoLegible")]
    pub tamano_legible: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ParRenombradoXml {
    #[serde(rename = "origName")]
    pub orig_name: String,
    #[serde(rename = "targetName")]
    pub target_name: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct RespuestaRenombramiento {
    pub exitoso: bool,
    pub mensaje: String,
    #[serde(rename = "fomagCopiado")]
    pub fomag_copiado: bool,
    #[serde(rename = "xmlRenombrado")]
    pub xml_renombrado: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ArchivoPdfBase64 {
    pub nombre: String,
    pub base64: String,
}

fn construir_nombre(prefijo: &str, nit: &str, codigo_factura: &str, mascara: &str) -> String {
    let pref = prefijo.trim().to_uppercase();
    let fac = codigo_factura.trim().to_uppercase();
    if pref == "FEV_FC" || pref == "FEV_FCXXXXXX" {
        return format!("FEV_{}.pdf", fac);
    }
    let mut res = mascara
        .replace("{PREFIJO}", &pref)
        .replace("{NIT}", nit.trim())
        .replace("{FACTURA}", &fac);
    if !res.to_lowercase().ends_with(".pdf") {
        res.push_str(".pdf");
    }
    res
}

fn es_caracter_invisible(c: char) -> bool {
    matches!(
        c,
        '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}' | '\u{FEFF}'
    )
}

fn es_guion_unicode(c: char) -> bool {
    matches!(c, '\u{2010}'..='\u{2015}' | '\u{2212}')
}

fn normalizar_clave(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut prev_space = false;
    for c in s.chars() {
        if es_caracter_invisible(c) {
            continue;
        }
        if es_guion_unicode(c) {
            out.push('-');
            prev_space = false;
        } else if c.is_whitespace() {
            if !prev_space && !out.is_empty() {
                out.push(' ');
                prev_space = true;
            }
        } else {
            let mapped = match c {
                'á' | 'Á' => 'a',
                'é' | 'É' => 'e',
                'í' | 'Í' => 'i',
                'ó' | 'Ó' => 'o',
                'ú' | 'Ú' | 'ü' | 'Ü' => 'u',
                'ñ' | 'Ñ' => 'n',
                _ => c.to_ascii_lowercase(),
            };
            out.push(mapped);
            prev_space = false;
        }
    }
    out.trim().to_string()
}

fn normalizar_nombre_pdf_cmp(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut prev_space = false;
    for c in s.chars() {
        if es_caracter_invisible(c) {
            continue;
        }
        if es_guion_unicode(c) {
            out.push('-');
            prev_space = false;
        } else if c.is_whitespace() {
            if !prev_space && !out.is_empty() {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(c);
            prev_space = false;
        }
    }
    let trimmed = out.trim();
    let upper = trimmed.to_uppercase();
    if let Some(stem) = upper.strip_suffix(".PDF") {
        format!("{}.PDF", stem.trim_end())
    } else {
        upper
    }
}

fn interpolar_patron(patron: &str, codigo_factura: &str, nit: &str, prefijo: &str) -> String {
    let mut res = patron.trim().to_string();
    if res.is_empty() {
        return res;
    }
    if !codigo_factura.trim().is_empty() {
        if let Ok(rx_fac) = Regex::new(r"(?i)\{\s*FACTURA\s*\}") {
            res = rx_fac
                .replace_all(&res, codigo_factura.trim().to_uppercase().as_str())
                .to_string();
        }
    }
    if let Ok(rx_nit) = Regex::new(r"(?i)\{\s*NIT\s*\}") {
        res = rx_nit.replace_all(&res, nit.trim()).to_string();
    }
    if !prefijo.trim().is_empty() {
        if let Ok(rx_pref) = Regex::new(r"(?i)\{\s*PREFIJO\s*\}") {
            res = rx_pref
                .replace_all(&res, prefijo.trim().to_uppercase().as_str())
                .to_string();
        }
    }
    res
}

fn obtener_orden_pdx(
    nombre_archivo: &str,
    entrada_param: &str,
    codigo_factura: &str,
    nit: &str,
    prefijo: &str,
) -> Option<i64> {
    let arch_limpio: String = nombre_archivo
        .chars()
        .filter(|&c| !es_caracter_invisible(c))
        .collect();
    let arch = arch_limpio.trim();
    if !arch.to_lowercase().ends_with(".pdf") {
        return None;
    }
    let interpolado = interpolar_patron(entrada_param, codigo_factura, nit, prefijo);
    if let Ok(rx_pend) = Regex::new(r"(?i)\{\s*(?:FACTURA|NIT|PREFIJO)\s*\}") {
        if rx_pend.is_match(&interpolado) {
            return None;
        }
    }

    let sin_ext = normalizar_clave(&arch[..arch.len() - 4]);
    let param_limpio = interpolado.trim();
    let base_raw = if param_limpio.to_lowercase().ends_with(".pdf") {
        &param_limpio[..param_limpio.len() - 4]
    } else {
        param_limpio
    };
    let base = normalizar_clave(base_raw);
    if base.is_empty() {
        return None;
    }
    if sin_ext == base {
        return Some(-1);
    }

    let termina_en_digito = base.chars().last().is_some_and(|c| c.is_ascii_digit());
    let patron = if termina_en_digito {
        format!(r"^{}(?:[\s_-]+(\d+)|\s*\((\d+)\))$", regex::escape(&base))
    } else {
        format!(r"^{}(?:[\s_-]*(\d+)|\s*\((\d+)\))$", regex::escape(&base))
    };
    let rx = Regex::new(&patron).ok()?;
    let caps = rx.captures(&sin_ext)?;
    let digitos = caps.get(1).or_else(|| caps.get(2))?.as_str();
    digitos.parse::<i64>().ok()
}

fn buscar_consolidado_existente(
    nombres: &[String],
    pref: &str,
    objetivo: &str,
    codigo_factura: &str,
    exigir_factura: bool,
) -> Option<String> {
    if let Some(ex) = nombres
        .iter()
        .find(|n| n.trim().eq_ignore_ascii_case(objetivo.trim()))
    {
        return Some(ex.clone());
    }
    let pref_up = format!("{}_", pref.trim().to_uppercase());
    let suf_fac = format!("{}.PDF", codigo_factura.trim().to_uppercase());
    if let Some(por_fac) = nombres.iter().find(|n| {
        let up = n.trim().to_uppercase();
        up.starts_with(&pref_up) && up.ends_with(&suf_fac)
    }) {
        return Some(por_fac.clone());
    }
    if !exigir_factura {
        if let Some(por_pref) = nombres.iter().find(|n| {
            let up = n.trim().to_uppercase();
            up.starts_with(&pref_up) && up.ends_with(".PDF")
        }) {
            return Some(por_pref.clone());
        }
    }
    None
}

fn resolver_archivos_pdx_en_orden(
    nombres: &[String],
    lista_param: &[String],
    excluidos: &[String],
    codigo_factura: &str,
    nit: &str,
    prefijo: &str,
) -> Vec<String> {
    let ex_set: HashSet<String> = excluidos
        .iter()
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.trim().to_uppercase())
        .collect();
    let mut usados: HashSet<String> = HashSet::new();
    let mut resultado: Vec<String> = Vec::new();

    for item_lista in lista_param {
        if item_lista.trim().is_empty() {
            continue;
        }
        let mut grupo: Vec<(String, i64)> = Vec::new();
        for arch in nombres {
            let up = arch.trim().to_uppercase();
            if ex_set.contains(&up)
                || usados.contains(&up)
                || ((up.starts_with("PDX_")
                    || up.starts_with("PDE_")
                    || up.starts_with("CRC_")
                    || up.starts_with("OPF_")
                    || up.starts_with("LDP_"))
                    && up.ends_with(".PDF"))
            {
                continue;
            }
            if let Some(orden) = obtener_orden_pdx(arch, item_lista, codigo_factura, nit, prefijo)
            {
                grupo.push((arch.clone(), orden));
            }
        }
        grupo.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
        for (nombre_real, _) in grupo {
            usados.insert(nombre_real.trim().to_uppercase());
            resultado.push(nombre_real);
        }
    }
    resultado
}

fn resolver_cuatro_grupos(
    nombres: &[String],
    lista_pdx: &[String],
    lista_pde: &[String],
    lista_crc: &[String],
    lista_opf: &[String],
    excluidos_base: &[String],
    codigo_factura: &str,
    nit: &str,
    prefijo: &str,
) -> [Vec<String>; 4] {
    let listas = [lista_pdx, lista_pde, lista_crc, lista_opf];
    let ex_base_set: HashSet<String> = excluidos_base
        .iter()
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.trim().to_uppercase())
        .collect();

    let mut exactos_por_grupo: [HashSet<String>; 4] = [
        HashSet::new(),
        HashSet::new(),
        HashSet::new(),
        HashSet::new(),
    ];

    for (idx, lista) in listas.iter().enumerate() {
        for arch in nombres {
            let up = arch.trim().to_uppercase();
            if ex_base_set.contains(&up)
                || ((up.starts_with("PDX_")
                    || up.starts_with("PDE_")
                    || up.starts_with("CRC_")
                    || up.starts_with("OPF_")
                    || up.starts_with("LDP_"))
                    && up.ends_with(".PDF"))
            {
                continue;
            }
            for item_lista in *lista {
                if item_lista.trim().is_empty() {
                    continue;
                }
                if obtener_orden_pdx(arch, item_lista, codigo_factura, nit, prefijo) == Some(-1) {
                    exactos_por_grupo[idx].insert(up.clone());
                    break;
                }
            }
        }
    }

    let mut ya_tomados: Vec<String> = Vec::new();
    let mut salidas: [Vec<String>; 4] = [Vec::new(), Vec::new(), Vec::new(), Vec::new()];
    for i in 0..4 {
        let mut ex_grupo: Vec<String> = excluidos_base.to_vec();
        ex_grupo.extend(ya_tomados.clone());
        for j in (i + 1)..4 {
            for up in &exactos_por_grupo[j] {
                if !exactos_por_grupo[i].contains(up) {
                    ex_grupo.push(up.clone());
                }
            }
        }
        let res = resolver_archivos_pdx_en_orden(
            nombres,
            listas[i],
            &ex_grupo,
            codigo_factura,
            nit,
            prefijo,
        );
        ya_tomados.extend(res.clone());
        salidas[i] = res;
    }
    salidas
}

fn extraer_codigo_de_xml(nombre: &str) -> Option<String> {
    let limpio = nombre.trim();
    if !limpio.to_lowercase().ends_with(".xml") {
        return None;
    }
    let sin_ext = &limpio[..limpio.len() - 4];
    if let Ok(rx_exact) = Regex::new(r"(?i)^FC\d+$") {
        if rx_exact.is_match(sin_ext) {
            return Some(sin_ext.to_uppercase());
        }
    }
    if let Ok(rx_tok) = Regex::new(r"(?i)(?:^|[^A-Z0-9])(FC\d+)(?:$|[^A-Z0-9])") {
        if let Some(caps) = rx_tok.captures(sin_ext) {
            return Some(caps[1].to_uppercase());
        }
    }
    None
}

fn codificar_base64(bytes: &[u8]) -> String {
    const TABLA: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLA[((n >> 18) & 63) as usize] as char);
        out.push(TABLA[((n >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLA[((n >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLA[(n & 63) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn decodificar_base64(input: &str) -> Option<Vec<u8>> {
    let limpio = input.split(',').next_back().unwrap_or(input).trim();
    const TABLA: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut lut = [255u8; 256];
    for (i, &c) in TABLA.iter().enumerate() {
        lut[c as usize] = i as u8;
    }

    let mut salida = Vec::with_capacity(limpio.len() * 3 / 4);
    let mut buffer = 0u32;
    let mut bits = 0u8;

    for b in limpio.bytes() {
        if b == b'=' {
            break;
        }
        if b.is_ascii_whitespace() {
            continue;
        }
        let val = lut[b as usize];
        if val == 255 {
            return None;
        }
        buffer = (buffer << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            salida.push(((buffer >> bits) & 0xFF) as u8);
        }
    }
    Some(salida)
}

fn construir_nombre_xml(modo_xml: &str, nit: &str, codigo_factura: &str, idx_extra: usize) -> String {
    let base = if modo_xml.eq_ignore_ascii_case("XML_NIT_FC") {
        format!("XML_{}_{}", nit.trim(), codigo_factura.trim().to_uppercase())
    } else {
        codigo_factura.trim().to_uppercase()
    };
    if idx_extra > 0 {
        format!("{}_{}.xml", base, idx_extra + 1)
    } else {
        format!("{}.xml", base)
    }
}

fn planificar_xml_carpeta(
    archivos_xml: &[String],
    modo_xml: &str,
    nit: &str,
    codigo_factura: &str,
) -> Vec<(String, String)> {
    let mut limpios: Vec<String> = archivos_xml
        .iter()
        .filter(|n| n.trim().to_lowercase().ends_with(".xml"))
        .cloned()
        .collect();
    if limpios.is_empty() {
        return Vec::new();
    }
    let principal = construir_nombre_xml(modo_xml, nit, codigo_factura, 0);
    limpios.sort_by(|a, b| {
        let a_p = if a.trim().eq_ignore_ascii_case(&principal) { 0 } else { 1 };
        let b_p = if b.trim().eq_ignore_ascii_case(&principal) { 0 } else { 1 };
        a_p.cmp(&b_p).then_with(|| a.cmp(b))
    });
    limpios
        .into_iter()
        .enumerate()
        .map(|(idx, origen)| (origen, construir_nombre_xml(modo_xml, nit, codigo_factura, idx)))
        .collect()
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn scan_invoices(
    root_dir: String,
    prefix: String,
    nit: String,
    mask: String,
    fomag_name: String,
    allowed_prefixes: Option<Vec<String>>,
    pdx_list: Option<Vec<String>>,
    pde_list: Option<Vec<String>>,
    crc_list: Option<Vec<String>>,
    opf_list: Option<Vec<String>>,
    xml_mode: Option<String>,
) -> Result<Vec<ItemFactura>, String> {
    let root_path = Path::new(&root_dir);
    if !root_path.exists() || !root_path.is_dir() {
        return Err("La ruta especificada no existe o no es un directorio válido.".to_string());
    }

    let regex_folder_fc = Regex::new(r"(?i)(?:^|[\s_-])(FC\d+)(?:$|[\s_-])")
        .map_err(|e| format!("Error en expresión regular: {}", e))?;
    let regex_exact_pdf = Regex::new(r"(?i)^(?:FEV_)?(FC\d+)\.pdf$")
        .map_err(|e| format!("Error en expresión regular PDF: {}", e))?;

    let mut prefijos = vec!["FVS".to_string(), "FEV".to_string(), "FEV_FC".to_string()];
    if let Some(extra) = allowed_prefixes {
        for p in extra {
            if !prefijos.iter().any(|x| x.eq_ignore_ascii_case(&p)) {
                prefijos.push(p);
            }
        }
    }
    let lista_pdx = pdx_list.unwrap_or_default();
    let lista_pde = pde_list.unwrap_or_default();
    let lista_crc = crc_list.unwrap_or_default();
    let lista_opf = opf_list.unwrap_or_default();
    let modo_xml = xml_mode.unwrap_or_else(|| "FC".to_string());

    let mut resultados: Vec<ItemFactura> = Vec::new();

    for entry in WalkDir::new(root_path)
        .min_depth(0)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }

        let folder_name = match path.file_name() {
            Some(name) => name.to_string_lossy().to_string(),
            None => root_dir.clone(),
        };

        let mut archivos_en_carpeta: Vec<(String, PathBuf)> = Vec::new();

        if let Ok(entries) = fs::read_dir(path) {
            for f in entries.filter_map(|e| e.ok()) {
                let f_path = f.path();
                if f_path.is_file() {
                    let f_name = f.file_name().to_string_lossy().to_string();
                    archivos_en_carpeta.push((f_name, f_path));
                }
            }
        }

        let solo_nombres: Vec<String> = archivos_en_carpeta
            .iter()
            .map(|(n, _)| n.clone())
            .collect();

        if let Some(captures) = regex_folder_fc.captures(&folder_name) {
            let codigo_factura = captures[1].to_uppercase();
            let nombre_ldp_objetivo = format!("LDP_{}_{}.pdf", nit.trim(), codigo_factura);
            let tiene_fomag = solo_nombres
                .iter()
                .any(|n| n.trim().eq_ignore_ascii_case(&nombre_ldp_objetivo));
            let nombre_exacto_esperado = format!("{}.pdf", codigo_factura);
            let exacto_cmp = normalizar_nombre_pdf_cmp(&nombre_exacto_esperado);

            let mut encontrado = archivos_en_carpeta
                .iter()
                .find(|(n, _)| normalizar_nombre_pdf_cmp(n) == exacto_cmp)
                .cloned();

            let mut todas_listas: Vec<String> = Vec::new();
            todas_listas.extend(lista_pdx.clone());
            todas_listas.extend(lista_pde.clone());
            todas_listas.extend(lista_crc.clone());
            todas_listas.extend(lista_opf.clone());

            let reservados_soportes: HashSet<String> = resolver_archivos_pdx_en_orden(
                &solo_nombres,
                &todas_listas,
                &[
                    nombre_exacto_esperado.clone(),
                    nombre_ldp_objetivo.clone(),
                    fomag_name.clone(),
                ],
                &codigo_factura,
                &nit,
                &prefix,
            )
            .into_iter()
            .map(|s| s.trim().to_uppercase())
            .collect();

            if encontrado.is_none() {
                let mut orden_prefijos = vec![prefix.clone()];
                for p in &prefijos {
                    if !orden_prefijos.iter().any(|x| x.eq_ignore_ascii_case(p)) {
                        orden_prefijos.push(p.clone());
                    }
                }

                for p in &orden_prefijos {
                    let cand = normalizar_nombre_pdf_cmp(&construir_nombre(p, &nit, &codigo_factura, &mask));
                    let es_base = p.trim().eq_ignore_ascii_case(&prefix)
                        || p.trim().eq_ignore_ascii_case("FVS")
                        || p.trim().eq_ignore_ascii_case("FEV")
                        || p.trim().eq_ignore_ascii_case("FEV_FC");

                    if let Some(hallado) = archivos_en_carpeta.iter().find(|(n, _)| {
                        let up = n.trim().to_uppercase();
                        if normalizar_nombre_pdf_cmp(n) != cand {
                            return false;
                        }
                        if !es_base && reservados_soportes.contains(&up) {
                            return false;
                        }
                        true
                    }) {
                        encontrado = Some(hallado.clone());
                        break;
                    }
                }
            }

            let nuevo_nombre = construir_nombre(&prefix, &nit, &codigo_factura, &mask);
            let nombre_pdx_objetivo = format!("PDX_{}_{}.pdf", nit.trim(), codigo_factura);
            let nombre_pde_objetivo = format!("PDE_{}_{}.pdf", nit.trim(), codigo_factura);
            let nombre_crc_objetivo = format!("CRC_{}_{}.pdf", nit.trim(), codigo_factura);
            let nombre_opf_objetivo = format!("OPF_{}_{}.pdf", nit.trim(), codigo_factura);
            let archivo_pdx_existente = buscar_consolidado_existente(
                &solo_nombres,
                "PDX",
                &nombre_pdx_objetivo,
                &codigo_factura,
                false,
            );
            let archivo_pde_existente = buscar_consolidado_existente(
                &solo_nombres,
                "PDE",
                &nombre_pde_objetivo,
                &codigo_factura,
                false,
            );
            let archivo_crc_existente = buscar_consolidado_existente(
                &solo_nombres,
                "CRC",
                &nombre_crc_objetivo,
                &codigo_factura,
                false,
            );
            let archivo_opf_existente = buscar_consolidado_existente(
                &solo_nombres,
                "OPF",
                &nombre_opf_objetivo,
                &codigo_factura,
                false,
            );
            let tiene_pdx_generado = archivo_pdx_existente.is_some();
            let tiene_pde_generado = archivo_pde_existente.is_some();
            let tiene_crc_generado = archivo_crc_existente.is_some();
            let tiene_opf_generado = archivo_opf_existente.is_some();

            let orig_name_ref = encontrado
                .as_ref()
                .map(|(n, _)| n.clone())
                .unwrap_or_default();

            let excluidos_base = vec![
                orig_name_ref.clone(),
                nuevo_nombre.clone(),
                nombre_pdx_objetivo.clone(),
                nombre_pde_objetivo.clone(),
                nombre_crc_objetivo.clone(),
                nombre_opf_objetivo.clone(),
                archivo_pdx_existente.clone().unwrap_or_default(),
                archivo_pde_existente.clone().unwrap_or_default(),
                archivo_crc_existente.clone().unwrap_or_default(),
                archivo_opf_existente.clone().unwrap_or_default(),
                nombre_ldp_objetivo.clone(),
                fomag_name.clone(),
            ];
            let [archivos_pdx_ordenados, archivos_pde_ordenados, archivos_crc_ordenados, archivos_opf_ordenados] =
                resolver_cuatro_grupos(
                    &solo_nombres,
                    &lista_pdx,
                    &lista_pde,
                    &lista_crc,
                    &lista_opf,
                    &excluidos_base,
                    &codigo_factura,
                    &nit,
                    &prefix,
                );

            let archivos_xml_en_carpeta: Vec<String> = solo_nombres
                .iter()
                .filter(|n| n.trim().to_lowercase().ends_with(".xml"))
                .cloned()
                .collect();
            let plan_xml = planificar_xml_carpeta(
                &archivos_xml_en_carpeta,
                &modo_xml,
                &nit,
                &codigo_factura,
            );
            let par_xml_principal = plan_xml.first().cloned();
            let xml_pend = plan_xml.iter().any(|(o, d)| o.trim() != d.trim());

            if encontrado.is_some()
                || !archivos_xml_en_carpeta.is_empty()
                || !archivos_pdx_ordenados.is_empty()
                || !archivos_pde_ordenados.is_empty()
                || !archivos_crc_ordenados.is_empty()
                || !archivos_opf_ordenados.is_empty()
                || tiene_pdx_generado
                || tiene_pde_generado
                || tiene_crc_generado
                || tiene_opf_generado
                || tiene_fomag
            {
                let (archivo_orig, ruta_orig_str, ruta_nuevo_str, tamano_legible, factura_pend) =
                    if let Some((a_orig, r_orig)) = encontrado {
                        let r_nuevo = path.join(&nuevo_nombre);
                        let pend = !a_orig.trim().eq_ignore_ascii_case(&nuevo_nombre);
                        let tam = fs::metadata(&r_orig)
                            .map(|m| format!("{:.1} KB", (m.len() as f64) / 1024.0))
                            .unwrap_or_else(|_| "N/A".to_string());
                        (
                            a_orig,
                            r_orig.to_string_lossy().to_string(),
                            r_nuevo.to_string_lossy().to_string(),
                            tam,
                            pend,
                        )
                    } else {
                        (
                            String::new(),
                            String::new(),
                            String::new(),
                            if !archivos_xml_en_carpeta.is_empty() {
                                "XML".to_string()
                            } else {
                                "SOPORTES".to_string()
                            },
                            false,
                        )
                    };

                let (xml_orig, ruta_xml_orig, xml_nuevo, ruta_xml_nuevo) =
                    if let Some((o, d)) = &par_xml_principal {
                        (
                            o.clone(),
                            path.join(o).to_string_lossy().to_string(),
                            d.clone(),
                            path.join(d).to_string_lossy().to_string(),
                        )
                    } else {
                        (String::new(), String::new(), String::new(), String::new())
                    };

                resultados.push(ItemFactura {
                    id: format!("fc-{}-{}", path.to_string_lossy(), codigo_factura),
                    codigo_factura,
                    nombre_carpeta: folder_name,
                    ruta_carpeta: path.to_string_lossy().to_string(),
                    archivos_en_carpeta: solo_nombres.clone(),
                    archivo_pdf_original: archivo_orig.clone(),
                    ruta_pdf_original: ruta_orig_str,
                    nuevo_nombre_pdf: if !archivo_orig.is_empty() {
                        nuevo_nombre
                    } else if !xml_nuevo.is_empty() {
                        xml_nuevo.clone()
                    } else if !archivos_pdx_ordenados.is_empty() {
                        nombre_pdx_objetivo.clone()
                    } else if !archivos_pde_ordenados.is_empty() {
                        nombre_pde_objetivo.clone()
                    } else if !archivos_crc_ordenados.is_empty() {
                        nombre_crc_objetivo.clone()
                    } else {
                        nombre_opf_objetivo.clone()
                    },
                    ruta_pdf_nuevo: ruta_nuevo_str,
                    archivos_xml_en_carpeta,
                    archivo_xml_original: xml_orig,
                    ruta_xml_original: ruta_xml_orig,
                    nuevo_nombre_xml: xml_nuevo,
                    ruta_xml_nuevo,
                    xml_renombrado: false,
                    tiene_fomag,
                    fomag_copiado: false,
                    nombre_ldp_objetivo,
                    archivos_pdx_ordenados,
                    nombre_pdx_objetivo,
                    tiene_pdx_generado,
                    archivo_pdx_existente,
                    pdx_unido: false,
                    tamano_pdx_resultante: None,
                    archivos_pde_ordenados,
                    nombre_pde_objetivo,
                    tiene_pde_generado,
                    archivo_pde_existente,
                    pde_unido: false,
                    tamano_pde_resultante: None,
                    archivos_crc_ordenados,
                    nombre_crc_objetivo,
                    tiene_crc_generado,
                    archivo_crc_existente,
                    crc_unido: false,
                    tamano_crc_resultante: None,
                    archivos_opf_ordenados,
                    nombre_opf_objetivo,
                    tiene_opf_generado,
                    archivo_opf_existente,
                    opf_unido: false,
                    tamano_opf_resultante: None,
                    estado: if factura_pend || xml_pend {
                        "PENDIENTE".to_string()
                    } else {
                        "OMITIDO".to_string()
                    },
                    mensaje_error: None,
                    tamano_legible: Some(tamano_legible),
                });
            }
        } else {
            let rx_tiene_factura = Regex::new(r"(?i)\{\s*FACTURA\s*\}").ok();
            let pdx_con_fac: Vec<String> = lista_pdx
                .iter()
                .filter(|s| {
                    rx_tiene_factura
                        .as_ref()
                        .is_some_and(|rx| rx.is_match(s))
                })
                .cloned()
                .collect();
            let pde_con_fac: Vec<String> = lista_pde
                .iter()
                .filter(|s| {
                    rx_tiene_factura
                        .as_ref()
                        .is_some_and(|rx| rx.is_match(s))
                })
                .cloned()
                .collect();
            let crc_con_fac: Vec<String> = lista_crc
                .iter()
                .filter(|s| {
                    rx_tiene_factura
                        .as_ref()
                        .is_some_and(|rx| rx.is_match(s))
                })
                .cloned()
                .collect();
            let opf_con_fac: Vec<String> = lista_opf
                .iter()
                .filter(|s| {
                    rx_tiene_factura
                        .as_ref()
                        .is_some_and(|rx| rx.is_match(s))
                })
                .cloned()
                .collect();

            let mut xml_por_codigo: HashMap<String, Vec<String>> = HashMap::new();
            for n in &solo_nombres {
                if let Some(cod_xml) = extraer_codigo_de_xml(n) {
                    xml_por_codigo.entry(cod_xml).or_default().push(n.clone());
                }
            }

            for (f_name, f_path) in &archivos_en_carpeta {
                let cmp_pdf = normalizar_nombre_pdf_cmp(f_name);
                if let Some(caps) = regex_exact_pdf.captures(&cmp_pdf) {
                    let codigo_factura = caps[1].to_uppercase();
                    let nuevo_nombre = construir_nombre(&prefix, &nit, &codigo_factura, &mask);
                    let nombre_pdx_objetivo = format!("PDX_{}_{}.pdf", nit.trim(), codigo_factura);
                    let nombre_pde_objetivo = format!("PDE_{}_{}.pdf", nit.trim(), codigo_factura);
                    let nombre_crc_objetivo = format!("CRC_{}_{}.pdf", nit.trim(), codigo_factura);
                    let nombre_opf_objetivo = format!("OPF_{}_{}.pdf", nit.trim(), codigo_factura);
                    let nombre_ldp_fac = format!("LDP_{}_{}.pdf", nit.trim(), codigo_factura);
                    let tiene_fomag_fac = solo_nombres
                        .iter()
                        .any(|n| n.trim().eq_ignore_ascii_case(&nombre_ldp_fac));
                    let ruta_nuevo = path.join(&nuevo_nombre);
                    let ya_renombrado = f_name.trim().eq_ignore_ascii_case(&nuevo_nombre);

                    let xml_asociados = xml_por_codigo.remove(&codigo_factura).unwrap_or_default();
                    let plan_xml = planificar_xml_carpeta(
                        &xml_asociados,
                        &modo_xml,
                        &nit,
                        &codigo_factura,
                    );
                    let par_xml_principal = plan_xml.first().cloned();
                    let xml_pend = plan_xml.iter().any(|(o, d)| o.trim() != d.trim());
                    let (xml_orig, ruta_xml_orig, xml_nuevo, ruta_xml_nuevo) =
                        if let Some((o, d)) = &par_xml_principal {
                            (
                                o.clone(),
                                path.join(o).to_string_lossy().to_string(),
                                d.clone(),
                                path.join(d).to_string_lossy().to_string(),
                            )
                        } else {
                            (String::new(), String::new(), String::new(), String::new())
                        };

                    let tamano_legible = fs::metadata(f_path)
                        .map(|m| format!("{:.1} KB", (m.len() as f64) / 1024.0))
                        .unwrap_or_else(|_| "N/A".to_string());

                    let arch_pdx_ex = buscar_consolidado_existente(
                        &solo_nombres,
                        "PDX",
                        &nombre_pdx_objetivo,
                        &codigo_factura,
                        true,
                    );
                    let arch_pde_ex = buscar_consolidado_existente(
                        &solo_nombres,
                        "PDE",
                        &nombre_pde_objetivo,
                        &codigo_factura,
                        true,
                    );
                    let arch_crc_ex = buscar_consolidado_existente(
                        &solo_nombres,
                        "CRC",
                        &nombre_crc_objetivo,
                        &codigo_factura,
                        true,
                    );
                    let arch_opf_ex = buscar_consolidado_existente(
                        &solo_nombres,
                        "OPF",
                        &nombre_opf_objetivo,
                        &codigo_factura,
                        true,
                    );

                    let excluidos_plano = vec![
                        f_name.clone(),
                        nuevo_nombre.clone(),
                        nombre_pdx_objetivo.clone(),
                        nombre_pde_objetivo.clone(),
                        nombre_crc_objetivo.clone(),
                        nombre_opf_objetivo.clone(),
                        arch_pdx_ex.clone().unwrap_or_default(),
                        arch_pde_ex.clone().unwrap_or_default(),
                        arch_crc_ex.clone().unwrap_or_default(),
                        arch_opf_ex.clone().unwrap_or_default(),
                        nombre_ldp_fac.clone(),
                        fomag_name.clone(),
                    ];
                    let [archivos_pdx_ordenados, archivos_pde_ordenados, archivos_crc_ordenados, archivos_opf_ordenados] =
                        resolver_cuatro_grupos(
                            &solo_nombres,
                            &pdx_con_fac,
                            &pde_con_fac,
                            &crc_con_fac,
                            &opf_con_fac,
                            &excluidos_plano,
                            &codigo_factura,
                            &nit,
                            &prefix,
                        );

                    resultados.push(ItemFactura {
                        id: format!("fc-{}-{}", path.to_string_lossy(), f_name),
                        codigo_factura,
                        nombre_carpeta: folder_name.clone(),
                        ruta_carpeta: path.to_string_lossy().to_string(),
                        archivos_en_carpeta: solo_nombres.clone(),
                        archivo_pdf_original: f_name.clone(),
                        ruta_pdf_original: f_path.to_string_lossy().to_string(),
                        nuevo_nombre_pdf: nuevo_nombre,
                        ruta_pdf_nuevo: ruta_nuevo.to_string_lossy().to_string(),
                        archivos_xml_en_carpeta: xml_asociados,
                        archivo_xml_original: xml_orig,
                        ruta_xml_original: ruta_xml_orig,
                        nuevo_nombre_xml: xml_nuevo,
                        ruta_xml_nuevo,
                        xml_renombrado: false,
                        tiene_fomag: tiene_fomag_fac,
                        fomag_copiado: false,
                        nombre_ldp_objetivo: nombre_ldp_fac,
                        archivos_pdx_ordenados,
                        nombre_pdx_objetivo: nombre_pdx_objetivo.clone(),
                        tiene_pdx_generado: arch_pdx_ex.is_some(),
                        archivo_pdx_existente: arch_pdx_ex,
                        pdx_unido: false,
                        tamano_pdx_resultante: None,
                        archivos_pde_ordenados,
                        nombre_pde_objetivo: nombre_pde_objetivo.clone(),
                        tiene_pde_generado: arch_pde_ex.is_some(),
                        archivo_pde_existente: arch_pde_ex,
                        pde_unido: false,
                        tamano_pde_resultante: None,
                        archivos_crc_ordenados,
                        nombre_crc_objetivo: nombre_crc_objetivo.clone(),
                        tiene_crc_generado: arch_crc_ex.is_some(),
                        archivo_crc_existente: arch_crc_ex,
                        crc_unido: false,
                        tamano_crc_resultante: None,
                        archivos_opf_ordenados,
                        nombre_opf_objetivo: nombre_opf_objetivo.clone(),
                        tiene_opf_generado: arch_opf_ex.is_some(),
                        archivo_opf_existente: arch_opf_ex,
                        opf_unido: false,
                        tamano_opf_resultante: None,
                        estado: if !ya_renombrado || xml_pend {
                            "PENDIENTE".to_string()
                        } else {
                            "OMITIDO".to_string()
                        },
                        mensaje_error: None,
                        tamano_legible: Some(tamano_legible),
                    });
                }
            }

            for (codigo_xml, xml_sueltos) in xml_por_codigo {
                let plan_xml = planificar_xml_carpeta(&xml_sueltos, &modo_xml, &nit, &codigo_xml);
                let Some((orig_x, dest_x)) = plan_xml.first().cloned() else {
                    continue;
                };
                let xml_pend = plan_xml.iter().any(|(o, d)| o.trim() != d.trim());
                let nombre_ldp_xml = format!("LDP_{}_{}.pdf", nit.trim(), codigo_xml);
                let tiene_fomag_xml = solo_nombres
                    .iter()
                    .any(|n| n.trim().eq_ignore_ascii_case(&nombre_ldp_xml));
                let ruta_xml_orig = path.join(&orig_x);
                let tamano_xml = fs::metadata(&ruta_xml_orig)
                    .map(|m| format!("{:.1} KB", (m.len() as f64) / 1024.0))
                    .unwrap_or_else(|_| "XML".to_string());

                resultados.push(ItemFactura {
                    id: format!("fc-{}-xml-{}", path.to_string_lossy(), codigo_xml),
                    codigo_factura: codigo_xml.clone(),
                    nombre_carpeta: folder_name.clone(),
                    ruta_carpeta: path.to_string_lossy().to_string(),
                    archivos_en_carpeta: solo_nombres.clone(),
                    archivo_pdf_original: String::new(),
                    ruta_pdf_original: String::new(),
                    nuevo_nombre_pdf: dest_x.clone(),
                    ruta_pdf_nuevo: String::new(),
                    archivos_xml_en_carpeta: xml_sueltos,
                    archivo_xml_original: orig_x,
                    ruta_xml_original: ruta_xml_orig.to_string_lossy().to_string(),
                    nuevo_nombre_xml: dest_x.clone(),
                    ruta_xml_nuevo: path.join(&dest_x).to_string_lossy().to_string(),
                    xml_renombrado: false,
                    tiene_fomag: tiene_fomag_xml,
                    fomag_copiado: false,
                    nombre_ldp_objetivo: nombre_ldp_xml,
                    archivos_pdx_ordenados: Vec::new(),
                    nombre_pdx_objetivo: format!("PDX_{}_{}.pdf", nit.trim(), codigo_xml),
                    tiene_pdx_generado: false,
                    archivo_pdx_existente: None,
                    pdx_unido: false,
                    tamano_pdx_resultante: None,
                    archivos_pde_ordenados: Vec::new(),
                    nombre_pde_objetivo: format!("PDE_{}_{}.pdf", nit.trim(), codigo_xml),
                    tiene_pde_generado: false,
                    archivo_pde_existente: None,
                    pde_unido: false,
                    tamano_pde_resultante: None,
                    archivos_crc_ordenados: Vec::new(),
                    nombre_crc_objetivo: format!("CRC_{}_{}.pdf", nit.trim(), codigo_xml),
                    tiene_crc_generado: false,
                    archivo_crc_existente: None,
                    crc_unido: false,
                    tamano_crc_resultante: None,
                    archivos_opf_ordenados: Vec::new(),
                    nombre_opf_objetivo: format!("OPF_{}_{}.pdf", nit.trim(), codigo_xml),
                    tiene_opf_generado: false,
                    archivo_opf_existente: None,
                    opf_unido: false,
                    tamano_opf_resultante: None,
                    estado: if xml_pend {
                        "PENDIENTE".to_string()
                    } else {
                        "OMITIDO".to_string()
                    },
                    mensaje_error: None,
                    tamano_legible: Some(tamano_xml),
                });
            }
        }
    }

    Ok(resultados)
}

#[tauri::command]
fn read_pdx_sources(
    folder_path: String,
    ordered_names: Vec<String>,
) -> Result<Vec<ArchivoPdfBase64>, String> {
    let dir = Path::new(&folder_path);
    let mut resultado = Vec::with_capacity(ordered_names.len());
    for nombre in ordered_names {
        let ruta = dir.join(&nombre);
        let bytes = fs::read(&ruta)
            .map_err(|e| format!("No se pudo leer el archivo {}: {}", nombre, e))?;
        resultado.push(ArchivoPdfBase64 {
            nombre,
            base64: codificar_base64(&bytes),
        });
    }
    Ok(resultado)
}

#[tauri::command]
fn save_merged_pdx(
    folder_path: String,
    consolidated_prefix: Option<String>,
    invoice_code: Option<String>,
    output_name: String,
    pdf_base64: String,
    source_names: Vec<String>,
    keep_originals: bool,
) -> Result<(), String> {
    let bytes = decodificar_base64(&pdf_base64)
        .ok_or_else(|| "Contenido Base64 inválido.".to_string())?;
    if bytes.len() < 64 {
        return Err("El archivo consolidado está incompleto.".to_string());
    }

    let dir = Path::new(&folder_path);
    let pref = format!(
        "{}_",
        consolidated_prefix
            .unwrap_or_else(|| "PDX".to_string())
            .trim()
            .to_uppercase()
    );

    let sufijo_fc = invoice_code
        .map(|c| format!("{}.PDF", c.trim().to_uppercase()))
        .unwrap_or_default();

    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.filter_map(|e| e.ok()) {
            let p = entry.path();
            if !p.is_file() {
                continue;
            }
            let fname = entry.file_name().to_string_lossy().to_string();
            let up = fname.trim().to_uppercase();
            let coincide_objetivo = up == output_name.trim().to_uppercase();
            let coincide_consolidado_factura = !sufijo_fc.is_empty()
                && up.starts_with(&pref)
                && up.ends_with(&sufijo_fc);
            if coincide_objetivo || coincide_consolidado_factura {
                let _ = fs::remove_file(&p);
            }
        }
    }

    let salida = dir.join(&output_name);
    fs::write(&salida, &bytes)
        .map_err(|e| format!("Error al guardar {}: {}", output_name, e))?;

    if !keep_originals {
        for src in source_names {
            if !src.trim().eq_ignore_ascii_case(&output_name) {
                let ruta_src = dir.join(&src);
                if ruta_src.exists() {
                    let _ = fs::remove_file(ruta_src);
                }
            }
        }
    }
    Ok(())
}

#[tauri::command]
fn rename_invoice(
    item: ItemFactura,
    fomag_active: bool,
    fomag_source_path: String,
    fomag_file_name: String,
    fomag_base64: Option<String>,
    xml_renames: Option<Vec<ParRenombradoXml>>,
) -> Result<RespuestaRenombramiento, String> {
    if !item.ruta_pdf_original.trim().is_empty() {
        let orig_path = Path::new(&item.ruta_pdf_original);
        let target_path = Path::new(&item.ruta_pdf_nuevo);

        if !orig_path.exists() {
            return Err(format!(
                "El archivo original no existe: {}",
                item.ruta_pdf_original
            ));
        }

        if orig_path != target_path {
            let orig_str = orig_path.to_string_lossy().to_string();
            let target_str = target_path.to_string_lossy().to_string();
            if orig_str.eq_ignore_ascii_case(&target_str) {
                let carpeta = Path::new(&item.ruta_carpeta);
                let tmp_pdf = carpeta.join(format!("__cec_tmp_pdf_{}.pdf", std::process::id()));
                fs::rename(orig_path, &tmp_pdf)
                    .map_err(|e| format!("No se pudo renombrar el archivo: {}", e))?;
                fs::rename(&tmp_pdf, target_path)
                    .map_err(|e| format!("No se pudo renombrar el archivo: {}", e))?;
            } else {
                if target_path.exists() {
                    let _ = fs::remove_file(target_path);
                }
                fs::rename(orig_path, target_path)
                    .map_err(|e| format!("No se pudo renombrar el archivo: {}", e))?;
            }
        }
    }

    let mut xml_renombrado = false;
    if let Some(pares) = xml_renames {
        let carpeta = Path::new(&item.ruta_carpeta);
        let pares_pendientes: Vec<(PathBuf, PathBuf)> = pares
            .into_iter()
            .filter_map(|par| {
                let orig_name = par.orig_name.trim().to_string();
                let target_name = par.target_name.trim().to_string();
                if orig_name.is_empty() || target_name.is_empty() || orig_name == target_name {
                    None
                } else {
                    Some((carpeta.join(&orig_name), carpeta.join(&target_name)))
                }
            })
            .collect();

        for (src_xml, _) in &pares_pendientes {
            if !src_xml.exists() {
                return Err(format!(
                    "El archivo XML original no existe: {}",
                    src_xml.to_string_lossy()
                ));
            }
        }

        let mut temporales: Vec<(PathBuf, PathBuf, PathBuf)> = Vec::with_capacity(pares_pendientes.len());
        let pid = std::process::id();
        for (idx, (src_xml, dst_xml)) in pares_pendientes.into_iter().enumerate() {
            let tmp_xml = carpeta.join(format!("__cec_tmp_xml_{}_{}.xml", pid, idx));
            if let Err(e) = fs::rename(&src_xml, &tmp_xml) {
                for (orig, tmp, _) in &temporales {
                    if tmp.exists() && !orig.exists() {
                        let _ = fs::rename(tmp, orig);
                    }
                }
                return Err(format!("No se pudo renombrar XML: {}", e));
            }
            temporales.push((src_xml, tmp_xml, dst_xml));
        }

        for (_, tmp_xml, dst_xml) in temporales {
            if dst_xml.exists() {
                let _ = fs::remove_file(&dst_xml);
            }
            fs::rename(&tmp_xml, &dst_xml)
                .map_err(|e| format!("No se pudo renombrar XML: {}", e))?;
            xml_renombrado = true;
        }
    }

    let mut fomag_copiado = false;
    if fomag_active && !item.tiene_fomag && !fomag_file_name.trim().is_empty() {
        let dest_fomag = Path::new(&item.ruta_carpeta).join(&fomag_file_name);
        if !dest_fomag.exists() {
            let source_fomag = Path::new(&fomag_source_path);
            if !fomag_source_path.trim().is_empty() && source_fomag.exists() && source_fomag.is_file() {
                fs::copy(source_fomag, &dest_fomag).map_err(|e| {
                    format!("Factura renombrada, pero falló la copia de LDP: {}", e)
                })?;
                fomag_copiado = true;
            } else if let Some(b64) = fomag_base64 {
                if let Some(bytes) = decodificar_base64(&b64) {
                    fs::write(&dest_fomag, bytes).map_err(|e| {
                        format!("Factura renombrada, pero falló la escritura de LDP: {}", e)
                    })?;
                    fomag_copiado = true;
                }
            }
        }
    }

    Ok(RespuestaRenombramiento {
        exitoso: true,
        mensaje: format!(
            "Factura {} renombrada a {}",
            item.codigo_factura, item.nuevo_nombre_pdf
        ),
        fomag_copiado,
        xml_renombrado,
    })
}

fn obtener_directorios_config(app: &tauri::AppHandle) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(appdata) = std::env::var("APPDATA") {
        dirs.push(Path::new(&appdata).join("Renombramiento-CEC"));
    }
    if let Ok(localappdata) = std::env::var("LOCALAPPDATA") {
        dirs.push(Path::new(&localappdata).join("Renombramiento-CEC"));
    }
    if let Ok(app_cfg) = app.path().app_config_dir() {
        if !dirs.contains(&app_cfg) {
            dirs.push(app_cfg);
        }
    }
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            dirs.push(exe_dir.join(".cec-config"));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        dirs.push(cwd.join(".cec-config"));
    }
    dirs
}

fn leer_json_valido(ruta: &Path) -> Option<serde_json::Value> {
    if !ruta.exists() {
        return None;
    }
    let contenido = fs::read_to_string(ruta).ok()?;
    let val: serde_json::Value = serde_json::from_str(&contenido).ok()?;
    if val.get("nit").and_then(|n| n.as_str()).is_some() {
        Some(val)
    } else {
        None
    }
}

fn escribir_json_atomico(dir: &Path, contenido: &str) -> Result<(), String> {
    fs::create_dir_all(dir)
        .map_err(|e| format!("Error creando carpeta de configuración: {}", e))?;
    let destino = dir.join("parametrizacion.json");
    let respaldo = dir.join("parametrizacion.json.bak");
    let temporal = dir.join("parametrizacion.json.tmp");

    fs::write(&temporal, contenido)
        .map_err(|e| format!("Error escribiendo configuración temporal: {}", e))?;
    if destino.exists() {
        let _ = fs::copy(&destino, &respaldo);
    }
    fs::rename(&temporal, &destino)
        .map_err(|e| format!("Error confirmando parametrización en disco: {}", e))?;
    Ok(())
}

#[tauri::command]
fn load_persistent_config(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let dirs = obtener_directorios_config(&app);
    let mut mejor_val: Option<serde_json::Value> = None;
    let mut mejor_ts: i64 = -1;

    for dir in &dirs {
        let p1 = leer_json_valido(&dir.join("parametrizacion.json"));
        let p2 = leer_json_valido(&dir.join("parametrizacion.json.bak"));
        for cand in [p1, p2].into_iter().flatten() {
            let ts = cand
                .get("actualizadoEn")
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            if mejor_val.is_none() || ts > mejor_ts {
                mejor_ts = ts;
                mejor_val = Some(cand);
            }
        }
    }

    if let Some(mut val) = mejor_val {
        let ruta_actual = val
            .get("archivoFomagRuta")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if ruta_actual.is_empty() || !Path::new(&ruta_actual).exists() {
            for dir in &dirs {
                let cand_pdf = dir.join("fomag_permanente.pdf");
                if cand_pdf.exists() {
                    if let Some(obj) = val.as_object_mut() {
                        obj.insert(
                            "archivoFomagRuta".to_string(),
                            serde_json::Value::String(cand_pdf.to_string_lossy().to_string()),
                        );
                    }
                    break;
                }
            }
        }
        let serializado = serde_json::to_string_pretty(&val)
            .map_err(|e| format!("Error serializando configuración: {}", e))?;
        for dir in &dirs {
            let _ = escribir_json_atomico(dir, &serializado);
        }
        return Ok(Some(serializado));
    }

    Ok(None)
}

#[tauri::command]
fn save_persistent_config(
    app: tauri::AppHandle,
    config_json: String,
) -> Result<Option<String>, String> {
    let dirs = obtener_directorios_config(&app);
    let mut val: serde_json::Value = serde_json::from_str(&config_json)
        .map_err(|e| format!("JSON de configuración inválido: {}", e))?;

    let mut ruta_fomag_final: Option<String> = None;
    let ruta_origen = val
        .get("archivoFomagRuta")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let b64_origen = val
        .get("archivoFomagBase64")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let bytes_fomag: Option<Vec<u8>> = if !b64_origen.trim().is_empty() {
        decodificar_base64(&b64_origen).filter(|b| b.len() > 32)
    } else if !ruta_origen.trim().is_empty() && Path::new(&ruta_origen).exists() {
        fs::read(&ruta_origen).ok()
    } else {
        None
    };

    if let Some(bytes) = bytes_fomag {
        for dir in &dirs {
            if fs::create_dir_all(dir).is_ok() {
                let destino_pdf = dir.join("fomag_permanente.pdf");
                if Path::new(&ruta_origen) != destino_pdf {
                    let tmp_pdf = dir.join("fomag_permanente.pdf.tmp");
                    if fs::write(&tmp_pdf, &bytes).is_ok() {
                        let _ = fs::rename(&tmp_pdf, &destino_pdf);
                    }
                }
                if destino_pdf.exists() {
                    ruta_fomag_final = Some(destino_pdf.to_string_lossy().to_string());
                }
            }
        }
    } else {
        for dir in &dirs {
            let existente = dir.join("fomag_permanente.pdf");
            if existente.exists() {
                ruta_fomag_final = Some(existente.to_string_lossy().to_string());
                break;
            }
        }
    }

    if let Some(obj) = val.as_object_mut() {
        if let Some(ref rf) = ruta_fomag_final {
            obj.insert(
                "archivoFomagRuta".to_string(),
                serde_json::Value::String(rf.clone()),
            );
        }
        obj.insert(
            "archivoFomagBase64".to_string(),
            serde_json::Value::String(String::new()),
        );
    }

    let json_liviano = serde_json::to_string_pretty(&val)
        .map_err(|e| format!("Error preparando JSON: {}", e))?;

    let mut exitos = 0usize;
    for dir in &dirs {
        if escribir_json_atomico(dir, &json_liviano).is_ok() {
            exitos += 1;
        }
    }
    if exitos == 0 {
        return Err("No se pudo escribir la parametrización en ninguna ubicación.".to_string());
    }
    Ok(ruta_fomag_final)
}

#[derive(Debug, Serialize, Deserialize)]
pub struct RespuestaCopiaCarpeta {
    pub ok: bool,
    #[serde(rename = "destinationPath")]
    pub destination_path: String,
    #[serde(rename = "filesCopied")]
    pub files_copied: usize,
    #[serde(rename = "foldersCopied")]
    pub folders_copied: usize,
}

#[tauri::command]
fn copy_reviewed_folder(
    source_dir: String,
    target_parent_dir: String,
) -> Result<RespuestaCopiaCarpeta, String> {
    let src_path = Path::new(source_dir.trim());
    if !src_path.exists() || !src_path.is_dir() {
        return Err(format!(
            "La carpeta de origen no existe o no es válida: {}",
            source_dir
        ));
    }
    if target_parent_dir.trim().is_empty() {
        return Err("Indique la ruta de destino.".to_string());
    }

    let folder_name = src_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Facturas_Enviadas".to_string());

    let parent_dst = Path::new(target_parent_dir.trim());
    let final_dst = parent_dst.join(&folder_name);

    let src_canon = fs::canonicalize(src_path).unwrap_or_else(|_| src_path.to_path_buf());
    if let Ok(dst_parent_canon) = fs::canonicalize(parent_dst) {
        let candidate_canon = dst_parent_canon.join(&folder_name);
        if candidate_canon == src_canon || candidate_canon.starts_with(&src_canon) {
            return Err(
                "La carpeta de destino no puede ser la misma carpeta de origen ni estar dentro de ella."
                    .to_string(),
            );
        }
    }

    fs::create_dir_all(&final_dst)
        .map_err(|e| format!("No se pudo crear la carpeta de destino: {}", e))?;

    let mut files_copied = 0usize;
    let mut folders_copied = 0usize;

    for entry in WalkDir::new(src_path)
        .min_depth(1)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        let p = entry.path();
        let rel = p
            .strip_prefix(src_path)
            .map_err(|e| format!("Error calculando ruta relativa: {}", e))?;
        let target_item = final_dst.join(rel);

        if p.is_dir() {
            fs::create_dir_all(&target_item)
                .map_err(|e| format!("Error creando subcarpeta destino: {}", e))?;
            folders_copied += 1;
        } else if p.is_file() {
            if let Some(parent) = target_item.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("Error preparando carpeta: {}", e))?;
            }
            fs::copy(p, &target_item)
                .map_err(|e| format!("Error copiando archivo {:?}: {}", rel, e))?;
            files_copied += 1;
        }
    }

    Ok(RespuestaCopiaCarpeta {
        ok: true,
        destination_path: final_dst.to_string_lossy().to_string(),
        files_copied,
        folders_copied,
    })
}
#[tauri::command]
fn save_excel_report(
    root_dir: String,
    file_name: String,
    fallback_file_name: String,
    excel_base64: String,
) -> Result<String, String> {
    let dir = Path::new(root_dir.trim());
    if !dir.exists() || !dir.is_dir() {
        return Err("La carpeta principal no existe.".to_string());
    }
    let bytes = decodificar_base64(&excel_base64)
        .ok_or_else(|| "Contenido Excel inválido.".to_string())?;

    let nombre_limpio = Path::new(&file_name)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "Reporte_Facturas.xlsx".to_string());
    let ruta_principal = dir.join(&nombre_limpio);

    if fs::write(&ruta_principal, &bytes).is_ok() {
        return Ok(nombre_limpio);
    }

    let nombre_alt = Path::new(&fallback_file_name)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "Reporte_Facturas_Copia.xlsx".to_string());
    let ruta_alt = dir.join(&nombre_alt);
    fs::write(&ruta_alt, &bytes)
        .map_err(|e| format!("No se pudo guardar el reporte Excel: {}", e))?;
    Ok(nombre_alt)
}

#[derive(Debug, Serialize, Deserialize)]
pub struct InfoImpresoras {
    #[serde(rename = "defaultPrinter")]
    pub default_printer: String,
    pub printers: Vec<String>,
}

#[tauri::command]
fn list_folder_files(folder_path: String) -> Result<Vec<String>, String> {
    let dir = Path::new(folder_path.trim());
    let mut files: Vec<String> = Vec::new();
    if dir.exists() && dir.is_dir() {
        if let Ok(entries) = fs::read_dir(dir) {
            for entry in entries.filter_map(|e| e.ok()) {
                if entry.path().is_file() {
                    files.push(entry.file_name().to_string_lossy().to_string());
                }
            }
        }
        files.sort();
    }
    Ok(files)
}

#[tauri::command]
fn list_system_printers() -> Result<InfoImpresoras, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let ps = "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Add-Type -AssemblyName System.Drawing; $def = (New-Object System.Drawing.Printing.PrinterSettings).PrinterName; $list = @([System.Drawing.Printing.PrinterSettings]::InstalledPrinters); [PSCustomObject]@{ defaultPrinter = $def; printers = $list } | ConvertTo-Json -Compress";
        let output = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", ps])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("No se pudo consultar impresoras: {}", e))?;
        if !output.status.success() {
            return Ok(InfoImpresoras {
                default_printer: String::new(),
                printers: Vec::new(),
            });
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        let val: serde_json::Value =
            serde_json::from_str(stdout.trim()).unwrap_or(serde_json::Value::Null);
        let default_printer = val
            .get("defaultPrinter")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let printers = val
            .get("printers")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default();
        return Ok(InfoImpresoras {
            default_printer,
            printers,
        });
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(InfoImpresoras {
            default_printer: String::new(),
            printers: Vec::new(),
        })
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            scan_invoices,
            rename_invoice,
            read_pdx_sources,
            save_merged_pdx,
            load_persistent_config,
            save_persistent_config,
            copy_reviewed_folder,
            save_excel_report,
            list_folder_files,
            list_system_printers
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
