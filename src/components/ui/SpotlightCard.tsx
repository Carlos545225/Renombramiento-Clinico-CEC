/**
 * ============================================================================
 * COMPONENTE REACT BITS: SPOTLIGHT CARD
 * ============================================================================
 * Superficie arquitectónica con iluminación radial sutil que sigue el cursor
 * mediante variables CSS nativas sin provocar re-renderizados de React.
 */

import React, { useRef } from 'react';

interface SpotlightCardProps {
  children: React.ReactNode;
  className?: string;
  permitirDesborde?: boolean;
}

export const SpotlightCard: React.FC<SpotlightCardProps> = ({
  children,
  className = '',
  permitirDesborde = false,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);

  const manejarMovimiento = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
    el.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={manejarMovimiento}
      className={`group relative ${
        permitirDesborde ? 'overflow-visible' : 'overflow-hidden'
      } rounded-2xl bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 shadow-studio transition-colors duration-300 ${className}`}
    >
      {/* Capa de brillo confinada a los bordes redondeados aunque el contenedor permita popovers */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
      >
        <div
          className="absolute -inset-px opacity-0 group-hover:opacity-100 transition-opacity duration-500 dark:hidden"
          style={{
            background:
              'radial-gradient(360px circle at var(--spot-x, 50%) var(--spot-y, 50%), rgba(31, 86, 71, 0.065), transparent 70%)',
          }}
        />
        <div
          className="absolute -inset-px opacity-0 group-hover:opacity-100 transition-opacity duration-500 hidden dark:block"
          style={{
            background:
              'radial-gradient(360px circle at var(--spot-x, 50%) var(--spot-y, 50%), rgba(242, 240, 234, 0.055), transparent 70%)',
          }}
        />
      </div>
      <div className="relative z-10">{children}</div>
    </div>
  );
};
