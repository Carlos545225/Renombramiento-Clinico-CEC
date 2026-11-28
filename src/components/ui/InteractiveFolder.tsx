/**
 * ============================================================================
 * COMPONENTE REACT BITS: INTERACTIVE CLINICAL FOLDER
 * ============================================================================
 * Carpeta arquitectónica en capas cuyas hojas internas de factura se despliegan
 * en abanico con física de resorte al pasar el cursor o durante el escaneo.
 */

import React, { useState } from 'react';
import { motion } from 'framer-motion';

interface InteractiveFolderProps {
  activo?: boolean;
  prefijo?: string;
}

export const InteractiveFolder: React.FC<InteractiveFolderProps> = ({
  activo = false,
  prefijo = 'FVS',
}) => {
  const [hover, setHover] = useState(false);
  const abierto = hover || activo;

  return (
    <div
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className="relative w-14 h-12 flex items-end justify-center cursor-pointer select-none shrink-0"
    >
      {/* Solapa trasera de la carpeta */}
      <div className="absolute inset-x-1 bottom-0.5 h-9 rounded-lg bg-[#DDD9CE] dark:bg-carbon-800 border border-[#C9C4B6] dark:border-stone-700">
        <div className="absolute -top-1.5 left-1.5 w-5 h-2 rounded-t-md bg-[#DDD9CE] dark:bg-carbon-800 border-t border-x border-[#C9C4B6] dark:border-stone-700" />
      </div>

      {/* Hoja izquierda */}
      <motion.div
        animate={{
          y: abierto ? -11 : -3,
          x: abierto ? -7 : -2,
          rotate: abierto ? -10 : -2,
        }}
        transition={{ type: 'spring', stiffness: 320, damping: 22 }}
        className="absolute bottom-2 w-7 h-8 rounded-[4px] bg-white dark:bg-stone-200 border border-stone-300 shadow-sm flex flex-col p-1 gap-0.5"
      >
        <div className="w-3 h-0.5 bg-stone-300 rounded-full" />
        <div className="w-4 h-0.5 bg-stone-200 rounded-full" />
      </motion.div>

      {/* Hoja central principal con prefijo dinámico */}
      <motion.div
        animate={{
          y: abierto ? -15 : -5,
          scale: abierto ? 1.04 : 1,
        }}
        transition={{ type: 'spring', stiffness: 340, damping: 22 }}
        className="absolute bottom-2 w-8 h-9 rounded-[4px] bg-porcelain dark:bg-white border border-stone-300 shadow flex flex-col items-center justify-start pt-1"
      >
        <span className="text-[6px] font-mono font-bold tracking-tighter text-forest-700 truncate max-w-full px-0.5">
          {prefijo}
        </span>
        <div className="w-5 h-0.5 bg-stone-200 rounded-full mt-0.5" />
        <div className="w-4 h-0.5 bg-stone-200 rounded-full mt-0.5" />
      </motion.div>

      {/* Hoja derecha */}
      <motion.div
        animate={{
          y: abierto ? -10 : -3,
          x: abierto ? 7 : 2,
          rotate: abierto ? 10 : 2,
        }}
        transition={{ type: 'spring', stiffness: 320, damping: 22 }}
        className="absolute bottom-2 w-7 h-8 rounded-[4px] bg-forest-50 dark:bg-stone-300 border border-forest-600/20 shadow-sm flex flex-col p-1 gap-0.5"
      >
        <div className="w-3 h-0.5 bg-forest-600/40 rounded-full" />
        <div className="w-4 h-0.5 bg-forest-600/20 rounded-full" />
      </motion.div>

      {/* Bolsillo frontal táctil */}
      <motion.div
        animate={{
          rotateX: abierto ? -18 : 0,
          y: abierto ? 1 : 0,
        }}
        style={{ transformOrigin: 'bottom' }}
        transition={{ type: 'spring', stiffness: 320, damping: 24 }}
        className="relative z-10 w-12 h-7 rounded-lg bg-gradient-to-b from-[#ECE9E0] to-[#DFDBD0] dark:from-[#2C2B27] dark:to-[#22211E] border border-[#CCC7B8] dark:border-stone-700 shadow-sm flex items-end justify-between px-1.5 pb-1"
      >
        <span className="w-2.5 h-0.5 rounded-full bg-graphite/35 dark:bg-stone-500/40" />
        <span className="w-1.5 h-1.5 rounded-full bg-forest-600 dark:bg-forest-400" />
      </motion.div>
    </div>
  );
};
