/**
 * ============================================================================
 * COMPONENTE: MÓDULO INTERACTIVO DE ORIGEN DE FACTURAS
 * ============================================================================
 * Proporciones compactas para mantener todo el panel izquierdo en una sola
 * vista sin necesidad de desplazamiento vertical.
 */

import React, { useState, useRef, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FolderOpen, Search, Clock, ArrowUpRight, Eraser } from 'lucide-react';
import { seleccionarCarpetaNativa } from '../../services/fileService';
import { SpotlightCard } from '../ui/SpotlightCard';
import { InteractiveFolder } from '../ui/InteractiveFolder';

interface FolderSelectorProps {
  rutaActual: string;
  prefijoActivo: string;
  onCambiarRuta: (nuevaRuta: string) => void;
  onEscanear: (rutaSeleccionada?: string) => void;
  onLimpiar: () => void;
  rutasRecientes: string[];
  estaEscaneando: boolean;
  estaProcesando: boolean;
}

export const FolderSelector: React.FC<FolderSelectorProps> = ({
  rutaActual,
  prefijoActivo,
  onCambiarRuta,
  onEscanear,
  onLimpiar,
  rutasRecientes,
  estaEscaneando,
  estaProcesando,
}) => {
  const [mostrarRecientes, setMostrarRecientes] = useState(false);
  const contenedorRef = useRef<HTMLDivElement>(null);

  // Cerrar el desplegable de rutas recientes al hacer clic fuera o presionar Escape
  useEffect(() => {
    if (!mostrarRecientes) return;

    const manejarClicExterno = (e: MouseEvent) => {
      if (contenedorRef.current && !contenedorRef.current.contains(e.target as Node)) {
        setMostrarRecientes(false);
      }
    };

    const manejarEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMostrarRecientes(false);
      }
    };

    document.addEventListener('mousedown', manejarClicExterno);
    document.addEventListener('keydown', manejarEscape);
    return () => {
      document.removeEventListener('mousedown', manejarClicExterno);
      document.removeEventListener('keydown', manejarEscape);
    };
  }, [mostrarRecientes]);

  const manejarExaminar = async () => {
    setMostrarRecientes(false);
    const seleccion = await seleccionarCarpetaNativa();
    if (seleccion) {
      onCambiarRuta(seleccion);
      onEscanear(seleccion);
    }
  };

  const manejarKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && rutaActual.trim() && !estaEscaneando && !estaProcesando) {
      setMostrarRecientes(false);
      onEscanear();
    }
  };

  return (
    <div ref={contenedorRef} className="relative z-30 shrink-0">
      <SpotlightCard permitirDesborde className="p-4">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="scale-90 origin-left">
                <InteractiveFolder activo={estaEscaneando} prefijo={prefijoActivo} />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-graphite dark:text-stone-400 block">
                  Origen
                </span>
                <h2 className="text-sm font-semibold text-ink dark:text-[#F2F0EA] tracking-tight truncate">
                  Carpeta de facturas
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setMostrarRecientes(false);
                  onLimpiar();
                }}
                disabled={estaEscaneando || estaProcesando}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 text-[11px] font-medium text-graphite dark:text-stone-400 hover:text-ink dark:hover:text-stone-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                title="Limpiar ruta y resultados"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>Limpiar</span>
              </button>

              {rutasRecientes.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMostrarRecientes((prev) => !prev)}
                  className={`p-1.5 rounded-xl border transition-colors shrink-0 ${
                    mostrarRecientes
                      ? 'bg-forest-50 dark:bg-forest-600/20 border-forest-600/40 text-forest-700 dark:text-forest-400'
                      : 'bg-alabaster dark:bg-carbon-950 border-stonehair dark:border-carbon-800 text-graphite dark:text-stone-400 hover:text-ink dark:hover:text-stone-200'
                  }`}
                  title="Rutas recientes"
                >
                  <Clock className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="relative">
            <input
              type="text"
              value={rutaActual}
              onChange={(e) => onCambiarRuta(e.target.value)}
              onKeyDown={manejarKeyDown}
              disabled={estaEscaneando || estaProcesando}
              placeholder="D:\Facturas\2026..."
              className="w-full rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 focus:border-forest-600 dark:focus:border-forest-400 px-3 py-2 text-xs font-mono text-ink dark:text-stone-200 placeholder-graphite/60 dark:placeholder-stone-600 outline-none transition-colors"
            />

            <AnimatePresence>
              {mostrarRecientes && rutasRecientes.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.15 }}
                  className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-xl bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 shadow-studio-lg p-1.5 space-y-0.5 max-h-48 overflow-y-auto"
                >
                  {rutasRecientes.map((ruta, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        onCambiarRuta(ruta);
                        setMostrarRecientes(false);
                      }}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[11px] font-mono text-graphite dark:text-stone-300 hover:bg-alabaster dark:hover:bg-carbon-850 hover:text-ink dark:hover:text-white transition-colors text-left"
                    >
                      <span className="truncate">{ruta}</span>
                      <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={manejarExaminar}
              disabled={estaEscaneando || estaProcesando}
              className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-alabaster dark:bg-carbon-950 hover:bg-stone-200/70 dark:hover:bg-carbon-850 border border-stonehair dark:border-carbon-800 text-xs font-medium text-ink dark:text-stone-200 transition-colors disabled:opacity-50"
            >
              <FolderOpen className="w-3.5 h-3.5 text-graphite dark:text-stone-400 shrink-0" />
              <span>Seleccionar</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMostrarRecientes(false);
                onEscanear();
              }}
              disabled={!rutaActual.trim() || estaEscaneando || estaProcesando}
              className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-forest-600 hover:bg-forest-700 text-white text-xs font-semibold transition-all shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Search className={`w-3.5 h-3.5 shrink-0 ${estaEscaneando ? 'animate-spin' : ''}`} />
              <span>{estaEscaneando ? 'Buscando...' : 'Escanear'}</span>
            </button>
          </div>
        </div>
      </SpotlightCard>
    </div>
  );
};
