/**
 * ============================================================================
 * COMPONENTE: BITÁCORA DESPLEGABLE EN CABECERA (SIN SOLAPAMIENTOS)
 * ============================================================================
 * Botón compacto integrado en la cabecera superior que despliega un popover
 * alineado sin tapar jamás las filas ni bordes de la tabla.
 */

import React, { useState, useRef, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Activity, Trash2, X } from 'lucide-react';
import type { RegistroLog } from '../../types/clinical';

interface ExecutionLogsProps {
  logs: RegistroLog[];
  onLimpiarLogs: () => void;
}

export const ExecutionLogs: React.FC<ExecutionLogsProps> = ({ logs, onLimpiarLogs }) => {
  const [abierto, setAbierto] = useState(false);
  const contenedorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const manejarClickFuera = (e: MouseEvent) => {
      if (contenedorRef.current && !contenedorRef.current.contains(e.target as Node)) {
        setAbierto(false);
      }
    };
    if (abierto) {
      document.addEventListener('mousedown', manejarClickFuera);
    }
    return () => document.removeEventListener('mousedown', manejarClickFuera);
  }, [abierto]);

  return (
    <div ref={contenedorRef} className="relative">
      <button
        type="button"
        onClick={() => setAbierto(!abierto)}
        className="flex items-center gap-2 rounded-full bg-alabaster dark:bg-carbon-950 hover:bg-stone-200/60 dark:hover:bg-carbon-850 border border-stonehair dark:border-carbon-800 px-3 py-1.5 transition-colors text-xs font-medium text-ink dark:text-stone-200"
        title="Historial de actividad"
      >
        <Activity className="w-3.5 h-3.5 text-forest-600 dark:text-forest-400" />
        <span className="hidden md:inline">Actividad</span>
        {logs.length > 0 && (
          <span className="font-mono text-[10px] px-1.5 py-0.2 rounded-full bg-porcelain dark:bg-carbon-800 border border-stonehair dark:border-stone-700 text-graphite dark:text-stone-300">
            {logs.length}
          </span>
        )}
      </button>

      <AnimatePresence>
        {abierto && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 shadow-studio-lg overflow-hidden z-50"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-stonehair dark:border-carbon-800">
              <span className="text-xs font-semibold text-ink dark:text-[#F2F0EA]">
                Actividad reciente ({logs.length})
              </span>
              <div className="flex items-center gap-1">
                {logs.length > 0 && (
                  <button
                    type="button"
                    onClick={onLimpiarLogs}
                    className="p-1.5 rounded-lg text-graphite hover:text-ink dark:hover:text-white transition-colors"
                    title="Limpiar actividad"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAbierto(false)}
                  className="p-1.5 rounded-lg text-graphite hover:text-ink dark:hover:text-white transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto p-3.5 space-y-2.5 text-[11px] font-mono select-text">
              {logs.length === 0 ? (
                <div className="text-graphite dark:text-stone-500 py-4 text-center font-sans text-xs">
                  Sin registros aún
                </div>
              ) : (
                [...logs].reverse().map((log) => (
                  <div key={log.id} className="flex items-start gap-2.5 leading-relaxed">
                    <span
                      className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${
                        log.tipo === 'ERROR'
                          ? 'bg-rose-500'
                          : log.tipo === 'SUCCESS'
                          ? 'bg-forest-600 dark:bg-forest-400'
                          : 'bg-stone-400'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <span className="text-graphite dark:text-stone-500 mr-2">
                        {log.timestamp}
                      </span>
                      <span className="text-ink dark:text-stone-200 font-sans">
                        {log.mensaje}
                      </span>
                      {log.detalle && (
                        <div className="text-[10px] font-sans text-graphite dark:text-stone-400 break-words mt-0.5">
                          {log.detalle}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
