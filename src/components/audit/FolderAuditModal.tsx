/**
 * ============================================================================
 * COMPONENTE: MODAL DE VERIFICACIÓN DE ARCHIVOS SUELTOS Y ESTRUCTURA
 * ============================================================================
 * Muestra el resultado de la auditoría post-renombrado (o manual) verificando
 * que no queden archivos sueltos/pendientes según la parametrización y que todos
 * cumplan SIGLA_NIT_FACTURA o SIGLA_FACTURA (exceptuando archivos .xml).
 */

import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  FileWarning,
  Filter,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ItemFactura } from '../../types/clinical';

interface FolderAuditModalProps {
  abierto: boolean;
  totalRevisadas: number;
  carpetasConNovedades: ItemFactura[];
  nitActual: string;
  onCerrar: () => void;
  onFiltrarObservaciones: () => void;
}

export const FolderAuditModal: React.FC<FolderAuditModalProps> = ({
  abierto,
  totalRevisadas,
  carpetasConNovedades,
  nitActual,
  onCerrar,
  onFiltrarObservaciones,
}) => {
  const totalCarpetasAlerta = carpetasConNovedades.length;
  const totalArchivosAlerta = carpetasConNovedades.reduce(
    (acc, item) => acc + (item.novedadesAuditoria?.length || 0),
    0
  );
  const sinNovedades = totalCarpetasAlerta === 0;
  const nitMuestra = (nitActual || '').trim() || 'NIT';

  return (
    <AnimatePresence>
      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onCerrar}
            className="fixed inset-0 bg-ink/35 dark:bg-black/65 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative z-10 w-full max-w-2xl rounded-2xl bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 shadow-2xl overflow-hidden flex flex-col max-h-[82vh] text-xs"
          >
            {/* Cabecera */}
            <div className="px-6 py-4 border-b border-stonehair dark:border-carbon-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                    sinNovedades
                      ? 'bg-forest-50 dark:bg-forest-600/20 border-forest-600/25 text-forest-700 dark:text-forest-400'
                      : 'bg-amber-50 dark:bg-amber-950/40 border-amber-400/50 text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {sinNovedades ? (
                    <ShieldCheck className="w-4 h-4" />
                  ) : (
                    <AlertTriangle className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-ink dark:text-[#F2F0EA] truncate">
                    {sinNovedades
                      ? 'Verificación de carpetas completada sin novedades'
                      : `Atención: ${totalCarpetasAlerta} ${
                          totalCarpetasAlerta === 1
                            ? 'carpeta con archivos sueltos o pendientes'
                            : 'carpetas con archivos sueltos o pendientes'
                        }`}
                  </h3>
                  <p className="text-[11px] text-graphite dark:text-stone-400">
                    Estructura exigida:{' '}
                    <span className="font-mono font-semibold">
                      SIGLA_{nitMuestra}_FACTURA
                    </span>{' '}
                    o <span className="font-mono font-semibold">SIGLA_FACTURA</span>{' '}
                    (archivos <span className="font-mono">.xml</span>,{' '}
                    <span className="font-mono">.json</span> y{' '}
                    <span className="font-mono">.txt</span> excluidos)
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onCerrar}
                className="p-1.5 rounded-full hover:bg-alabaster dark:hover:bg-carbon-800 text-graphite dark:text-stone-400 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Cuerpo */}
            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-3.5">
              {sinNovedades ? (
                <div className="rounded-2xl bg-forest-50/75 dark:bg-forest-600/15 border border-forest-600/25 p-5 flex items-start gap-3.5">
                  <CheckCircle2 className="w-5 h-5 text-forest-600 dark:text-forest-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold text-forest-900 dark:text-forest-300">
                      Todas las {totalRevisadas}{' '}
                      {totalRevisadas === 1 ? 'carpeta cumple' : 'carpetas cumplen'} al 100%
                    </p>
                    <p className="text-[11px] text-forest-800/90 dark:text-forest-300/85 leading-relaxed">
                      No quedaron soportes sueltos ni pendientes según la parametrización, y todos
                      los archivos (exceptuando{' '}
                      <span className="font-mono">.xml</span>,{' '}
                      <span className="font-mono">.json</span> y{' '}
                      <span className="font-mono">.txt</span>) tienen la estructura{' '}
                      <span className="font-mono">SIGLA_NIT_FACTURA</span> o{' '}
                      <span className="font-mono">SIGLA_FACTURA</span>.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300/70 dark:border-amber-700/50 px-3.5 py-2.5 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
                    Se detectaron <strong>{totalArchivosAlerta}</strong>{' '}
                    {totalArchivosAlerta === 1 ? 'archivo' : 'archivos'} en{' '}
                    <strong>{totalCarpetasAlerta}</strong> de {totalRevisadas} carpetas que quedaron
                    sueltos, pendientes por unir o no cumplen la estructura{' '}
                    <span className="font-mono font-semibold">SIGLA_NIT_FACTURA</span> /{' '}
                    <span className="font-mono font-semibold">SIGLA_FACTURA</span>:
                  </div>

                  <div className="space-y-2.5">
                    {carpetasConNovedades.map((item) => {
                      const listaNov = item.novedadesAuditoria || [];
                      return (
                        <div
                          key={item.id}
                          className="rounded-2xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 overflow-hidden"
                        >
                          <div className="px-3.5 py-2 bg-porcelain/70 dark:bg-carbon-900/70 border-b border-stonehair dark:border-carbon-800 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono font-bold text-xs text-ink dark:text-[#F2F0EA]">
                                {item.codigoFactura}
                              </span>
                              <span
                                className="font-mono text-[10px] text-graphite dark:text-stone-400 truncate"
                                title={item.rutaCarpeta}
                              >
                                {item.rutaCarpeta}
                              </span>
                            </div>
                            <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-300/70 dark:border-amber-700/50 font-mono text-[10px] font-semibold text-amber-800 dark:text-amber-300 shrink-0">
                              {listaNov.length} {listaNov.length === 1 ? 'archivo' : 'archivos'}
                            </span>
                          </div>

                          <div className="divide-y divide-stonehair/60 dark:divide-carbon-800/70">
                            {listaNov.map((nov, nIdx) => (
                              <div
                                key={`${item.id}-nov-${nIdx}`}
                                className="px-3.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-3"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <FileWarning className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                  <span
                                    className="font-mono text-[11px] font-semibold text-ink dark:text-stone-200 truncate"
                                    title={nov.archivo}
                                  >
                                    {nov.archivo}
                                  </span>
                                </div>
                                <span className="text-[10.5px] text-graphite dark:text-stone-400 sm:text-right pl-5 sm:pl-0">
                                  {nov.detalle}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* Pie */}
            <div className="px-6 py-3.5 border-t border-stonehair dark:border-carbon-800 bg-porcelain dark:bg-carbon-900 flex items-center justify-end gap-2 shrink-0">
              {!sinNovedades && (
                <button
                  type="button"
                  onClick={() => {
                    onFiltrarObservaciones();
                    onCerrar();
                  }}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold shadow-sm inline-flex items-center gap-1.5 transition-colors"
                >
                  <Filter className="w-3.5 h-3.5" />
                  <span>Filtrar carpetas con sueltos ({totalCarpetasAlerta})</span>
                </button>
              )}
              <button
                type="button"
                onClick={onCerrar}
                className="px-4 py-2 rounded-xl bg-ink dark:bg-[#F2F0EA] text-porcelain dark:text-carbon-950 font-semibold shadow-sm hover:opacity-90 transition-opacity"
              >
                Entendido
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
