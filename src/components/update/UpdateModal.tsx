/**
 * ============================================================================
 * COMPONENTE: MODAL DE AVISO E INSTALACIÓN DE NUEVA ACTUALIZACIÓN (.EXE)
 * ============================================================================
 * Informa cuando existe una nueva versión en GitHub Releases y permite
 * actualizar el ejecutable con un clic conservando toda la parametrización.
 */

import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, RefreshCw, ShieldCheck, Sparkles, X, ArrowRight } from 'lucide-react';
import type { EstadoActualizacionApp } from '../../services/updateService';

interface UpdateModalProps {
  abierto: boolean;
  info: EstadoActualizacionApp | null;
  estaActualizando: boolean;
  errorActualizacion?: string;
  onCerrar: () => void;
  onConfirmarActualizar: () => void;
}

function formatearTamanoMb(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  abierto,
  info,
  estaActualizando,
  errorActualizacion,
  onCerrar,
  onConfirmarActualizar,
}) => {
  if (!info) return null;

  const tamanoTexto = formatearTamanoMb(info.assetSize);
  const notasLimpias = (info.releaseNotes || '').trim();

  return (
    <AnimatePresence>
      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              if (!estaActualizando) onCerrar();
            }}
            className="fixed inset-0 bg-ink/35 dark:bg-black/65 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative z-10 w-full max-w-md rounded-2xl bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 shadow-2xl overflow-hidden"
          >
            {/* Cabecera */}
            <div className="px-5 py-4 border-b border-stonehair dark:border-carbon-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-forest-600/10 dark:bg-forest-500/15 border border-forest-600/25 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 text-forest-600 dark:text-forest-400" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-ink dark:text-[#F2F0EA] truncate">
                    Nueva actualización disponible
                  </h3>
                  <p className="text-[11px] text-graphite dark:text-stone-400">
                    Control de versiones · Facturación Clínica CEC
                  </p>
                </div>
              </div>

              {!estaActualizando && (
                <button
                  type="button"
                  onClick={onCerrar}
                  className="p-1.5 rounded-full hover:bg-alabaster dark:hover:bg-carbon-800 text-graphite dark:text-stone-400 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Cuerpo */}
            <div className="px-5 py-4 space-y-3.5 text-xs">
              <p className="text-ink dark:text-stone-200 leading-relaxed">
                Se hizo una nueva actualización del aplicativo. ¿Desea agregarla ahora?
              </p>

              {/* Comparación de versión */}
              <div className="rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 px-3.5 py-2.5 flex items-center justify-between gap-2 font-mono">
                <div>
                  <span className="text-[10px] text-graphite dark:text-stone-500 block">
                    Versión actual
                  </span>
                  <span className="text-xs font-semibold text-graphite dark:text-stone-300">
                    v{info.currentVersion}
                  </span>
                </div>

                <ArrowRight className="w-4 h-4 text-forest-600 dark:text-forest-400 shrink-0" />

                <div className="text-right">
                  <span className="text-[10px] text-forest-700 dark:text-forest-400 block">
                    Nueva versión {tamanoTexto ? `· ${tamanoTexto}` : ''}
                  </span>
                  <span className="text-xs font-bold text-forest-700 dark:text-forest-400">
                    v{info.latestVersion}
                  </span>
                </div>
              </div>

              {/* Notas de la versión si existen */}
              {notasLimpias && (
                <div className="space-y-1">
                  <span className="text-[11px] font-semibold text-ink dark:text-stone-200 block">
                    Novedades de esta actualización
                  </span>
                  <div className="max-h-32 overflow-y-auto rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 px-3 py-2 text-[11px] text-graphite dark:text-stone-300 whitespace-pre-line leading-relaxed">
                    {notasLimpias}
                  </div>
                </div>
              )}

              {/* Garantía de conservación de parámetros */}
              <div className="rounded-xl bg-forest-50/70 dark:bg-forest-600/10 border border-forest-600/20 px-3 py-2 flex items-start gap-2 text-[11px] text-forest-800 dark:text-forest-300">
                <ShieldCheck className="w-4 h-4 text-forest-600 dark:text-forest-400 shrink-0 mt-0.5" />
                <span>
                  Sus parámetros guardados (NIT, listas PDX/PDE/CRC/OPF, archivo LDP y rutas) se
                  conservarán intactos.
                </span>
              </div>

              {estaActualizando && (
                <div className="rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 px-3.5 py-2.5 flex items-center gap-2.5 text-[11px] text-ink dark:text-stone-200">
                  <RefreshCw className="w-4 h-4 text-forest-600 dark:text-forest-400 animate-spin shrink-0" />
                  <span>
                    Descargando e instalando v{info.latestVersion}... El aplicativo se reiniciará
                    automáticamente en unos segundos.
                  </span>
                </div>
              )}

              {errorActualizacion && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-500/30 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300">
                  {errorActualizacion}
                </div>
              )}
            </div>

            {/* Pie de acciones */}
            <div className="px-5 py-3.5 border-t border-stonehair dark:border-carbon-800 bg-alabaster/60 dark:bg-carbon-950/50 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={estaActualizando}
                onClick={onCerrar}
                className="px-3.5 py-2 rounded-xl text-xs font-medium text-graphite dark:text-stone-400 hover:bg-porcelain dark:hover:bg-carbon-800 disabled:opacity-40 transition-colors"
              >
                Más tarde
              </button>

              {info.isExe ? (
                <button
                  type="button"
                  disabled={estaActualizando}
                  onClick={onConfirmarActualizar}
                  className="px-4 py-2 rounded-xl bg-forest-600 hover:bg-forest-700 text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 disabled:opacity-50 transition-all"
                >
                  {estaActualizando ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Actualizando...</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      <span>Sí, actualizar ahora</span>
                    </>
                  )}
                </button>
              ) : (
                <a
                  href={info.downloadUrl || info.releaseUrl || '#'}
                  target="_blank"
                  rel="noreferrer"
                  onClick={onCerrar}
                  className="px-4 py-2 rounded-xl bg-forest-600 hover:bg-forest-700 text-white text-xs font-semibold shadow-sm inline-flex items-center gap-1.5 transition-all"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar nuevo .exe</span>
                </a>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
