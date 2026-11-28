/**
 * ============================================================================
 * COMPONENTE: CABECERA GLOBAL DE LA APLICACIÓN
 * ============================================================================
 * Barra superior de ancho completo con espaciado amplio y responsivo:
 * izquierda identidad + NIT; derecha Actividad, Tema Claro/Oscuro y Parámetros.
 */

import React from 'react';
import { motion } from 'framer-motion';
import { SlidersHorizontal, Sun, Moon, Send, RefreshCw } from 'lucide-react';
import type { ParametrosConfiguracion, RegistroLog } from '../../types/clinical';
import { ExecutionLogs } from '../dashboard/ExecutionLogs';

interface NavbarProps {
  config: ParametrosConfiguracion;
  versionActual: string;
  hayActualizacion: boolean;
  verificandoActualizacion: boolean;
  onVerificarActualizacion: () => void;
  tema: 'dark' | 'light';
  onAlternarTema: (nuevoTema: 'light' | 'dark') => void;
  onAbrirEnvio: () => void;
  tieneCarpetaCargada: boolean;
  estaEnviando: boolean;
  onAbrirParametrizacion: () => void;
  estaProcesando: boolean;
  logs: RegistroLog[];
  onLimpiarLogs: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  config,
  versionActual,
  hayActualizacion,
  verificandoActualizacion,
  onVerificarActualizacion,
  tema,
  onAlternarTema,
  onAbrirEnvio,
  tieneCarpetaCargada,
  estaEnviando,
  onAbrirParametrizacion,
  estaProcesando,
  logs,
  onLimpiarLogs,
}) => {
  return (
    <header className="w-full border-b border-stonehair/80 dark:border-carbon-800 bg-porcelain/75 dark:bg-carbon-900/75 backdrop-blur-md shrink-0 z-30">
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4">
        {/* Izquierda: Marca CEC con detalles insignia + NIT */}
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="./favicon.png"
            alt="CEC"
            className="w-9 h-9 rounded-xl object-contain shrink-0 select-none"
          />
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-base font-semibold tracking-tight text-ink dark:text-[#F2F0EA] truncate">
              Facturación Clínica
            </span>
            {config.nit && (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-alabaster dark:bg-carbon-850 border border-stonehair dark:border-carbon-800 text-[11px] font-mono text-graphite dark:text-stone-300 shrink-0">
                <span className="text-stone-400 dark:text-stone-500">NIT</span>
                <span className="font-medium text-ink dark:text-[#F2F0EA]">{config.nit}</span>
              </span>
            )}

            <button
              type="button"
              onClick={onVerificarActualizacion}
              disabled={verificandoActualizacion || estaProcesando}
              title={
                hayActualizacion
                  ? 'Hay una nueva actualización disponible · Clic para instalar'
                  : 'Clic para verificar si hay nuevas actualizaciones en GitHub'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-mono transition-all shrink-0 ${
                hayActualizacion
                  ? 'bg-forest-600 text-white border-forest-600 shadow-sm hover:bg-forest-700'
                  : 'bg-alabaster dark:bg-carbon-850 border-stonehair dark:border-carbon-800 text-graphite dark:text-stone-300 hover:border-forest-600/40 hover:text-ink dark:hover:text-white'
              }`}
            >
              <RefreshCw
                className={`w-3 h-3 ${verificandoActualizacion ? 'animate-spin' : ''}`}
              />
              <span>v{versionActual}</span>
              {hayActualizacion && (
                <span className="font-sans font-semibold text-[10px] px-1.5 py-0.2 rounded-full bg-white/20">
                  Actualizar
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Derecha: Actividad + Selector Claro/Oscuro + Parámetros */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <ExecutionLogs logs={logs} onLimpiarLogs={onLimpiarLogs} />

          {/* Cápsula deslizante Claro / Oscuro */}
          <div
            role="group"
            aria-label="Selector de tema"
            className="flex items-center p-1 rounded-full bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800"
          >
            <button
              type="button"
              onClick={() => onAlternarTema('light')}
              className={`relative p-1.5 rounded-full transition-colors ${
                tema === 'light'
                  ? 'text-ink'
                  : 'text-graphite dark:text-stone-500 hover:text-ink dark:hover:text-stone-300'
              }`}
              title="Modo claro"
            >
              {tema === 'light' && (
                <motion.span
                  layoutId="theme-capsule"
                  transition={{ type: 'spring', stiffness: 500, damping: 34 }}
                  className="absolute inset-0 rounded-full bg-porcelain shadow-sm border border-stonehair"
                />
              )}
              <Sun className="w-3.5 h-3.5 relative z-10" />
            </button>

            <button
              type="button"
              onClick={() => onAlternarTema('dark')}
              className={`relative p-1.5 rounded-full transition-colors ${
                tema === 'dark'
                  ? 'text-[#F2F0EA]'
                  : 'text-graphite hover:text-ink'
              }`}
              title="Modo oscuro"
            >
              {tema === 'dark' && (
                <motion.span
                  layoutId="theme-capsule"
                  transition={{ type: 'spring', stiffness: 500, damping: 34 }}
                  className="absolute inset-0 rounded-full bg-carbon-800 shadow-sm border border-stone-700"
                />
              )}
              <Moon className="w-3.5 h-3.5 relative z-10" />
            </button>
          </div>

          {/* Botón Enviar copia de carpeta revisada (al lado de Parámetros) */}
          <button
            type="button"
            onClick={onAbrirEnvio}
            disabled={estaProcesando || estaEnviando}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-full border text-xs font-semibold shadow-sm transition-all disabled:opacity-50 ${
              tieneCarpetaCargada
                ? 'bg-forest-600 hover:bg-forest-700 border-forest-600 text-white'
                : 'bg-porcelain dark:bg-carbon-850 hover:bg-alabaster dark:hover:bg-carbon-800 border-stonehair dark:border-carbon-800 text-ink dark:text-[#F2F0EA]'
            }`}
            title="Copiar y enviar la carpeta revisada y sus subcarpetas a una ruta destino"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden xs:inline sm:inline">
              {estaEnviando ? 'Enviando...' : 'Enviar'}
            </span>
          </button>

          {/* Botón Parametrización */}
          <button
            type="button"
            onClick={onAbrirParametrizacion}
            disabled={estaProcesando || estaEnviando}
            className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-ink dark:bg-[#F2F0EA] text-porcelain dark:text-carbon-950 hover:opacity-90 text-xs font-semibold shadow-sm transition-all disabled:opacity-50"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden xs:inline sm:inline">Parámetros</span>
          </button>
        </div>
      </div>
    </header>
  );
};
