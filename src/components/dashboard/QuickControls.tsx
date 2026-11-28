/**
 * ============================================================================
 * COMPONENTE: PANEL ERGONÓMICO DE CONTROLES (CERO SCROLL / POSICIONES FIJAS)
 * ============================================================================
 * Mantiene todos los interruptores (PDX, PDE, LDP), el selector de prefijo
 * y el botón de ejecución en coordenadas fijas sin saltos ni desplazamientos
 * verticales para prevenir errores humanos de operación.
 */

import React from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Paperclip, Layers } from 'lucide-react';
import type {
  ModoRenombradoXml,
  ParametrosConfiguracion,
  TipoConsolidadoClinico,
} from '../../types/clinical';
import {
  construirNuevoNombreFactura,
  construirNuevoNombreXml,
} from '../../services/renameEngine';
import { SpotlightCard } from '../ui/SpotlightCard';
import { SlidingTabs } from '../ui/SlidingTabs';

interface QuickControlsProps {
  config: ParametrosConfiguracion;
  prefijoSeleccionado: string;
  onCambiarPrefijo: (nuevoPrefijo: string) => void;
  xmlActivo: boolean;
  onToggleXml: (activo: boolean) => void;
  modoXml: ModoRenombradoXml;
  onCambiarModoXml: (modo: ModoRenombradoXml) => void;
  pdxActivo: boolean;
  onTogglePdx: (activo: boolean) => void;
  pdeActivo: boolean;
  onTogglePde: (activo: boolean) => void;
  crcActivo: boolean;
  onToggleCrc: (activo: boolean) => void;
  opfActivo: boolean;
  onToggleOpf: (activo: boolean) => void;
  fomagActivo: boolean;
  onToggleFomag: (activo: boolean) => void;
  onAbrirParametrizacion: (tabConsolidado?: TipoConsolidadoClinico) => void;
  totalPendientes: number;
  progresoPorcentaje: number;
  onEjecutar: () => void;
  estaProcesando: boolean;
}

export const QuickControls: React.FC<QuickControlsProps> = ({
  config,
  prefijoSeleccionado,
  onCambiarPrefijo,
  xmlActivo,
  onToggleXml,
  modoXml,
  onCambiarModoXml,
  pdxActivo,
  onTogglePdx,
  pdeActivo,
  onTogglePde,
  crcActivo,
  onToggleCrc,
  opfActivo,
  onToggleOpf,
  fomagActivo,
  onToggleFomag,
  onAbrirParametrizacion,
  totalPendientes,
  progresoPorcentaje,
  onEjecutar,
  estaProcesando,
}) => {
  const ejemploNombre = construirNuevoNombreFactura(
    prefijoSeleccionado,
    config.nit,
    'FC729401',
    config.formatoMascara
  );

  const ejemploXml = construirNuevoNombreXml(modoXml, config.nit, 'FC729401');

  const opcionesPrefijos = config.prefijosDisponibles.map((p) => ({
    valor: p,
    etiqueta: p,
  }));

  const opcionesXml = [
    { valor: 'FC', etiqueta: 'FC.xml' },
    { valor: 'XML_NIT_FC', etiqueta: 'XML_NIT' },
  ];

  const cantPdx = config.listaNombresPdx?.length || 0;
  const cantPde = config.listaNombresPde?.length || 0;
  const cantCrc = config.listaNombresCrc?.length || 0;
  const cantOpf = config.listaNombresOpf?.length || 0;
  const tieneFomagCargado = Boolean(config.archivoFomagBase64 || config.archivoFomagRuta);

  return (
    <SpotlightCard className="p-4 flex-1 flex flex-col">
      <div className="flex-1 flex flex-col justify-between gap-2.5">
        {/* Bloque Superior: Prefijo PDF + Renombrador XML */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink dark:text-[#F2F0EA]">
              Prefijo de factura
            </span>
            <SlidingTabs
              idGrupo="prefijos-factura"
              compacto
              opciones={opcionesPrefijos}
              valorActivo={prefijoSeleccionado}
              onChange={onCambiarPrefijo}
              disabled={estaProcesando}
            />
          </div>

          <div className="rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 px-3 py-1.5 flex items-center justify-between gap-2 font-mono text-[11px]">
            <span className="text-graphite dark:text-stone-500 shrink-0">FC729401.pdf</span>
            <ArrowRight className="w-3 h-3 text-graphite dark:text-stone-500 shrink-0" />
            <motion.span
              key={ejemploNombre}
              initial={{ opacity: 0.5 }}
              animate={{ opacity: 1 }}
              className="font-semibold text-forest-700 dark:text-forest-400 truncate"
              title={ejemploNombre}
            >
              {ejemploNombre}
            </motion.span>
          </div>

          {/* Selector de las 2 opciones de renombramiento para todo archivo .xml */}
          <div className="pt-1 border-t border-stonehair/70 dark:border-carbon-800/80 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  id="check-xml"
                  type="button"
                  role="switch"
                  aria-checked={xmlActivo}
                  disabled={estaProcesando}
                  onClick={() => onToggleXml(!xmlActivo)}
                  title={xmlActivo ? 'Desactivar renombrado XML' : 'Activar renombrado XML'}
                  className={`relative inline-flex h-4 w-8 shrink-0 cursor-pointer items-center px-[2px] rounded-full transition-colors duration-200 border ${
                    xmlActivo
                      ? 'bg-forest-600 border-forest-600'
                      : 'bg-porcelain dark:bg-carbon-900 border-stonehair dark:border-carbon-800'
                  }`}
                >
                  <motion.span
                    initial={false}
                    animate={{ x: xmlActivo ? 14 : 0 }}
                    transition={{ type: 'spring', stiffness: 520, damping: 32 }}
                    className={`pointer-events-none inline-block h-3 w-3 rounded-full shadow-sm ${
                      xmlActivo ? 'bg-white' : 'bg-graphite dark:bg-stone-400'
                    }`}
                  />
                </button>
                <label
                  htmlFor="check-xml"
                  className="cursor-pointer text-xs font-semibold text-ink dark:text-[#F2F0EA] flex items-center gap-1.5"
                >
                  <span>Formato XML</span>
                </label>
              </div>

              <SlidingTabs
                idGrupo="modo-xml-factura"
                compacto
                opciones={opcionesXml}
                valorActivo={modoXml}
                onChange={(v) => {
                  onCambiarModoXml(v as ModoRenombradoXml);
                  if (!xmlActivo) onToggleXml(true);
                }}
                disabled={estaProcesando}
              />
            </div>

            <div className="rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 px-3 py-1.5 flex items-center justify-between gap-2 font-mono text-[11px]">
              <span className="text-graphite dark:text-stone-500 shrink-0">*.xml</span>
              <ArrowRight className="w-3 h-3 text-graphite dark:text-stone-500 shrink-0" />
              <motion.span
                key={`${xmlActivo}-${ejemploXml}`}
                initial={{ opacity: 0.5 }}
                animate={{ opacity: 1 }}
                className={`truncate ${
                  xmlActivo
                    ? 'font-semibold text-forest-700 dark:text-forest-400'
                    : 'text-graphite/60 dark:text-stone-500'
                }`}
                title={xmlActivo ? ejemploXml : 'Renombrado XML desactivado'}
              >
                {xmlActivo ? ejemploXml : 'Sin renombrar'}
              </motion.span>
            </div>
          </div>
        </div>

        {/* Bloque Central: 5 Filas Fijas sin expansión (cero saltos visuales) */}
        <div className="space-y-1">
          {/* 1. Unión PDX */}
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800">
            <div className="flex items-center gap-2 min-w-0">
              <label
                htmlFor="check-pdx"
                className="flex items-center gap-1.5 cursor-pointer text-xs font-semibold text-ink dark:text-[#F2F0EA] shrink-0"
              >
                <span>Unión PDX</span>
                <span
                  className={`w-1.5 h-1.5 rounded-full transition-colors ${
                    pdxActivo
                      ? 'bg-forest-600 dark:bg-forest-400'
                      : 'bg-stone-300 dark:bg-stone-700'
                  }`}
                />
              </label>

              <button
                type="button"
                onClick={() => onAbrirParametrizacion('PDX')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 text-[10px] font-mono text-graphite dark:text-stone-400 hover:text-forest-700 dark:hover:text-forest-400 transition-colors truncate"
                title="Configurar lista ordenada PDX"
              >
                <Layers className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">
                  {cantPdx > 0 ? `${cantPdx} PDF · Editar` : 'Configurar'}
                </span>
              </button>
            </div>

            <button
              id="check-pdx"
              type="button"
              role="switch"
              aria-checked={pdxActivo}
              disabled={estaProcesando}
              onClick={() => onTogglePdx(!pdxActivo)}
              className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center px-[2px] rounded-full transition-colors duration-200 border ${
                pdxActivo
                  ? 'bg-forest-600 border-forest-600'
                  : 'bg-porcelain dark:bg-carbon-900 border-stonehair dark:border-carbon-800'
              }`}
            >
              <motion.span
                initial={false}
                animate={{ x: pdxActivo ? 18 : 0 }}
                transition={{ type: 'spring', stiffness: 520, damping: 32 }}
                className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full shadow-sm ${
                  pdxActivo ? 'bg-white' : 'bg-graphite dark:bg-stone-400'
                }`}
              />
            </button>
          </div>

          {/* 2. Unión PDE */}
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800">
            <div className="flex items-center gap-2 min-w-0">
              <label
                htmlFor="check-pde"
                className="flex items-center gap-1.5 cursor-pointer text-xs font-semibold text-ink dark:text-[#F2F0EA] shrink-0"
              >
                <span>Unión PDE</span>
                <span
                  className={`w-1.5 h-1.5 rounded-full transition-colors ${
                    pdeActivo
                      ? 'bg-forest-600 dark:bg-forest-400'
                      : 'bg-stone-300 dark:bg-stone-700'
                  }`}
                />
              </label>

              <button
                type="button"
                onClick={() => onAbrirParametrizacion('PDE')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 text-[10px] font-mono text-graphite dark:text-stone-400 hover:text-forest-700 dark:hover:text-forest-400 transition-colors truncate"
                title="Configurar lista ordenada PDE"
              >
                <Layers className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">
                  {cantPde > 0 ? `${cantPde} PDF · Editar` : 'Configurar'}
                </span>
              </button>
            </div>

            <button
              id="check-pde"
              type="button"
              role="switch"
              aria-checked={pdeActivo}
              disabled={estaProcesando}
              onClick={() => onTogglePde(!pdeActivo)}
              className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center px-[2px] rounded-full transition-colors duration-200 border ${
                pdeActivo
                  ? 'bg-forest-600 border-forest-600'
                  : 'bg-porcelain dark:bg-carbon-900 border-stonehair dark:border-carbon-800'
              }`}
            >
              <motion.span
                initial={false}
                animate={{ x: pdeActivo ? 18 : 0 }}
                transition={{ type: 'spring', stiffness: 520, damping: 32 }}
                className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full shadow-sm ${
                  pdeActivo ? 'bg-white' : 'bg-graphite dark:bg-stone-400'
                }`}
              />
            </button>
          </div>

          {/* 3. Unión CRC */}
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800">
            <div className="flex items-center gap-2 min-w-0">
              <label
                htmlFor="check-crc"
                className="flex items-center gap-1.5 cursor-pointer text-xs font-semibold text-ink dark:text-[#F2F0EA] shrink-0"
              >
                <span>Unión CRC</span>
                <span
                  className={`w-1.5 h-1.5 rounded-full transition-colors ${
                    crcActivo
                      ? 'bg-forest-600 dark:bg-forest-400'
                      : 'bg-stone-300 dark:bg-stone-700'
                  }`}
                />
              </label>

              <button
                type="button"
                onClick={() => onAbrirParametrizacion('CRC')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 text-[10px] font-mono text-graphite dark:text-stone-400 hover:text-forest-700 dark:hover:text-forest-400 transition-colors truncate"
                title="Configurar lista ordenada CRC"
              >
                <Layers className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">
                  {cantCrc > 0 ? `${cantCrc} PDF · Editar` : 'Configurar'}
                </span>
              </button>
            </div>

            <button
              id="check-crc"
              type="button"
              role="switch"
              aria-checked={crcActivo}
              disabled={estaProcesando}
              onClick={() => onToggleCrc(!crcActivo)}
              className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center px-[2px] rounded-full transition-colors duration-200 border ${
                crcActivo
                  ? 'bg-forest-600 border-forest-600'
                  : 'bg-porcelain dark:bg-carbon-900 border-stonehair dark:border-carbon-800'
              }`}
            >
              <motion.span
                initial={false}
                animate={{ x: crcActivo ? 18 : 0 }}
                transition={{ type: 'spring', stiffness: 520, damping: 32 }}
                className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full shadow-sm ${
                  crcActivo ? 'bg-white' : 'bg-graphite dark:bg-stone-400'
                }`}
              />
            </button>
          </div>

          {/* 4. Unión OPF */}
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800">
            <div className="flex items-center gap-2 min-w-0">
              <label
                htmlFor="check-opf"
                className="flex items-center gap-1.5 cursor-pointer text-xs font-semibold text-ink dark:text-[#F2F0EA] shrink-0"
              >
                <span>Unión OPF</span>
                <span
                  className={`w-1.5 h-1.5 rounded-full transition-colors ${
                    opfActivo
                      ? 'bg-forest-600 dark:bg-forest-400'
                      : 'bg-stone-300 dark:bg-stone-700'
                  }`}
                />
              </label>

              <button
                type="button"
                onClick={() => onAbrirParametrizacion('OPF')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 text-[10px] font-mono text-graphite dark:text-stone-400 hover:text-forest-700 dark:hover:text-forest-400 transition-colors truncate"
                title="Configurar lista ordenada OPF"
              >
                <Layers className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">
                  {cantOpf > 0 ? `${cantOpf} PDF · Editar` : 'Configurar'}
                </span>
              </button>
            </div>

            <button
              id="check-opf"
              type="button"
              role="switch"
              aria-checked={opfActivo}
              disabled={estaProcesando}
              onClick={() => onToggleOpf(!opfActivo)}
              className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center px-[2px] rounded-full transition-colors duration-200 border ${
                opfActivo
                  ? 'bg-forest-600 border-forest-600'
                  : 'bg-porcelain dark:bg-carbon-900 border-stonehair dark:border-carbon-800'
              }`}
            >
              <motion.span
                initial={false}
                animate={{ x: opfActivo ? 18 : 0 }}
                transition={{ type: 'spring', stiffness: 520, damping: 32 }}
                className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full shadow-sm ${
                  opfActivo ? 'bg-white' : 'bg-graphite dark:bg-stone-400'
                }`}
              />
            </button>
          </div>

          {/* 5. Anexo LDP */}
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800">
            <div className="flex items-center gap-2 min-w-0">
              <label
                htmlFor="check-fomag"
                className="flex items-center gap-1.5 cursor-pointer text-xs font-semibold text-ink dark:text-[#F2F0EA] shrink-0"
              >
                <span>Anexo LDP</span>
                <span
                  className={`w-1.5 h-1.5 rounded-full transition-colors ${
                    fomagActivo
                      ? 'bg-forest-600 dark:bg-forest-400'
                      : 'bg-stone-300 dark:bg-stone-700'
                  }`}
                />
              </label>

              <button
                type="button"
                onClick={() => onAbrirParametrizacion()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 text-[10px] font-mono text-graphite dark:text-stone-400 hover:text-forest-700 dark:hover:text-forest-400 transition-colors truncate"
                title={
                  tieneFomagCargado
                    ? `Origen: ${config.archivoFomagNombre} → Salida: LDP_${config.nit}_FCXXXXXX.pdf`
                    : 'Asignar PDF LDP permanente (se copiará como LDP_NIT_FCXXXXXX.pdf)'
                }
              >
                <Paperclip className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate max-w-[115px]">
                  {tieneFomagCargado ? `LDP_${config.nit}` : 'Cargar PDF'}
                </span>
              </button>
            </div>

            <button
              id="check-fomag"
              type="button"
              role="switch"
              aria-checked={fomagActivo}
              disabled={estaProcesando}
              onClick={() => onToggleFomag(!fomagActivo)}
              className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center px-[2px] rounded-full transition-colors duration-200 border ${
                fomagActivo
                  ? 'bg-forest-600 border-forest-600'
                  : 'bg-porcelain dark:bg-carbon-900 border-stonehair dark:border-carbon-800'
              }`}
            >
              <motion.span
                initial={false}
                animate={{ x: fomagActivo ? 18 : 0 }}
                transition={{ type: 'spring', stiffness: 520, damping: 32 }}
                className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full shadow-sm ${
                  fomagActivo ? 'bg-white' : 'bg-graphite dark:bg-stone-400'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Bloque Inferior Fijo: Botón Maestro */}
        <motion.button
          whileTap={{ scale: totalPendientes > 0 && !estaProcesando ? 0.985 : 1 }}
          type="button"
          onClick={onEjecutar}
          disabled={totalPendientes === 0 || estaProcesando}
          className="relative w-full overflow-hidden rounded-xl bg-ink dark:bg-[#F2F0EA] text-porcelain dark:text-carbon-950 py-3 px-4 text-xs font-semibold tracking-tight shadow-sm transition-all hover:opacity-95 disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
        >
          {estaProcesando && (
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${progresoPorcentaje}%` }}
              className="absolute inset-y-0 left-0 bg-forest-600/35 dark:bg-forest-600/25"
            />
          )}
          <div className="relative z-10 flex items-center justify-between gap-2">
            <span>
              {estaProcesando
                ? 'Procesando lote...'
                : totalPendientes > 0
                ? 'Ejecutar renombramiento'
                : 'Sin facturas pendientes'}
            </span>
            <span className="font-mono text-[11px] px-2.5 py-0.5 rounded-full bg-white/15 dark:bg-black/10 shrink-0">
              {totalPendientes}
            </span>
          </div>
        </motion.button>
      </div>
    </SpotlightCard>
  );
};
