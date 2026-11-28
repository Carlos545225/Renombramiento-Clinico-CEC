/**
 * ============================================================================
 * COMPONENTE REACT BITS: COUNT UP (CONTADOR CON FÍSICA DE RESORTE)
 * ============================================================================
 * Anima transiciones numéricas con interpolación suave estilo editorial.
 */

import React, { useEffect } from 'react';
import { motion, useSpring, useTransform } from 'framer-motion';

interface CountUpProps {
  valor: number;
  className?: string;
}

export const CountUp: React.FC<CountUpProps> = ({ valor, className = '' }) => {
  const resorte = useSpring(valor, { stiffness: 140, damping: 24, mass: 0.8 });
  const textoFormateado = useTransform(resorte, (actual) => {
    const entero = Math.max(0, Math.round(actual));
    return entero < 10 && entero > 0 ? `0${entero}` : `${entero}`;
  });

  useEffect(() => {
    resorte.set(valor);
  }, [valor, resorte]);

  return <motion.span className={className}>{textoFormateado}</motion.span>;
};
