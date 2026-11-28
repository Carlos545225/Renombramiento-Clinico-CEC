/**
 * ============================================================================
 * COMPONENTE: GRILLA RESPONSIVA DE INDICADORES (COUNTUP SPOTLIGHT TILES)
 * ============================================================================
 * Cuatro tarjetas simétricas y responsivas (2 columnas en móvil, 4 en escritorio)
 * que nunca se amontonan ni desbordan.
 */

import React from 'react';
import type { ResumenSesion } from '../../types/clinical';
import { CountUp } from '../ui/CountUp';
import { SpotlightCard } from '../ui/SpotlightCard';

interface SummaryCardsProps {
  resumen: ResumenSesion;
}

export const SummaryCards: React.FC<SummaryCardsProps> = ({ resumen }) => {
  const tarjetas = [
    {
      etiqueta: 'Facturas',
      valor: resumen.totalDetectadas,
      acento: 'text-ink dark:text-[#F2F0EA]',
      punto: 'bg-ink dark:bg-stone-300',
    },
    {
      etiqueta: 'Pendientes',
      valor: resumen.pendientes,
      acento: 'text-amber-700 dark:text-amber-400',
      punto: 'bg-amber-600 dark:bg-amber-400',
    },
    {
      etiqueta: 'Renombradas',
      valor: resumen.exitosas,
      acento: 'text-forest-600 dark:text-forest-400',
      punto: 'bg-forest-600 dark:bg-forest-400',
    },
    {
      etiqueta: 'LDP',
      valor: resumen.fomagInsertados,
      acento: 'text-ink dark:text-[#F2F0EA]',
      punto: 'bg-stone-400 dark:bg-stone-500',
    },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 shrink-0">
      {tarjetas.map((item) => (
        <SpotlightCard key={item.etiqueta} className="px-4 py-3 sm:px-5 sm:py-3.5">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-xs font-medium text-graphite dark:text-stone-400 truncate">
              {item.etiqueta}
            </span>
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${item.punto}`} />
          </div>
          <CountUp
            valor={item.valor}
            className={`text-2xl sm:text-[26px] font-semibold tracking-tight font-mono block leading-none ${item.acento}`}
          />
        </SpotlightCard>
      ))}
    </div>
  );
};
