/**
 * ============================================================================
 * COMPONENTE REACT BITS: SLIDING SPRING TABS
 * ============================================================================
 * Control segmentado con cápsula deslizante impulsada por física de resorte.
 */

import React from 'react';
import { motion } from 'framer-motion';

export interface OpcionTab {
  valor: string;
  etiqueta: string;
  contador?: number;
}

interface SlidingTabsProps {
  idGrupo: string;
  opciones: OpcionTab[];
  valorActivo: string;
  onChange: (valor: string) => void;
  disabled?: boolean;
  compacto?: boolean;
}

export const SlidingTabs: React.FC<SlidingTabsProps> = ({
  idGrupo,
  opciones,
  valorActivo,
  onChange,
  disabled = false,
  compacto = false,
}) => {
  return (
    <div className="inline-flex items-center p-1 rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 relative">
      {opciones.map((op) => {
        const activo = op.valor === valorActivo;
        return (
          <button
            key={op.valor}
            type="button"
            disabled={disabled}
            onClick={() => onChange(op.valor)}
            className={`relative z-10 flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:opacity-50 ${
              compacto ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-1.5 text-xs'
            } ${
              activo
                ? 'text-ink dark:text-[#F2F0EA]'
                : 'text-graphite dark:text-stone-400 hover:text-ink dark:hover:text-stone-200'
            }`}
          >
            {activo && (
              <motion.span
                layoutId={`pill-${idGrupo}`}
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                className="absolute inset-0 rounded-lg bg-porcelain dark:bg-carbon-800 shadow-sm border border-stonehair/80 dark:border-stone-700/60 -z-10"
              />
            )}
            <span className="tracking-tight font-semibold">{op.etiqueta}</span>
            {typeof op.contador === 'number' && (
              <span
                className={`font-mono text-[10px] px-1.5 py-0.2 rounded-full ${
                  activo
                    ? 'bg-forest-50 text-forest-700 dark:bg-forest-600/25 dark:text-forest-400'
                    : 'text-graphite/70 dark:text-stone-500'
                }`}
              >
                {op.contador}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
