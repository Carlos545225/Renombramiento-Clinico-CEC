/**
 * ============================================================================
 * COMPONENTE: PANEL DE ENVÍO DE CARPETA PRINCIPAL Y SUBCARPETAS
 * ============================================================================
 * Permite pegar o seleccionar la ruta destino donde se enviará una copia íntegra
 * de la carpeta revisada (conservando su carpeta principal y todas sus subcarpetas).
 */

import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  X,
  Send,
  Printer,
  FolderOpen,
  FolderTree,
  Check,
  AlertTriangle,
  Clock,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import { seleccionarCarpetaDestinoEnvio } from '../../services/fileService';

interface SendFolderModalProps {
  abierto: boolean;
  onCerrar: () => void;
  rutaOrigen: string;
  rutaDestinoGuardada: string;
  rutasDestinoRecientes: string[];
  totalFacturas: number;
  totalPendientes: number;
  estaEnviando: boolean;
  estaProcesando: boolean;
  estaImprimiendo?: boolean;
  onCambiarRutaDestino: (nuevaRutaDestino: string) => void;
  onEnviarCopia: (rutaDestino: string) => Promise<boolean>;
  onProcesarYEnviar: (rutaDestino: string) => Promise<boolean>;
  onAbrirImpresion: () => void;
}

function obtenerNombreCarpetaPrincipal(ruta: string): string {
  const limpia = (ruta || '').trim().replace(/[\\/]+$/, '');
  if (!limpia) return '';
  const partes = limpia.split(/[\\/]/);
  return partes[partes.length - 1] || limpia;
}

export const SendFolderModal: React.FC<SendFolderModalProps> = ({
  abierto,
  onCerrar,
  rutaOrigen,
  rutaDestinoGuardada,
  rutasDestinoRecientes,
  totalFacturas,
  totalPendientes,
  estaEnviando,
  estaProcesando,
  estaImprimiendo = false,
  onCambiarRutaDestino,
  onEnviarCopia,
  onProcesarYEnviar,
  onAbrirImpresion,
}) => {
  const [rutaDestino, setRutaDestino] = useState<string>(rutaDestinoGuardada || '');
  const [envioCompletado, setEnvioCompletado] = useState<boolean>(false);

  useEffect(() => {
    if (abierto) {
      setRutaDestino((prev) => prev || rutaDestinoGuardada || '');
      setEnvioCompletado(false);
    }
  }, [abierto, rutaDestinoGuardada]);

  const nombreCarpetaPrincipal = obtenerNombreCarpetaPrincipal(rutaOrigen);
  const destinoLimpio = rutaDestino.trim().replace(/[\\/]+$/, '');
  const separador = destinoLimpio.includes('/') ? '/' : '\\';
  const rutaFinalProyectada =
    destinoLimpio && nombreCarpetaPrincipal
      ? `${destinoLimpio}${separador}${nombreCarpetaPrincipal}`
      : '';

  const ocupada = estaEnviando || estaProcesando;
  const puedeEnviar = Boolean(rutaOrigen.trim() && destinoLimpio && !ocupada);

  const manejarExaminarDestino = async () => {
    const elegida = await seleccionarCarpetaDestinoEnvio();
    if (elegida) {
      setRutaDestino(elegida);
      onCambiarRutaDestino(elegida);
    }
  };

  const manejarConfirmarEnvio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeEnviar) return;
    onCambiarRutaDestino(rutaDestino.trim());
    const ok = await onEnviarCopia(rutaDestino.trim());
    if (ok) {
      setEnvioCompletado(true);
      setTimeout(() => {
        setEnvioCompletado(false);
        onCerrar();
      }, 900);
    }
  };

  const manejarRenombrarYEnviarClick = async () => {
    if (!puedeEnviar) return;
    onCambiarRutaDestino(rutaDestino.trim());
    const ok = await onProcesarYEnviar(rutaDestino.trim());
    if (ok) {
      setEnvioCompletado(true);
      setTimeout(() => {
        setEnvioCompletado(false);
        onCerrar();
      }, 900);
    }
  };

  return (
    <AnimatePresence>
      {abierto && (
        <div className="fixed inset-0 z-50 flex justify-end">
          {/* Fondo translúcido */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              if (!ocupada) onCerrar();
            }}
            className="fixed inset-0 bg-ink/20 dark:bg-black/50 backdrop-blur-[2px]"
          />

          {/* Panel lateral deslizante */}
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 36 }}
            className="relative z-10 w-full max-w-md h-full bg-porcelain dark:bg-carbon-900 border-l border-stonehair dark:border-carbon-800 shadow-2xl flex flex-col"
          >
            {/* Cabecera */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-stonehair dark:border-carbon-800 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-forest-50 dark:bg-forest-600/20 border border-forest-600/25 flex items-center justify-center text-forest-700 dark:text-forest-400">
                  <Send className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-ink dark:text-[#F2F0EA]">
                    Enviar carpeta revisada
                  </h2>
                  <p className="text-[11px] text-graphite dark:text-stone-400">
                    Copia íntegra de carpeta principal y subcarpetas
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={ocupada}
                onClick={onCerrar}
                className="p-1.5 rounded-full hover:bg-alabaster dark:hover:bg-carbon-800 text-graphite dark:text-stone-400 transition-colors disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={manejarConfirmarEnvio}
              className="flex-1 min-h-0 flex flex-col text-xs"
            >
              <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-5">
                {/* 1. Carpeta revisada de origen */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold text-ink dark:text-stone-200">
                      Carpeta revisada (origen)
                    </label>
                    {totalFacturas > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 font-mono text-[10px] text-forest-700 dark:text-forest-400">
                        {totalFacturas} {totalFacturas === 1 ? 'factura' : 'facturas'}
                      </span>
                    )}
                  </div>

                  {rutaOrigen.trim() ? (
                    <div className="rounded-2xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 p-3.5 space-y-1.5">
                      <div className="flex items-center gap-2 font-mono font-semibold text-ink dark:text-[#F2F0EA]">
                        <FolderTree className="w-4 h-4 text-forest-600 dark:text-forest-400 shrink-0" />
                        <span className="truncate">{nombreCarpetaPrincipal}</span>
                      </div>
                      <p
                        className="font-mono text-[11px] text-graphite dark:text-stone-400 break-all"
                        title={rutaOrigen}
                      >
                        {rutaOrigen}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-300/60 dark:border-amber-700/40 px-3.5 py-3 text-amber-800 dark:text-amber-300 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        Primero seleccione o escanee la carpeta de facturas en el panel principal.
                      </span>
                    </div>
                  )}
                </div>

                {/* 2. Campo para pegar o elegir la ruta donde será enviada */}
                <div className="space-y-2">
                  <label
                    htmlFor="campo-ruta-envio"
                    className="block font-semibold text-ink dark:text-stone-200"
                  >
                    Ruta donde será enviada
                  </label>

                  <div className="flex gap-2">
                    <input
                      id="campo-ruta-envio"
                      type="text"
                      required
                      disabled={ocupada}
                      value={rutaDestino}
                      onChange={(e) => {
                        setRutaDestino(e.target.value);
                        onCambiarRutaDestino(e.target.value);
                      }}
                      placeholder="Pegue aquí la ruta (ej: D:\Enviados o \\Servidor\Radicacion)"
                      className="flex-1 rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 focus:border-forest-600 dark:focus:border-forest-400 px-3.5 py-2.5 font-mono text-ink dark:text-[#F2F0EA] placeholder-graphite/60 outline-none transition-colors"
                    />
                    <button
                      type="button"
                      disabled={ocupada}
                      onClick={manejarExaminarDestino}
                      className="px-3.5 py-2.5 rounded-xl bg-alabaster dark:bg-carbon-950 hover:bg-stone-200/70 dark:hover:bg-carbon-800 border border-stonehair dark:border-carbon-800 font-medium text-ink dark:text-stone-200 flex items-center gap-1.5 shrink-0 transition-colors disabled:opacity-50"
                      title="Seleccionar carpeta destino en Windows"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-graphite dark:text-stone-400" />
                      <span>Examinar</span>
                    </button>
                  </div>

                  {/* Rutas de envío usadas recientemente */}
                  {rutasDestinoRecientes.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center gap-1.5 text-[10px] text-graphite dark:text-stone-400">
                        <Clock className="w-3 h-3" />
                        <span>Destinos guardados en este equipo</span>
                      </div>
                      <div className="rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 divide-y divide-stonehair/70 dark:divide-carbon-800 max-h-32 overflow-y-auto">
                        {rutasDestinoRecientes.map((rutaRec, idx) => (
                          <button
                            key={`${rutaRec}-${idx}`}
                            type="button"
                            disabled={ocupada}
                            onClick={() => {
                              setRutaDestino(rutaRec);
                              onCambiarRutaDestino(rutaRec);
                            }}
                            className={`w-full text-left px-3 py-2 font-mono text-[11px] transition-colors truncate block ${
                              rutaRec.toLowerCase() === rutaDestino.trim().toLowerCase()
                                ? 'bg-forest-50/80 dark:bg-forest-600/15 text-forest-700 dark:text-forest-400 font-medium'
                                : 'text-graphite dark:text-stone-300 hover:bg-porcelain dark:hover:bg-carbon-900 hover:text-ink dark:hover:text-white'
                            }`}
                            title={rutaRec}
                          >
                            {rutaRec}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 3. Vista previa de la estructura que se copiará */}
                {rutaFinalProyectada && (
                  <div className="rounded-2xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 p-3.5 space-y-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-graphite dark:text-stone-400 block">
                      Destino final de la copia
                    </span>
                    <div className="font-mono text-[11px] text-forest-700 dark:text-forest-400 font-semibold break-all flex items-start gap-1.5">
                      <ArrowRight className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{rutaFinalProyectada}</span>
                    </div>
                    <p className="text-[11px] text-graphite dark:text-stone-400">
                      Se conservará la carpeta original y se pegará una copia completa con la carpeta principal y todas sus subcarpetas de facturas.
                    </p>
                  </div>
                )}

                {/* 4. Aviso preventivo si aún hay renombramientos pendientes sin ejecutar */}
                {totalPendientes > 0 && rutaOrigen.trim() && (
                  <div className="rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300/70 dark:border-amber-700/50 p-3.5 space-y-2.5">
                    <div className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <span className="font-semibold block">
                          Hay {totalPendientes}{' '}
                          {totalPendientes === 1 ? 'carpeta pendiente' : 'carpetas pendientes'} por renombrar
                        </span>
                        <span className="text-[11px] opacity-90 block">
                          Puedes ejecutar primero el renombramiento y enviar la copia automáticamente, o enviar la carpeta tal como está ahora.
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!puedeEnviar}
                      onClick={manejarRenombrarYEnviarClick}
                      className="w-full py-2 px-3 rounded-xl bg-forest-600 hover:bg-forest-700 text-white font-semibold text-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-40"
                    >
                      {ocupada ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>Renombrar pendientes y enviar copia</span>
                    </button>
                  </div>
                )}

                {envioCompletado && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl bg-forest-50 dark:bg-forest-600/20 border border-forest-600/25 px-3.5 py-2.5 text-forest-700 dark:text-forest-400 font-medium flex items-center gap-2"
                  >
                    <Check className="w-4 h-4" />
                    <span>Carpeta copiada y enviada correctamente</span>
                  </motion.div>
                )}
              </div>

              {/* Pie de acciones */}
              <div className="shrink-0 px-6 py-4 border-t border-stonehair dark:border-carbon-800 bg-porcelain dark:bg-carbon-900 flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={ocupada || estaImprimiendo}
                  onClick={onCerrar}
                  className="px-3.5 py-2 rounded-xl text-graphite hover:bg-alabaster dark:hover:bg-carbon-850 font-medium disabled:opacity-40"
                >
                  Cerrar
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={totalFacturas === 0 || ocupada || estaImprimiendo}
                    onClick={onAbrirImpresion}
                    className="px-3.5 py-2 rounded-xl bg-alabaster dark:bg-carbon-850 hover:bg-stone-200/70 dark:hover:bg-carbon-800 border border-stonehair dark:border-carbon-700 text-ink dark:text-[#F2F0EA] font-semibold shadow-sm flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    title="Volver a imprimir la relación de facturas sin reenviar la carpeta"
                  >
                    <Printer className="w-3.5 h-3.5 text-forest-600 dark:text-forest-400" />
                    <span>Imprimir</span>
                  </button>

                  <button
                    type="submit"
                    disabled={!puedeEnviar || estaImprimiendo}
                    className="px-4 py-2 rounded-xl bg-ink dark:bg-[#F2F0EA] text-porcelain dark:text-carbon-950 font-semibold shadow-sm hover:opacity-90 flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {estaEnviando ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Copiando carpetas...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>{totalPendientes > 0 ? 'Enviar tal cual' : 'Enviar copia'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};
