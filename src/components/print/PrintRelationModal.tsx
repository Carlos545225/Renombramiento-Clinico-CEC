/**
 * ============================================================================
 * COMPONENTE: NOTIFICACIÓN POST-ENVÍO Y SELECTOR DE IMPRESIÓN ADAPTABLE
 * ============================================================================
 * Paso 1: Pregunta "¿Desea imprimir la relación?" (Sí / No) tras enviar carpeta.
 * Paso 2: Al elegir "Sí", permite elegir impresora vinculada, tipo de hoja
 *         (Carta, Oficio, A4, Media Carta, Legal, Tabloide), orientación y
 *         cantidad de hojas/copias, adaptando la tabla automáticamente al papel.
 */

import React, { useState, useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Printer,
  FileDown,
  Check,
  X,
  Minus,
  Plus,
  RefreshCw,
  Loader2,
  FileSpreadsheet,
} from 'lucide-react';
import type {
  ItemFactura,
  OrientacionHojaImpresion,
  TipoHojaImpresion,
} from '../../types/clinical';
import {
  CATALOGO_HOJAS_IMPRESION,
  estimarHojasCartaRelacion,
  obtenerImpresorasSistema,
} from '../../services/fileService';
import { SlidingTabs } from '../ui/SlidingTabs';

const ORDEN_TIPOS_HOJA: TipoHojaImpresion[] = [
  'CARTA',
  'OFICIO',
  'A4',
  'MEDIA_CARTA',
  'LEGAL',
  'TABLOIDE',
];

interface PrintRelationModalProps {
  abierto: boolean;
  modoDirecto?: boolean;
  onCerrar: () => void;
  rutaCarpetaPrincipal: string;
  rutaDestinoEnviada: string;
  nit: string;
  items: ItemFactura[];
  impresoraPreferida: string;
  tipoHojaPreferida: TipoHojaImpresion;
  orientacionPreferida: OrientacionHojaImpresion;
  dobleCaraPreferida: boolean;
  estaImprimiendo: boolean;
  estaGuardandoPdf?: boolean;
  onCambiarPreferenciasImpresion: (prefs: {
    impresora?: string;
    tipoHoja?: TipoHojaImpresion;
    orientacion?: OrientacionHojaImpresion;
    dobleCara?: boolean;
  }) => void;
  onConfirmarImpresion: (opciones: {
    impresora: string;
    tipoHoja: TipoHojaImpresion;
    orientacion: OrientacionHojaImpresion;
    dobleCara: boolean;
    copias: number;
    limiteHojasPorCopia?: number;
  }) => Promise<boolean>;
  onGuardarPdf: (opciones: {
    tipoHoja: TipoHojaImpresion;
    orientacion: OrientacionHojaImpresion;
    limiteHojasPorCopia?: number;
  }) => Promise<boolean>;
}

export const PrintRelationModal: React.FC<PrintRelationModalProps> = ({
  abierto,
  modoDirecto = false,
  onCerrar,
  rutaCarpetaPrincipal,
  rutaDestinoEnviada,
  items,
  impresoraPreferida,
  tipoHojaPreferida,
  orientacionPreferida,
  dobleCaraPreferida,
  estaImprimiendo,
  estaGuardandoPdf = false,
  onCambiarPreferenciasImpresion,
  onConfirmarImpresion,
  onGuardarPdf,
}) => {
  const [paso, setPaso] = useState<'PREGUNTA' | 'CONFIGURACION'>('PREGUNTA');
  const [impresoras, setImpresoras] = useState<string[]>([]);
  const [impresoraPredeterminada, setImpresoraPredeterminada] = useState<string>('');
  const [impresoraElegida, setImpresoraElegida] = useState<string>(impresoraPreferida || '');
  const [tipoHoja, setTipoHoja] = useState<TipoHojaImpresion>(tipoHojaPreferida || 'CARTA');
  const [orientacion, setOrientacion] = useState<OrientacionHojaImpresion>(
    orientacionPreferida || 'AUTO'
  );
  const [dobleCara, setDobleCara] = useState<boolean>(Boolean(dobleCaraPreferida));
  const [cargandoImpresoras, setCargandoImpresoras] = useState<boolean>(false);
  const [cantidadCopias, setCantidadCopias] = useState<number>(1);
  const [limitarHojas, setLimitarHojas] = useState<boolean>(false);
  const [hojasMaximasPorCopia, setHojasMaximasPorCopia] = useState<number>(1);
  const [impresionExitosa, setImpresionExitosa] = useState<boolean>(false);
  const [pdfGuardadoExitoso, setPdfGuardadoExitoso] = useState<boolean>(false);
  const ocupadoAccion = estaImprimiendo || estaGuardandoPdf;

  const infoHojaActual =
    CATALOGO_HOJAS_IMPRESION[tipoHoja] || CATALOGO_HOJAS_IMPRESION.CARTA;

  const hojasPorRelacion = useMemo(
    () =>
      estimarHojasCartaRelacion(
        items,
        rutaCarpetaPrincipal,
        tipoHoja,
        orientacion
      ),
    [items, rutaCarpetaPrincipal, tipoHoja, orientacion]
  );

  const cargarListaImpresoras = async () => {
    setCargandoImpresoras(true);
    try {
      const info = await obtenerImpresorasSistema();
      setImpresoras(info.impresoras);
      setImpresoraPredeterminada(info.impresoraPredeterminada);

      setImpresoraElegida((actual) => {
        if (actual && info.impresoras.includes(actual)) return actual;
        if (impresoraPreferida && info.impresoras.includes(impresoraPreferida)) {
          return impresoraPreferida;
        }
        if (
          info.impresoraPredeterminada &&
          info.impresoras.includes(info.impresoraPredeterminada)
        ) {
          return info.impresoraPredeterminada;
        }
        return info.impresoras[0] || '';
      });
    } finally {
      setCargandoImpresoras(false);
    }
  };

  useEffect(() => {
    if (abierto) {
      setPaso(modoDirecto ? 'CONFIGURACION' : 'PREGUNTA');
      setTipoHoja(tipoHojaPreferida || 'CARTA');
      setOrientacion(orientacionPreferida || 'AUTO');
      setDobleCara(Boolean(dobleCaraPreferida));
      setCantidadCopias(1);
      setLimitarHojas(false);
      setImpresionExitosa(false);
      setPdfGuardadoExitoso(false);
      void cargarListaImpresoras();
    }
  }, [abierto, modoDirecto]);

  useEffect(() => {
    setHojasMaximasPorCopia(hojasPorRelacion);
  }, [hojasPorRelacion]);

  const paginasEfectivasPorCopia = limitarHojas
    ? Math.min(hojasPorRelacion, Math.max(1, hojasMaximasPorCopia))
    : hojasPorRelacion;
  const hojasFisicasPorCopia = dobleCara
    ? Math.ceil(paginasEfectivasPorCopia / 2)
    : paginasEfectivasPorCopia;
  const totalHojasFisicas = hojasFisicasPorCopia * Math.max(1, cantidadCopias);

  const manejarElegirSi = () => {
    setPaso('CONFIGURACION');
    if (impresoras.length === 0 && !cargandoImpresoras) {
      void cargarListaImpresoras();
    }
  };

  const manejarImprimir = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!impresoraElegida || estaImprimiendo) return;
    onCambiarPreferenciasImpresion({
      impresora: impresoraElegida,
      tipoHoja,
      orientacion,
      dobleCara,
    });

    const ok = await onConfirmarImpresion({
      impresora: impresoraElegida,
      tipoHoja,
      orientacion,
      dobleCara,
      copias: Math.max(1, cantidadCopias),
      limiteHojasPorCopia: limitarHojas ? paginasEfectivasPorCopia : 0,
    });

    if (ok) {
      setImpresionExitosa(true);
      setTimeout(() => {
        setImpresionExitosa(false);
        onCerrar();
      }, 950);
    }
  };

  const manejarGuardarComoPdf = async () => {
    if (ocupadoAccion || items.length === 0) return;
    onCambiarPreferenciasImpresion({
      tipoHoja,
      orientacion,
      dobleCara,
    });

    const ok = await onGuardarPdf({
      tipoHoja,
      orientacion,
      limiteHojasPorCopia: limitarHojas ? paginasEfectivasPorCopia : 0,
    });

    if (ok) {
      setPdfGuardadoExitoso(true);
      setTimeout(() => {
        setPdfGuardadoExitoso(false);
        onCerrar();
      }, 950);
    }
  };

  return (
    <AnimatePresence>
      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          {/* Fondo difuminado */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              if (!ocupadoAccion) onCerrar();
            }}
            className="fixed inset-0 bg-ink/30 dark:bg-black/60 backdrop-blur-[3px]"
          />

          {/* Tarjeta modal centrada */}
          <motion.div
            layout
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="relative z-10 w-full max-w-lg rounded-2xl bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 shadow-2xl overflow-hidden text-xs"
          >
            {paso === 'PREGUNTA' ? (
              /* PASO 1: Notificación "¿Desea imprimir la relación?" */
              <div className="p-6 space-y-5">
                <div className="flex items-start gap-3.5">
                  <div className="w-10 h-10 rounded-2xl bg-forest-50 dark:bg-forest-600/20 border border-forest-600/25 flex items-center justify-center text-forest-700 dark:text-forest-400 shrink-0">
                    <Printer className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-sm font-semibold text-ink dark:text-[#F2F0EA]">
                      ¿Desea imprimir o guardar la relación?
                    </h3>
                    <p className="text-xs text-graphite dark:text-stone-400 leading-relaxed">
                      Las facturas ya fueron enviadas correctamente. Puedes imprimir la relación en papel o guardarla directamente como PDF con los espacios de firma.
                    </p>
                  </div>
                </div>

                {rutaDestinoEnviada && (
                  <div className="rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 px-3.5 py-2.5 flex items-center gap-2 font-mono text-[11px] text-graphite dark:text-stone-300">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-forest-600 dark:text-forest-400 shrink-0" />
                    <span className="truncate" title={rutaDestinoEnviada}>
                      {items.length} {items.length === 1 ? 'factura' : 'facturas'} ·{' '}
                      {hojasPorRelacion}{' '}
                      {hojasPorRelacion === 1
                        ? `hoja ${infoHojaActual.etiqueta}`
                        : `hojas ${infoHojaActual.etiqueta}`}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={ocupadoAccion}
                    onClick={onCerrar}
                    className="px-4 py-2.5 rounded-xl bg-alabaster dark:bg-carbon-950 hover:bg-stone-200/70 dark:hover:bg-carbon-800 border border-stonehair dark:border-carbon-800 font-semibold text-graphite dark:text-stone-300 transition-colors disabled:opacity-40"
                  >
                    No
                  </button>
                  <button
                    type="button"
                    disabled={ocupadoAccion || items.length === 0}
                    onClick={() => void manejarGuardarComoPdf()}
                    className="px-4 py-2.5 rounded-xl bg-alabaster dark:bg-carbon-850 hover:bg-stone-200/70 dark:hover:bg-carbon-800 border border-stonehair dark:border-carbon-700 text-ink dark:text-[#F2F0EA] font-semibold shadow-sm transition-colors flex items-center gap-1.5 disabled:opacity-40"
                  >
                    {estaGuardandoPdf ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-forest-600" />
                        <span>Guardando PDF...</span>
                      </>
                    ) : (
                      <>
                        <FileDown className="w-3.5 h-3.5 text-forest-600 dark:text-forest-400" />
                        <span>Guardar PDF</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={ocupadoAccion}
                    onClick={manejarElegirSi}
                    className="px-5 py-2.5 rounded-xl bg-forest-600 hover:bg-forest-700 text-white font-semibold shadow-sm transition-colors flex items-center gap-2 disabled:opacity-40"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Sí, imprimir</span>
                  </button>
                </div>
              </div>
            ) : (
              /* PASO 2: Selección de impresora, tipo de hoja y cantidad */
              <form onSubmit={manejarImprimir} className="flex flex-col">
                <div className="flex items-center justify-between px-6 py-4 border-b border-stonehair dark:border-carbon-800">
                  <div className="flex items-center gap-2.5">
                    <Printer className="w-4 h-4 text-forest-600 dark:text-forest-400" />
                    <h3 className="text-sm font-semibold text-ink dark:text-[#F2F0EA]">
                      Configurar impresión de la relación
                    </h3>
                  </div>
                  <button
                    type="button"
                    disabled={estaImprimiendo}
                    onClick={onCerrar}
                    className="p-1.5 rounded-full hover:bg-alabaster dark:hover:bg-carbon-800 text-graphite dark:text-stone-400 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="px-6 py-4 space-y-4 max-h-[72vh] overflow-y-auto">
                  {/* 1. Lista de impresoras vinculadas al computador */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="font-semibold text-ink dark:text-stone-200">
                        Impresora destino
                      </label>
                      <button
                        type="button"
                        disabled={cargandoImpresoras || estaImprimiendo}
                        onClick={() => void cargarListaImpresoras()}
                        className="inline-flex items-center gap-1 text-[11px] text-graphite hover:text-ink dark:hover:text-white transition-colors"
                        title="Actualizar impresoras del equipo"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${cargandoImpresoras ? 'animate-spin' : ''}`}
                        />
                        <span>Actualizar</span>
                      </button>
                    </div>

                    {cargandoImpresoras ? (
                      <div className="rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 px-3.5 py-3 flex items-center gap-2 text-graphite dark:text-stone-400">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-forest-600" />
                        <span>Buscando impresoras vinculadas al computador...</span>
                      </div>
                    ) : impresoras.length === 0 ? (
                      <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300/60 px-3.5 py-3 text-amber-800 dark:text-amber-300">
                        No se detectaron impresoras instaladas en Windows.
                      </div>
                    ) : (
                      <div className="rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 divide-y divide-stonehair/70 dark:divide-carbon-800 max-h-36 overflow-y-auto">
                        {impresoras.map((imp) => {
                          const activa = imp === impresoraElegida;
                          const esDefault = imp === impresoraPredeterminada;
                          return (
                            <button
                              key={imp}
                              type="button"
                              disabled={estaImprimiendo}
                              onClick={() => {
                                setImpresoraElegida(imp);
                                onCambiarPreferenciasImpresion({ impresora: imp });
                              }}
                              className={`w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left transition-colors ${
                                activa
                                  ? 'bg-forest-50 dark:bg-forest-600/20 text-forest-700 dark:text-forest-400 font-semibold'
                                  : 'text-ink dark:text-stone-200 hover:bg-porcelain dark:hover:bg-carbon-900'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Printer className="w-3.5 h-3.5 shrink-0 opacity-80" />
                                <span className="truncate font-mono text-[11px]">{imp}</span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {esDefault && (
                                  <span className="px-1.5 py-0.5 rounded bg-porcelain dark:bg-carbon-850 border border-stonehair dark:border-carbon-800 text-[9px] text-graphite dark:text-stone-400 font-normal">
                                    Predeterminada
                                  </span>
                                )}
                                {activa && <Check className="w-3.5 h-3.5 shrink-0" />}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 2. Selector de Tipo de Hoja (con adaptación automática de contenido) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="font-semibold text-ink dark:text-stone-200">
                        Tipo de hoja
                      </label>
                      <span className="font-mono text-[10px] text-graphite dark:text-stone-400">
                        {infoHojaActual.dimensionesCm}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {ORDEN_TIPOS_HOJA.map((idHoja) => {
                        const meta = CATALOGO_HOJAS_IMPRESION[idHoja];
                        const seleccionada = tipoHoja === idHoja;
                        return (
                          <button
                            key={idHoja}
                            type="button"
                            disabled={estaImprimiendo}
                            onClick={() => {
                              setTipoHoja(idHoja);
                              onCambiarPreferenciasImpresion({ tipoHoja: idHoja });
                            }}
                            className={`px-2.5 py-2 rounded-xl border text-left transition-all ${
                              seleccionada
                                ? 'bg-forest-50 dark:bg-forest-600/20 border-forest-600 text-forest-700 dark:text-forest-400 shadow-sm'
                                : 'bg-alabaster dark:bg-carbon-950 border-stonehair dark:border-carbon-800 text-ink dark:text-stone-200 hover:bg-porcelain dark:hover:bg-carbon-900'
                            }`}
                          >
                            <span className="font-semibold text-[11px] block truncate">
                              {meta.etiqueta}
                            </span>
                            <span className="font-mono text-[9.5px] opacity-75 block truncate">
                              {meta.dimensionesCm}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 3. Orientación adaptable */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink dark:text-stone-200">
                      Orientación en hoja
                    </span>
                    <SlidingTabs
                      idGrupo="orientacion-impresion"
                      compacto
                      valorActivo={orientacion}
                      disabled={estaImprimiendo}
                      onChange={(v) => {
                        const nueva = v as OrientacionHojaImpresion;
                        setOrientacion(nueva);
                        onCambiarPreferenciasImpresion({ orientacion: nueva });
                      }}
                      opciones={[
                        { valor: 'AUTO', etiqueta: 'Automática' },
                        { valor: 'VERTICAL', etiqueta: 'Vertical' },
                        { valor: 'HORIZONTAL', etiqueta: 'Horizontal' },
                      ]}
                    />
                  </div>

                  {/* 3b. Selector 1 sola cara vs Doble cara */}
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 px-3.5 py-2">
                    <div className="min-w-0">
                      <span className="font-semibold text-ink dark:text-stone-200 block">
                        Caras por hoja
                      </span>
                      <span className="text-[10px] text-graphite dark:text-stone-400 block">
                        {dobleCara
                          ? 'Imprime por ambos lados de la hoja'
                          : 'Imprime solo por el frente (1 cara)'}
                      </span>
                    </div>

                    <SlidingTabs
                      idGrupo="modo-caras-impresion"
                      compacto
                      valorActivo={dobleCara ? 'DOBLE' : 'UNA'}
                      disabled={estaImprimiendo}
                      onChange={(v) => {
                        const activarDoble = v === 'DOBLE';
                        setDobleCara(activarDoble);
                        onCambiarPreferenciasImpresion({ dobleCara: activarDoble });
                      }}
                      opciones={[
                        { valor: 'UNA', etiqueta: '1 cara' },
                        { valor: 'DOBLE', etiqueta: 'Doble cara' },
                      ]}
                    />
                  </div>

                  {/* 4. Cantidad de copias / hojas a imprimir */}
                  <div className="space-y-1.5">
                    <label className="block font-semibold text-ink dark:text-stone-200">
                      Cantidad de copias / juegos a imprimir
                    </label>

                    <div className="flex items-center justify-between gap-3 rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 px-3.5 py-2">
                      <div className="flex items-center gap-1.5">
                        {[1, 2, 3].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            disabled={estaImprimiendo}
                            onClick={() => setCantidadCopias(preset)}
                            className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-semibold border transition-colors ${
                              cantidadCopias === preset
                                ? 'bg-forest-600 border-forest-600 text-white'
                                : 'bg-porcelain dark:bg-carbon-900 border-stonehair dark:border-carbon-800 text-graphite dark:text-stone-300 hover:text-ink'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={estaImprimiendo || cantidadCopias <= 1}
                          onClick={() => setCantidadCopias((c) => Math.max(1, c - 1))}
                          className="p-1.5 rounded-lg bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 text-ink dark:text-stone-200 disabled:opacity-35"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={50}
                          disabled={estaImprimiendo}
                          value={cantidadCopias}
                          onChange={(e) =>
                            setCantidadCopias(
                              Math.min(
                                50,
                                Math.max(1, Number.parseInt(e.target.value || '1', 10) || 1)
                              )
                            )
                          }
                          className="w-14 text-center rounded-lg bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 py-1 font-mono font-semibold text-ink dark:text-[#F2F0EA] outline-none focus:border-forest-600"
                        />
                        <button
                          type="button"
                          disabled={estaImprimiendo || cantidadCopias >= 50}
                          onClick={() => setCantidadCopias((c) => Math.min(50, c + 1))}
                          className="p-1.5 rounded-lg bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 text-ink dark:text-stone-200 disabled:opacity-35"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Si la relación ocupa más de 1 página en el papel elegido, permitir limitar hojas */}
                  {hojasPorRelacion > 1 && (
                    <div className="rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 px-3.5 py-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-graphite dark:text-stone-300">
                          Ocupación en {infoHojaActual.etiqueta}: {hojasPorRelacion} páginas
                        </span>
                        <button
                          type="button"
                          onClick={() => setLimitarHojas((v) => !v)}
                          className="text-[11px] font-semibold text-forest-700 dark:text-forest-400 hover:underline"
                        >
                          {limitarHojas ? 'Imprimir todas' : 'Limitar hojas'}
                        </button>
                      </div>

                      {limitarHojas && (
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] text-graphite dark:text-stone-400">
                            Imprimir solo las primeras:
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={hojasPorRelacion}
                            value={hojasMaximasPorCopia}
                            onChange={(e) =>
                              setHojasMaximasPorCopia(
                                Math.min(
                                  hojasPorRelacion,
                                  Math.max(1, Number.parseInt(e.target.value || '1', 10) || 1)
                                )
                              )
                            }
                            className="w-16 text-center rounded-lg bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 py-1 font-mono font-semibold text-ink dark:text-[#F2F0EA]"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Resumen de ajuste inteligente a la hoja elegida */}
                  <div className="rounded-xl bg-forest-50/70 dark:bg-forest-600/15 border border-forest-600/20 px-3.5 py-2.5 flex items-center justify-between gap-2 text-[11px] text-forest-700 dark:text-forest-400">
                    <span>
                      Hoja <strong>{infoHojaActual.etiqueta}</strong> · Contenido autoajustado
                    </span>
                    <span className="font-mono font-semibold">
                      Total: {totalHojasFisicas} {totalHojasFisicas === 1 ? 'hoja' : 'hojas'}
                    </span>
                  </div>

                  {(impresionExitosa || pdfGuardadoExitoso) && (
                    <motion.div
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="rounded-xl bg-forest-600 text-white px-3.5 py-2.5 font-medium flex items-center gap-2"
                    >
                      <Check className="w-4 h-4" />
                      <span>
                        {pdfGuardadoExitoso
                          ? 'Relación guardada en PDF correctamente'
                          : 'Enviado a la cola de impresión correctamente'}
                      </span>
                    </motion.div>
                  )}
                </div>

                <div className="px-6 py-4 border-t border-stonehair dark:border-carbon-800 bg-porcelain dark:bg-carbon-900 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={ocupadoAccion}
                    onClick={onCerrar}
                    className="px-3.5 py-2 rounded-xl text-graphite hover:bg-alabaster dark:hover:bg-carbon-850 font-medium disabled:opacity-40"
                  >
                    Cancelar
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={ocupadoAccion || items.length === 0}
                      onClick={() => void manejarGuardarComoPdf()}
                      className="px-4 py-2 rounded-xl bg-alabaster dark:bg-carbon-850 hover:bg-stone-200/70 dark:hover:bg-carbon-800 border border-stonehair dark:border-carbon-700 text-ink dark:text-[#F2F0EA] font-semibold shadow-sm flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      title="Guardar la relación en un archivo PDF sin imprimir en papel"
                    >
                      {estaGuardandoPdf ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-forest-600" />
                          <span>Guardando PDF...</span>
                        </>
                      ) : (
                        <>
                          <FileDown className="w-3.5 h-3.5 text-forest-600 dark:text-forest-400" />
                          <span>Guardar PDF</span>
                        </>
                      )}
                    </button>

                    <button
                      type="submit"
                      disabled={!impresoraElegida || ocupadoAccion || items.length === 0}
                      className="px-5 py-2 rounded-xl bg-ink dark:bg-[#F2F0EA] text-porcelain dark:text-carbon-950 font-semibold shadow-sm hover:opacity-90 flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {estaImprimiendo ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Enviando a impresora...</span>
                        </>
                      ) : (
                        <>
                          <Printer className="w-3.5 h-3.5" />
                          <span>
                            Imprimir ({totalHojasFisicas}{' '}
                            {totalHojasFisicas === 1 ? 'hoja' : 'hojas'})
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
