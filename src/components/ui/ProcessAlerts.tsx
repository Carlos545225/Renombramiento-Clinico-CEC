/**
 * ============================================================================
 * COMPONENTE: CÁPSULA CINÉTICA DE TELEMETRÍA (APERTURE TICKET HUD)
 * ============================================================================
 * Instrumento de alerta no convencional inspirado en relojería médica y tickets
 * perforados de archivo clínico:
 * - Apertura dinámica superior central (nunca tapa tablas ni controles).
 * - Dial orbital SVG con arco de cuenta regresiva a 60fps que se pausa al pasar el cursor.
 * - Trazado vectorial animado (pathLength) que dibuja el símbolo en tiempo real.
 * - Ecualizador cinético de pulso activo y tambor tipográfico tipo odómetro.
 * - Descarte táctil deslizando hacia arriba (flick) o con un clic.
 */

import React, { useState, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import type { AlertaProceso, TipoAlertaProceso } from '../../types/clinical';

interface ProcessAlertsProps {
  alertas: AlertaProceso[];
  onCerrar: (id: string) => void;
}

const RADIO_DIAL = 17;
const CIRCUNFERENCIA = 2 * Math.PI * RADIO_DIAL;

const META_POR_TIPO: Record<
  TipoAlertaProceso,
  {
    codigo: string;
    colorArco: string;
    colorNucleo: string;
    colorPunto: string;
    colorTextoCodigo: string;
  }
> = {
  LOADING: {
    codigo: 'EN CURSO',
    colorArco: 'stroke-forest-600 dark:stroke-forest-400',
    colorNucleo:
      'bg-forest-50 dark:bg-forest-600/20 text-forest-700 dark:text-forest-400',
    colorPunto: 'bg-forest-600 dark:bg-forest-400',
    colorTextoCodigo: 'text-forest-700 dark:text-forest-400',
  },
  SUCCESS: {
    codigo: 'COMPLETADO',
    colorArco: 'stroke-forest-600 dark:stroke-forest-400',
    colorNucleo: 'bg-forest-600 text-porcelain',
    colorPunto: 'bg-forest-600 dark:bg-forest-400',
    colorTextoCodigo: 'text-forest-700 dark:text-forest-400',
  },
  WARNING: {
    codigo: 'ATENCIÓN',
    colorArco: 'stroke-amber-600 dark:stroke-amber-400',
    colorNucleo:
      'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400',
    colorPunto: 'bg-amber-600 dark:bg-amber-400',
    colorTextoCodigo: 'text-amber-700 dark:text-amber-400',
  },
  ERROR: {
    codigo: 'INCIDENCIA',
    colorArco: 'stroke-rose-600 dark:stroke-rose-400',
    colorNucleo: 'bg-rose-600 text-porcelain',
    colorPunto: 'bg-rose-600 dark:bg-rose-400',
    colorTextoCodigo: 'text-rose-600 dark:text-rose-400',
  },
  INFO: {
    codigo: 'AJUSTE',
    colorArco: 'stroke-ink dark:stroke-[#F2F0EA]',
    colorNucleo:
      'bg-porcelain dark:bg-carbon-800 text-ink dark:text-[#F2F0EA]',
    colorPunto: 'bg-ink dark:bg-[#F2F0EA]',
    colorTextoCodigo: 'text-graphite dark:text-stone-300',
  },
};

/**
 * Glifo vectorial que se dibuja en tiempo real mediante trazos animados
 */
const GlifoTrazadoVivo: React.FC<{ tipo: TipoAlertaProceso; claveAnim: string }> = ({
  tipo,
  claveAnim,
}) => {
  if (tipo === 'LOADING') {
    return (
      <motion.svg
        key={`load-${claveAnim}`}
        viewBox="0 0 24 24"
        className="w-4 h-4"
        fill="none"
        animate={{ rotate: 360 }}
        transition={{ repeat: Infinity, duration: 1.35, ease: 'linear' }}
      >
        <circle
          cx="12"
          cy="12"
          r="7.5"
          stroke="currentColor"
          strokeOpacity="0.22"
          strokeWidth="2.2"
        />
        <path
          d="M12 4.5a7.5 7.5 0 0 1 7.5 7.5"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </motion.svg>
    );
  }

  if (tipo === 'SUCCESS') {
    return (
      <svg key={`ok-${claveAnim}`} viewBox="0 0 24 24" className="w-4 h-4" fill="none">
        <motion.path
          d="M6.5 12.5L10.2 16.2L17.8 8.2"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.38, ease: 'easeOut' }}
        />
      </svg>
    );
  }

  if (tipo === 'WARNING') {
    return (
      <svg key={`warn-${claveAnim}`} viewBox="0 0 24 24" className="w-4 h-4" fill="none">
        <motion.path
          d="M12 7.5V13"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.28 }}
        />
        <motion.circle
          cx="12"
          cy="16.8"
          r="1.3"
          fill="currentColor"
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ delay: 0.2, type: 'spring', stiffness: 500 }}
        />
      </svg>
    );
  }

  if (tipo === 'ERROR') {
    return (
      <svg key={`err-${claveAnim}`} viewBox="0 0 24 24" className="w-4 h-4" fill="none">
        <motion.path
          d="M8.5 8.5L15.5 15.5M15.5 8.5L8.5 15.5"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.32 }}
        />
      </svg>
    );
  }

  return (
    <svg key={`info-${claveAnim}`} viewBox="0 0 24 24" className="w-4 h-4" fill="none">
      <motion.circle
        cx="12"
        cy="8"
        r="1.25"
        fill="currentColor"
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ type: 'spring', stiffness: 500 }}
      />
      <motion.path
        d="M12 11.5V16.8"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.28, delay: 0.08 }}
      />
    </svg>
  );
};

/**
 * Micro-ecualizador de pulso clínico (oscila cuando está en proceso y se estabiliza al concluir)
 */
const PulsoTelemetria: React.FC<{ activo: boolean; colorBarra: string }> = ({
  activo,
  colorBarra,
}) => {
  const alturasReposo = [5, 9, 6, 10];
  return (
    <div className="flex items-center gap-[2px] h-3" aria-hidden="true">
      {alturasReposo.map((h, idx) => (
        <motion.span
          key={idx}
          animate={
            activo
              ? { height: [3, 11, 5, 10, 3] }
              : { height: h }
          }
          transition={
            activo
              ? {
                  repeat: Infinity,
                  duration: 0.85,
                  delay: idx * 0.12,
                  ease: 'easeInOut',
                }
              : { type: 'spring', stiffness: 360, damping: 26 }
          }
          className={`w-[2px] rounded-full ${colorBarra}`}
        />
      ))}
    </div>
  );
};

export const ProcessAlerts: React.FC<ProcessAlertsProps> = ({ alertas, onCerrar }) => {
  const [indiceOffset, setIndiceOffset] = useState(0);
  const [pausado, setPausado] = useState(false);
  const [progresoRestante, setProgresoRestante] = useState(1);

  // Asegurar que el índice seleccionado apunte por defecto a la alerta más reciente
  const total = alertas.length;
  const indiceEfectivo =
    total === 0 ? -1 : Math.max(0, Math.min(total - 1, total - 1 - indiceOffset));
  const alertaActiva = indiceEfectivo >= 0 ? alertas[indiceEfectivo] : null;

  useEffect(() => {
    setIndiceOffset(0);
  }, [total]);

  const claveEstado = alertaActiva
    ? `${alertaActiva.id}|${alertaActiva.tipo}|${alertaActiva.titulo}|${alertaActiva.descripcion ?? ''}`
    : '';

  const pausadoRef = useRef(pausado);
  pausadoRef.current = pausado;

  const onCerrarRef = useRef(onCerrar);
  onCerrarRef.current = onCerrar;

  // Reloj orbital sincronizado a 60fps con soporte real de pausa al pasar el cursor
  useEffect(() => {
    if (!alertaActiva) return;
    const duracion = alertaActiva.duracionMs ?? 0;
    if (alertaActiva.tipo === 'LOADING' || duracion <= 0) {
      setProgresoRestante(1);
      return;
    }

    setProgresoRestante(1);
    let acumuladoMs = 0;
    let anteriorTs = performance.now();
    let rafId = 0;
    const idObjetivo = alertaActiva.id;

    const tick = (ahora: number) => {
      const delta = ahora - anteriorTs;
      anteriorTs = ahora;

      if (!pausadoRef.current) {
        acumuladoMs += delta;
        const fraccion = Math.max(0, 1 - acumuladoMs / duracion);
        setProgresoRestante(fraccion);

        if (acumuladoMs >= duracion) {
          onCerrarRef.current(idObjetivo);
          return;
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [claveEstado, alertaActiva]);

  const meta = alertaActiva ? META_POR_TIPO[alertaActiva.tipo] : null;

  return (
    <div
      aria-live="polite"
      className="fixed top-3 left-1/2 -translate-x-1/2 z-50 flex justify-center w-[calc(100vw-1.5rem)] max-w-[500px] pointer-events-none"
    >
      <AnimatePresence mode="wait">
        {alertaActiva && meta && (
          <motion.div
            key="capsula-telemetria-cec"
            layout
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.45, bottom: 0.08 }}
            onDragEnd={(_, info) => {
              if (info.offset.y < -22 || info.velocity.y < -260) {
                onCerrar(alertaActiva.id);
              }
            }}
            onMouseEnter={() => setPausado(true)}
            onMouseLeave={() => setPausado(false)}
            initial={{ opacity: 0, y: -26, scale: 0.86 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.9 }}
            transition={{ type: 'spring', stiffness: 460, damping: 32 }}
            className="pointer-events-auto relative flex items-stretch rounded-[22px] bg-porcelain/95 dark:bg-carbon-900/95 backdrop-blur-xl border border-stonehair dark:border-carbon-800 shadow-studio-lg cursor-grab active:cursor-grabbing select-none"
          >
            {/* CÁMARA 1: Núcleo Mecánico y Dial Orbital */}
            <div className="relative flex items-center justify-center pl-3.5 pr-3 py-2.5 bg-alabaster/65 dark:bg-carbon-950/60 rounded-l-[21px]">
              {/* Onda de choque sutil al cambiar de estado */}
              <motion.span
                key={`onda-${claveEstado}`}
                initial={{ scale: 0.75, opacity: 0.5 }}
                animate={{ scale: 1.45, opacity: 0 }}
                transition={{ duration: 0.55, ease: 'easeOut' }}
                className={`pointer-events-none absolute w-9 h-9 rounded-full ${meta.colorPunto}`}
              />

              {/* Dial SVG con cuenta regresiva radial */}
              <div className="relative w-10 h-10 flex items-center justify-center">
                <svg
                  viewBox="0 0 40 40"
                  className="absolute inset-0 w-full h-full -rotate-90"
                >
                  <circle
                    cx="20"
                    cy="20"
                    r={RADIO_DIAL}
                    fill="none"
                    strokeWidth="2"
                    className="stroke-stonehair dark:stroke-carbon-800"
                  />
                  <circle
                    cx="20"
                    cy="20"
                    r={RADIO_DIAL}
                    fill="none"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeDasharray={CIRCUNFERENCIA}
                    strokeDashoffset={
                      alertaActiva.tipo === 'LOADING'
                        ? CIRCUNFERENCIA * 0.66
                        : CIRCUNFERENCIA * (1 - progresoRestante)
                    }
                    className={`${meta.colorArco} transition-[stroke] duration-300`}
                  />
                </svg>

                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors duration-300 ${meta.colorNucleo}`}
                >
                  <GlifoTrazadoVivo tipo={alertaActiva.tipo} claveAnim={claveEstado} />
                </div>
              </div>
            </div>

            {/* DIVISOR PERFORADO DE TICKET CLÍNICO (Muescas semicirculares + línea punteada) */}
            <div className="relative flex flex-col justify-between items-center w-0">
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 -mt-[5px] rounded-full bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 z-10"
              />
              <span
                aria-hidden="true"
                className="flex-1 border-l border-dashed border-stonehair dark:border-carbon-800"
              />
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 -mb-[5px] rounded-full bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 z-10"
              />
            </div>

            {/* CÁMARA 2: Tambor de Telemetría Editorial */}
            <div className="flex-1 min-w-0 px-3.5 py-2.5 flex flex-col justify-center">
              {/* Cabecera de telemetría con pulso cinético */}
              <div className="flex items-center justify-between gap-3 mb-0.5">
                <div className="flex items-center gap-2">
                  <PulsoTelemetria
                    activo={alertaActiva.tipo === 'LOADING'}
                    colorBarra={meta.colorPunto}
                  />
                  <span
                    className={`font-mono text-[9.5px] font-semibold tracking-[0.14em] uppercase ${meta.colorTextoCodigo}`}
                  >
                    {meta.codigo}
                  </span>
                  {pausado && alertaActiva.tipo !== 'LOADING' && (
                    <span className="font-mono text-[9px] px-1.5 py-0.2 rounded bg-alabaster dark:bg-carbon-800 text-graphite dark:text-stone-400">
                      PAUSA
                    </span>
                  )}
                </div>

                {/* Controles de cola si hay múltiples eventos + botón cerrar */}
                <div className="flex items-center gap-1 shrink-0">
                  {total > 1 && (
                    <div className="flex items-center gap-0.5 mr-1 px-1.5 py-0.5 rounded-full bg-alabaster dark:bg-carbon-850 border border-stonehair dark:border-carbon-800 font-mono text-[9.5px] text-graphite dark:text-stone-400">
                      <button
                        type="button"
                        onClick={() =>
                          setIndiceOffset((prev) => Math.min(total - 1, prev + 1))
                        }
                        disabled={indiceEfectivo <= 0}
                        className="hover:text-ink dark:hover:text-white disabled:opacity-30"
                        title="Anterior"
                      >
                        <ChevronLeft className="w-2.5 h-2.5" />
                      </button>
                      <span>
                        {indiceEfectivo + 1}/{total}
                      </span>
                      <button
                        type="button"
                        onClick={() => setIndiceOffset((prev) => Math.max(0, prev - 1))}
                        disabled={indiceOffset <= 0}
                        className="hover:text-ink dark:hover:text-white disabled:opacity-30"
                        title="Siguiente"
                      >
                        <ChevronRight className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => onCerrar(alertaActiva.id)}
                    className="p-1 rounded-full text-graphite/70 hover:text-ink dark:text-stone-500 dark:hover:text-white hover:bg-alabaster dark:hover:bg-carbon-800 transition-colors"
                    title="Descartar (o deslice hacia arriba)"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Transición vertical tipo tambor mecánico al cambiar estado/mensaje */}
              <div className="overflow-hidden">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={claveEstado}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.18, ease: 'easeOut' }}
                  >
                    <p className="text-xs font-semibold text-ink dark:text-[#F2F0EA] tracking-tight truncate">
                      {alertaActiva.titulo}
                    </p>
                    {alertaActiva.descripcion && (
                      <p className="text-[11px] text-graphite dark:text-stone-400 leading-snug truncate max-w-[340px]">
                        {alertaActiva.descripcion}
                      </p>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
