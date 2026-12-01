/**
 * ============================================================================
 * COMPONENTE: PANEL DESLIZANTE DE PARAMETRIZACIÓN PERMANENTE
 * ============================================================================
 * Inspector lateral (Slide-Over Drawer) para guardar permanentemente el NIT,
 * los prefijos permitidos, la máscara de renombramiento y el archivo LDP.
 */

import React, { useState, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Upload, Check, RotateCcw, Plus, FileText, Download, FolderInput, Sparkles, RefreshCw } from 'lucide-react';
import type {
  ParametrosConfiguracion,
  TipoConsolidadoClinico,
} from '../../types/clinical';
import {
  CONFIGURACION_DEFAULT,
  normalizarConfiguracion,
} from '../../services/storageService';
import { seleccionarArchivoFomagNativo } from '../../services/fileService';
import {
  OLLAMA_MODELO_POR_DEFECTO,
  OLLAMA_URL_POR_DEFECTO,
  verificarEstadoOllama,
  type EstadoOllamaLocal,
} from '../../services/localAiPdeService';
import { PdxListEditor, type PdxListEditorHandle } from './PdxListEditor';

interface SettingsModalProps {
  abierto: boolean;
  tabConsolidadoInicial?: TipoConsolidadoClinico;
  onCerrar: () => void;
  configActual: ParametrosConfiguracion;
  onGuardarConfig: (nuevaConfig: ParametrosConfiguracion) => Promise<void> | void;
}

const TOKENS_PLANTILLA = ['{PREFIJO}', '{NIT}', '{FACTURA}'];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  abierto,
  tabConsolidadoInicial = 'PDX',
  onCerrar,
  configActual,
  onGuardarConfig,
}) => {
  const [formData, setFormData] = useState<ParametrosConfiguracion>({ ...configActual });
  const [nuevoPrefijoInput, setNuevoPrefijoInput] = useState('');
  const [guardadoExitoso, setGuardadoExitoso] = useState(false);
  const [guardandoEnDisco, setGuardandoEnDisco] = useState(false);
  const [probandoOllama, setProbandoOllama] = useState(false);
  const [estadoOllama, setEstadoOllama] = useState<EstadoOllamaLocal | null>(null);
  const editorConsolidadosRef = useRef<PdxListEditorHandle>(null);

  useEffect(() => {
    if (abierto) {
      setFormData({ ...configActual });
      setGuardadoExitoso(false);
      setEstadoOllama(null);
    }
  }, [abierto, configActual]);

  const manejarDetectarOllama = async () => {
    setProbandoOllama(true);
    try {
      const res = await verificarEstadoOllama(
        formData.iaOllamaUrl || OLLAMA_URL_POR_DEFECTO
      );
      setEstadoOllama(res);
      if (res.disponible && res.modelos.length > 0) {
        setFormData((prev) => ({
          ...prev,
          iaOllamaModelo:
            prev.iaOllamaModelo && res.modelos.includes(prev.iaOllamaModelo)
              ? prev.iaOllamaModelo
              : res.modelos[0],
        }));
      }
    } finally {
      setProbandoOllama(false);
    }
  };

  const manejarCargaArchivoFomag = async () => {
    const nativo = await seleccionarArchivoFomagNativo();
    if (nativo) {
      setFormData((prev) => ({
        ...prev,
        archivoFomagNombre: nativo.nombre,
        archivoFomagRuta: nativo.ruta,
        archivoFomagBase64: '',
      }));
      return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf';
    input.onchange = (e: Event) => {
      const target = e.target as HTMLInputElement;
      const file = target.files?.[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = () => {
          setFormData((prev) => ({
            ...prev,
            archivoFomagNombre: file.name,
            archivoFomagRuta: file.name,
            archivoFomagBase64: reader.result as string,
          }));
        };
        reader.readAsDataURL(file);
      }
    };
    input.click();
  };

  const agregarPrefijo = () => {
    const pref = nuevoPrefijoInput.trim().toUpperCase();
    if (pref && !formData.prefijosDisponibles.includes(pref)) {
      setFormData((prev) => ({
        ...prev,
        prefijosDisponibles: [...prev.prefijosDisponibles, pref],
      }));
      setNuevoPrefijoInput('');
    }
  };

  const insertarToken = (token: string) => {
    if (!formData.formatoMascara.toUpperCase().includes(token.toUpperCase())) {
      const base = formData.formatoMascara.replace(/\.pdf$/i, '').trim();
      const separador = !base || /[_\-\s]$/.test(base) ? '' : '_';
      setFormData({
        ...formData,
        formatoMascara: `${base}${separador}${token}.pdf`,
      });
    }
  };

  const manejarGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardandoEnDisco) return;
    setGuardandoEnDisco(true);

    // Capturar cualquier texto pendiente en Nuevo Prefijo o en las listas PDX/PDE/CRC
    const prefPendiente = nuevoPrefijoInput.trim().toUpperCase();
    const prefijosFinales =
      prefPendiente && !formData.prefijosDisponibles.includes(prefPendiente)
        ? [...formData.prefijosDisponibles, prefPendiente]
        : formData.prefijosDisponibles;
    if (prefPendiente) {
      setNuevoPrefijoInput('');
    }

    const listasConsolidadas = editorConsolidadosRef.current?.obtenerListasConsolidadas();

    const configFinal: ParametrosConfiguracion = {
      ...formData,
      prefijosDisponibles: prefijosFinales,
      listaNombresPdx: listasConsolidadas?.listaNombresPdx ?? formData.listaNombresPdx,
      listaNombresPde: listasConsolidadas?.listaNombresPde ?? formData.listaNombresPde,
      listaNombresCrc: listasConsolidadas?.listaNombresCrc ?? formData.listaNombresCrc,
      listaNombresOpf: listasConsolidadas?.listaNombresOpf ?? formData.listaNombresOpf,
      tema: configActual.tema,
    };

    setFormData(configFinal);
    await onGuardarConfig(configFinal);
    setGuardandoEnDisco(false);
    setGuardadoExitoso(true);
    setTimeout(() => {
      setGuardadoExitoso(false);
      onCerrar();
    }, 550);
  };

  const manejarExportarRespaldo = () => {
    const listasConsolidadas = editorConsolidadosRef.current?.obtenerListasConsolidadas();
    const exportable: ParametrosConfiguracion = {
      ...formData,
      listaNombresPdx: listasConsolidadas?.listaNombresPdx ?? formData.listaNombresPdx,
      listaNombresPde: listasConsolidadas?.listaNombresPde ?? formData.listaNombresPde,
      listaNombresCrc: listasConsolidadas?.listaNombresCrc ?? formData.listaNombresCrc,
      listaNombresOpf: listasConsolidadas?.listaNombresOpf ?? formData.listaNombresOpf,
      actualizadoEn: Date.now(),
    };
    const blob = new Blob([JSON.stringify(exportable, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `parametrizacion_cec_${(exportable.nit || 'equipo').replace(/[^a-zA-Z0-9_-]/g, '')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const manejarImportarRespaldo = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = (ev: Event) => {
      const target = ev.target as HTMLInputElement;
      const file = target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || '{}')) as Partial<ParametrosConfiguracion>;
          if (parsed && typeof parsed === 'object') {
            const hidratada = normalizarConfiguracion(parsed, configActual.tema);
            setFormData(hidratada);
          }
        } catch {
          // Ignorar JSON malformado
        }
      };
      reader.readAsText(file, 'utf-8');
    };
    input.click();
  };

  const manejarRestablecer = () => {
    setFormData({ ...CONFIGURACION_DEFAULT, tema: configActual.tema });
  };

  return (
    <AnimatePresence>
      {abierto && (
        <div className="fixed inset-0 z-50 flex justify-end">
          {/* Fondo translúcido */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onCerrar}
            className="fixed inset-0 bg-ink/20 dark:bg-black/50 backdrop-blur-[2px]"
          />

          {/* Panel lateral deslizante */}
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 36 }}
            className="relative z-10 w-full max-w-md h-full bg-porcelain dark:bg-carbon-900 border-l border-stonehair dark:border-carbon-800 shadow-2xl flex flex-col"
          >
            {/* Cabecera limpia */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-stonehair dark:border-carbon-800 shrink-0">
              <h2 className="text-sm font-semibold text-ink dark:text-[#F2F0EA]">
                Parametrización
              </h2>
              <button
                type="button"
                onClick={onCerrar}
                className="p-1.5 rounded-full hover:bg-alabaster dark:hover:bg-carbon-800 text-graphite dark:text-stone-400 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Formulario con cuerpo desplazable y pie fijo */}
            <form
              onSubmit={manejarGuardar}
              className="flex-1 min-h-0 flex flex-col text-xs"
            >
              <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-5">
              {/* 1. NIT */}
              <div className="space-y-2">
                <label className="block font-semibold text-ink dark:text-stone-200">
                  NIT
                </label>
                <input
                  type="text"
                  required
                  value={formData.nit}
                  onChange={(e) => setFormData({ ...formData, nit: e.target.value })}
                  placeholder="900543210-9"
                  className="w-full rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 focus:border-forest-600 px-3.5 py-2.5 font-mono text-ink dark:text-[#F2F0EA] outline-none"
                />
              </div>

              {/* 2. Prefijos */}
              <div className="space-y-2">
                <label className="block font-semibold text-ink dark:text-stone-200">
                  Prefijos
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {formData.prefijosDisponibles.map((pref) => (
                    <span
                      key={pref}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 font-mono font-semibold text-ink dark:text-stone-200"
                    >
                      {pref === 'FEV_FC' ? 'FEV_FC (sin NIT)' : pref}
                      {pref !== 'FVS' && pref !== 'FEV' && pref !== 'FEV_FC' && (
                        <button
                          type="button"
                          onClick={() =>
                            setFormData({
                              ...formData,
                              prefijosDisponibles: formData.prefijosDisponibles.filter(
                                (p) => p !== pref
                              ),
                            })
                          }
                          className="text-graphite hover:text-rose-600"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>

                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={nuevoPrefijoInput}
                    onChange={(e) => setNuevoPrefijoInput(e.target.value)}
                    placeholder="Nuevo prefijo..."
                    className="flex-1 rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 px-3 py-2 font-mono uppercase text-ink dark:text-stone-200 outline-none focus:border-forest-600"
                  />
                  <button
                    type="button"
                    onClick={agregarPrefijo}
                    className="px-3.5 py-2 rounded-xl bg-alabaster dark:bg-carbon-950 hover:bg-stone-200/70 dark:hover:bg-carbon-800 border border-stonehair dark:border-carbon-800 font-medium text-ink dark:text-stone-200 flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Añadir</span>
                  </button>
                </div>
              </div>

              {/* 3. Plantilla de Nombre */}
              <div className="space-y-2">
                <label className="block font-semibold text-ink dark:text-stone-200">
                  Estructura del nombre
                </label>
                <input
                  type="text"
                  required
                  value={formData.formatoMascara}
                  onChange={(e) => setFormData({ ...formData, formatoMascara: e.target.value })}
                  className="w-full rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 focus:border-forest-600 px-3.5 py-2.5 font-mono text-forest-700 dark:text-forest-400 outline-none"
                />
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {TOKENS_PLANTILLA.map((token) => (
                    <button
                      key={token}
                      type="button"
                      onClick={() => insertarToken(token)}
                      className="px-2 py-0.5 rounded-md bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 font-mono text-[10px] text-graphite dark:text-stone-400 hover:text-ink dark:hover:text-white"
                    >
                      {token}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. Archivo Permanente LDP */}
              <div className="space-y-2">
                <label className="block font-semibold text-ink dark:text-stone-200">
                  Archivo LDP permanente
                </label>
                <div className="rounded-2xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-porcelain dark:bg-carbon-850 border border-stonehair dark:border-carbon-800 flex items-center justify-center shrink-0">
                      <FileText className="w-4 h-4 text-forest-600 dark:text-forest-400" />
                    </div>
                    <span className="font-mono text-ink dark:text-stone-200 truncate">
                      {formData.archivoFomagNombre || 'Sin archivo asignado'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={manejarCargaArchivoFomag}
                    className="px-3 py-2 rounded-xl bg-porcelain dark:bg-carbon-850 hover:bg-stone-100 dark:hover:bg-carbon-800 border border-stonehair dark:border-carbon-800 font-medium text-ink dark:text-stone-200 flex items-center gap-1.5 shrink-0 shadow-sm"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Cargar</span>
                  </button>
                </div>
                <p className="font-mono text-[10px] text-graphite dark:text-stone-400 px-1">
                  En cada carpeta se copiará como:{' '}
                  <span className="font-semibold text-forest-700 dark:text-forest-400">
                    LDP_{(formData.nit || '').trim()}_FCXXXXXX.pdf
                  </span>
                </p>
              </div>

              {/* 5. Listas Ordenadas PDX, PDE, CRC y OPF + Hoja Uniforme + Compresión OCR */}
              <PdxListEditor
                ref={editorConsolidadosRef}
                tabInicial={tabConsolidadoInicial}
                nitActual={formData.nit}
                listaNombresPdx={formData.listaNombresPdx || []}
                listaNombresPde={formData.listaNombresPde || []}
                listaNombresCrc={formData.listaNombresCrc || []}
                listaNombresOpf={formData.listaNombresOpf || []}
                nivelCompresion={formData.nivelCompresionPdx || 'equilibrada'}
                tamanoHoja={formData.tamanoHojaPdx || 'CARTA'}
                conservarOriginales={Boolean(formData.conservarOriginalesPdx)}
                unirConExistente={Boolean(formData.unirConExistentePdx)}
                escalaGrises={Boolean(formData.escalaGrisesPdx)}
                onCambiarListaPdx={(listaNombresPdx) =>
                  setFormData((prev) => ({ ...prev, listaNombresPdx }))
                }
                onCambiarListaPde={(listaNombresPde) =>
                  setFormData((prev) => ({ ...prev, listaNombresPde }))
                }
                onCambiarListaCrc={(listaNombresCrc) =>
                  setFormData((prev) => ({ ...prev, listaNombresCrc }))
                }
                onCambiarListaOpf={(listaNombresOpf) =>
                  setFormData((prev) => ({ ...prev, listaNombresOpf }))
                }
                onCambiarNivelCompresion={(nivelCompresionPdx) =>
                  setFormData((prev) => ({ ...prev, nivelCompresionPdx }))
                }
                onCambiarTamanoHoja={(tamanoHojaPdx) =>
                  setFormData((prev) => ({ ...prev, tamanoHojaPdx }))
                }
                onCambiarConservarOriginales={(conservarOriginalesPdx) =>
                  setFormData((prev) => ({ ...prev, conservarOriginalesPdx }))
                }
                onCambiarUnirConExistente={(unirConExistentePdx) =>
                  setFormData((prev) => ({ ...prev, unirConExistentePdx }))
                }
                onCambiarEscalaGrises={(escalaGrisesPdx) =>
                  setFormData((prev) => ({ ...prev, escalaGrisesPdx }))
                }
              />

              {/* 5B. IA Local Gratuita (Ollama) para apoyo PDE */}
              <div className="pt-3 border-t border-stonehair dark:border-carbon-800 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-[11px] font-semibold text-ink dark:text-stone-200 inline-flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-forest-600 dark:text-forest-400 shrink-0" />
                      <span>IA Local gratis para PDE (Ollama)</span>
                    </span>
                    <span className="text-[10px] text-graphite dark:text-stone-500 block leading-snug">
                      100% privada en tu PC (sin internet ni API key). Ayuda a clasificar soportes
                      PDE difíciles (Autorización primero; Cédula, Registro Civil y ADRES de último).
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(formData.iaLocalActiva)}
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        iaLocalActiva: !prev.iaLocalActiva,
                      }))
                    }
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center px-[2px] rounded-full transition-colors border ${
                      formData.iaLocalActiva
                        ? 'bg-forest-600 border-forest-600'
                        : 'bg-alabaster dark:bg-carbon-950 border-stonehair dark:border-carbon-800'
                    }`}
                  >
                    <motion.span
                      initial={false}
                      animate={{ x: formData.iaLocalActiva ? 16 : 0 }}
                      transition={{ type: 'spring', stiffness: 520, damping: 32 }}
                      className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full ${
                        formData.iaLocalActiva ? 'bg-white' : 'bg-graphite dark:bg-stone-400'
                      }`}
                    />
                  </button>
                </div>

                {formData.iaLocalActiva && (
                  <div className="rounded-xl bg-alabaster/80 dark:bg-carbon-950/70 border border-stonehair dark:border-carbon-800 p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      {estadoOllama?.disponible && estadoOllama.modelos.length > 0 ? (
                        <select
                          value={formData.iaOllamaModelo || OLLAMA_MODELO_POR_DEFECTO}
                          onChange={(e) =>
                            setFormData((prev) => ({
                              ...prev,
                              iaOllamaModelo: e.target.value,
                            }))
                          }
                          className="flex-1 rounded-lg bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 px-2.5 py-1.5 text-[11px] font-mono text-ink dark:text-stone-200 outline-none focus:border-forest-600"
                        >
                          {estadoOllama.modelos.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={formData.iaOllamaModelo || OLLAMA_MODELO_POR_DEFECTO}
                          onChange={(e) =>
                            setFormData((prev) => ({
                              ...prev,
                              iaOllamaModelo: e.target.value,
                            }))
                          }
                          placeholder={OLLAMA_MODELO_POR_DEFECTO}
                          className="flex-1 rounded-lg bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 px-2.5 py-1.5 text-[11px] font-mono text-ink dark:text-stone-200 outline-none focus:border-forest-600"
                        />
                      )}
                      <button
                        type="button"
                        disabled={probandoOllama}
                        onClick={manejarDetectarOllama}
                        className="px-2.5 py-1.5 rounded-lg bg-porcelain dark:bg-carbon-900 hover:bg-stone-200/70 dark:hover:bg-carbon-800 border border-stonehair dark:border-carbon-800 text-[11px] font-medium text-ink dark:text-stone-200 inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                        title="Detectar Ollama y modelos instalados en este equipo"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${probandoOllama ? 'animate-spin' : ''}`}
                        />
                        <span>Detectar</span>
                      </button>
                    </div>

                    {estadoOllama && (
                      <div
                        className={`text-[10px] leading-snug ${
                          estadoOllama.disponible
                            ? 'text-forest-700 dark:text-forest-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {estadoOllama.disponible
                          ? estadoOllama.modelos.length > 0
                            ? `Ollama conectado (${estadoOllama.modelos.length} ${
                                estadoOllama.modelos.length === 1 ? 'modelo' : 'modelos'
                              } listos).`
                            : 'Ollama está activo, pero sin modelos descargados. Ejecuta: ollama pull qwen2.5:3b'
                          : 'Ollama no detectado en 127.0.0.1:11434. Instala Ollama y ejecuta "ollama pull qwen2.5:3b" (mientras tanto se usa el motor OCR local).'}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 6. Portabilidad entre computadores */}
              <div className="pt-2 border-t border-stonehair dark:border-carbon-800 flex items-center justify-between gap-2">
                <span className="text-[11px] text-graphite dark:text-stone-400">
                  Llevar parámetros a otro PC
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={manejarExportarRespaldo}
                    className="px-2.5 py-1.5 rounded-lg bg-alabaster dark:bg-carbon-950 hover:bg-stone-200/70 dark:hover:bg-carbon-800 border border-stonehair dark:border-carbon-800 text-[11px] font-medium text-ink dark:text-stone-200 inline-flex items-center gap-1"
                    title="Descargar archivo JSON de parametrización para copiar a otros computadores"
                  >
                    <Download className="w-3 h-3" />
                    <span>Exportar</span>
                  </button>
                  <button
                    type="button"
                    onClick={manejarImportarRespaldo}
                    className="px-2.5 py-1.5 rounded-lg bg-alabaster dark:bg-carbon-950 hover:bg-stone-200/70 dark:hover:bg-carbon-800 border border-stonehair dark:border-carbon-800 text-[11px] font-medium text-ink dark:text-stone-200 inline-flex items-center gap-1"
                    title="Cargar archivo JSON de parametrización desde otro computador"
                  >
                    <FolderInput className="w-3 h-3" />
                    <span>Importar</span>
                  </button>
                </div>
              </div>

              {guardadoExitoso && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-xl bg-forest-50 dark:bg-forest-600/20 border border-forest-600/25 px-3.5 py-2.5 text-forest-700 dark:text-forest-400 font-medium flex items-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  <span>Guardado permanentemente</span>
                </motion.div>
              )}
              </div>

              {/* Pie de acciones siempre visible */}
              <div className="shrink-0 px-6 py-4 border-t border-stonehair dark:border-carbon-800 bg-porcelain dark:bg-carbon-900 flex items-center justify-between">
                <button
                  type="button"
                  onClick={manejarRestablecer}
                  className="inline-flex items-center gap-1.5 text-graphite hover:text-ink dark:hover:text-stone-200 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restablecer</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onCerrar}
                    className="px-4 py-2 rounded-xl text-graphite hover:bg-alabaster dark:hover:bg-carbon-850 font-medium"
                  >
                    Cerrar
                  </button>
                  <button
                    type="submit"
                    disabled={guardandoEnDisco}
                    className="px-5 py-2 rounded-xl bg-ink dark:bg-[#F2F0EA] text-porcelain dark:text-carbon-950 font-semibold shadow-sm hover:opacity-90 disabled:opacity-50"
                  >
                    {guardandoEnDisco ? 'Guardando...' : 'Guardar'}
                  </button>
                </div>
              </div>
            </form>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};
