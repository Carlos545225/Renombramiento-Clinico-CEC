/**
 * ============================================================================
 * COMPONENTE: EDITOR DE LISTAS ORDENADAS PDX Y PDE + COMPRESIÓN OCR
 * ============================================================================
 * Permite alternar entre la lista parametrizada de PDX_NIT_FCXXXXXX.pdf y
 * la lista parametrizada de PDE_NIT_FCXXXXXX.pdf, conservando orden estricto.
 */

import React, { useState, useEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import { motion } from 'framer-motion';
import { Plus, ArrowUp, ArrowDown, X, Layers, Pencil, Check } from 'lucide-react';
import type {
  NivelCompresionPdx,
  TamanoHojaUnificacionPdf,
  TipoConsolidadoClinico,
} from '../../types/clinical';
import { normalizarEntradaListaPdx } from '../../services/pdxEngine';
import { SlidingTabs } from '../ui/SlidingTabs';

const TOKENS_DINAMICOS_LISTA = ['{FACTURA}', '{NIT}', '{PREFIJO}'];

export interface PdxListEditorHandle {
  /** Consolida cualquier texto escrito o en edición antes de guardar el formulario */
  obtenerListasConsolidadas: () => {
    listaNombresPdx: string[];
    listaNombresPde: string[];
    listaNombresCrc: string[];
    listaNombresOpf: string[];
  };
}

interface PdxListEditorProps {
  tabInicial?: TipoConsolidadoClinico;
  nitActual?: string;
  listaNombresPdx: string[];
  listaNombresPde: string[];
  listaNombresCrc: string[];
  listaNombresOpf: string[];
  nivelCompresion: NivelCompresionPdx;
  tamanoHoja: TamanoHojaUnificacionPdf;
  conservarOriginales: boolean;
  unirConExistente: boolean;
  escalaGrises: boolean;
  onCambiarListaPdx: (nuevaLista: string[]) => void;
  onCambiarListaPde: (nuevaLista: string[]) => void;
  onCambiarListaCrc: (nuevaLista: string[]) => void;
  onCambiarListaOpf: (nuevaLista: string[]) => void;
  onCambiarNivelCompresion: (nivel: NivelCompresionPdx) => void;
  onCambiarTamanoHoja: (tamano: TamanoHojaUnificacionPdf) => void;
  onCambiarConservarOriginales: (conservar: boolean) => void;
  onCambiarUnirConExistente: (unir: boolean) => void;
  onCambiarEscalaGrises: (escalaGrises: boolean) => void;
}

export const PdxListEditor = forwardRef<PdxListEditorHandle, PdxListEditorProps>(({
  tabInicial = 'PDX',
  nitActual = '',
  listaNombresPdx,
  listaNombresPde,
  listaNombresCrc,
  listaNombresOpf,
  nivelCompresion,
  tamanoHoja,
  conservarOriginales,
  unirConExistente,
  escalaGrises,
  onCambiarListaPdx,
  onCambiarListaPde,
  onCambiarListaCrc,
  onCambiarListaOpf,
  onCambiarNivelCompresion,
  onCambiarTamanoHoja,
  onCambiarConservarOriginales,
  onCambiarUnirConExistente,
  onCambiarEscalaGrises,
}, ref) => {
  const [tipoActivo, setTipoActivo] = useState<TipoConsolidadoClinico>(tabInicial);
  const [entrada, setEntrada] = useState('');
  const [indiceEditando, setIndiceEditando] = useState<number | null>(null);
  const [valorEditando, setValorEditando] = useState('');
  const inputAgregarRef = useRef<HTMLInputElement>(null);
  const inputEditarRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTipoActivo(tabInicial);
    setIndiceEditando(null);
  }, [tabInicial]);

  // Lista y manejador de la pestaña activa (PDX, PDE, CRC u OPF)
  const listaActual =
    tipoActivo === 'PDX'
      ? listaNombresPdx
      : tipoActivo === 'PDE'
      ? listaNombresPde
      : tipoActivo === 'CRC'
      ? listaNombresCrc
      : listaNombresOpf;
  const onCambiarActual =
    tipoActivo === 'PDX'
      ? onCambiarListaPdx
      : tipoActivo === 'PDE'
      ? onCambiarListaPde
      : tipoActivo === 'CRC'
      ? onCambiarListaCrc
      : onCambiarListaOpf;

  const consolidarListaActiva = (): { lista: string[]; cambio: boolean } => {
    const copiaActiva = [...listaActual];
    let cambio = false;

    // 1. Si había una fila en modo edición sin pulsar el check, aplicarla
    if (indiceEditando !== null && indiceEditando < copiaActiva.length) {
      const editadoNorm = normalizarEntradaListaPdx(valorEditando);
      if (editadoNorm) {
        const dup = copiaActiva.some(
          (item, i) => i !== indiceEditando && item.toLowerCase() === editadoNorm.toLowerCase()
        );
        if (!dup && copiaActiva[indiceEditando] !== editadoNorm) {
          copiaActiva[indiceEditando] = editadoNorm;
          cambio = true;
        }
      }
    }

    // 2. Si el usuario escribió un archivo/patrón en la caja de texto, incorporarlo
    if (entrada.trim()) {
      const fragmentos = entrada
        .split(/[\n,;]+/)
        .map((f) => normalizarEntradaListaPdx(f))
        .filter(Boolean);
      const existentes = new Set(copiaActiva.map((n) => n.toLowerCase()));
      for (const frag of fragmentos) {
        if (!existentes.has(frag.toLowerCase())) {
          existentes.add(frag.toLowerCase());
          copiaActiva.push(frag);
          cambio = true;
        }
      }
    }

    setEntrada('');
    setIndiceEditando(null);
    setValorEditando('');
    return { lista: copiaActiva, cambio };
  };

  useImperativeHandle(ref, () => ({
    obtenerListasConsolidadas: () => {
      const { lista: copiaActiva } = consolidarListaActiva();

      return {
        listaNombresPdx: tipoActivo === 'PDX' ? copiaActiva : listaNombresPdx,
        listaNombresPde: tipoActivo === 'PDE' ? copiaActiva : listaNombresPde,
        listaNombresCrc: tipoActivo === 'CRC' ? copiaActiva : listaNombresCrc,
        listaNombresOpf: tipoActivo === 'OPF' ? copiaActiva : listaNombresOpf,
      };
    },
  }));

  const agregarEntradas = () => {
    if (!entrada.trim()) return;
    const fragmentos = entrada
      .split(/[\n,;]+/)
      .map((f) => normalizarEntradaListaPdx(f))
      .filter(Boolean);

    if (fragmentos.length === 0) return;

    const existentesLower = new Set(listaActual.map((n) => n.toLowerCase()));
    const nuevos: string[] = [];

    for (const frag of fragmentos) {
      if (!existentesLower.has(frag.toLowerCase())) {
        existentesLower.add(frag.toLowerCase());
        nuevos.push(frag);
      }
    }

    if (nuevos.length > 0) {
      onCambiarActual([...listaActual, ...nuevos]);
    }
    setEntrada('');
  };

  const manejarKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      agregarEntradas();
    }
  };

  const moverItem = (indice: number, direccion: -1 | 1) => {
    const destino = indice + direccion;
    if (destino < 0 || destino >= listaActual.length) return;
    const copia = [...listaActual];
    const [elemento] = copia.splice(indice, 1);
    copia.splice(destino, 0, elemento);
    onCambiarActual(copia);
  };

  const eliminarItem = (indice: number) => {
    if (indiceEditando === indice) {
      setIndiceEditando(null);
      setValorEditando('');
    }
    onCambiarActual(listaActual.filter((_, idx) => idx !== indice));
  };

  const aplicarToken = (actual: string, token: string): string => {
    const tienePdf = /\.pdf$/i.test(actual.trim());
    const base = actual.replace(/\.pdf$/i, '');
    const sinEspacioDer = base.trimEnd();
    const necesitaGuionBajo =
      sinEspacioDer.length > 0 && !/[_\-,\s;]$/.test(sinEspacioDer);
    const unido = `${base}${necesitaGuionBajo ? '_' : ''}${token}`;
    return tienePdf ? `${unido}.pdf` : unido;
  };

  const insertarToken = (token: string) => {
    if (indiceEditando !== null) {
      setValorEditando((prev) => aplicarToken(prev, token));
      requestAnimationFrame(() => inputEditarRef.current?.focus());
      return;
    }
    setEntrada((prev) => aplicarToken(prev, token));
    requestAnimationFrame(() => inputAgregarRef.current?.focus());
  };

  const iniciarEdicion = (indice: number, valorActual: string) => {
    setIndiceEditando(indice);
    setValorEditando(valorActual.replace(/\.pdf$/i, ''));
    requestAnimationFrame(() => inputEditarRef.current?.focus());
  };

  const guardarEdicion = (indice: number) => {
    const normalizado = normalizarEntradaListaPdx(valorEditando);
    if (!normalizado) {
      setIndiceEditando(null);
      setValorEditando('');
      return;
    }
    const duplicado = listaActual.some(
      (item, idx) => idx !== indice && item.toLowerCase() === normalizado.toLowerCase()
    );
    if (!duplicado) {
      const copia = [...listaActual];
      copia[indice] = normalizado;
      onCambiarActual(copia);
    }
    setIndiceEditando(null);
    setValorEditando('');
  };

  const renderNombreConTokens = (nombre: string) => {
    const partes = nombre.split(/(\{(?:FACTURA|NIT|PREFIJO)\})/gi);
    return partes.map((parte, i) =>
      /^\{(?:FACTURA|NIT|PREFIJO)\}$/i.test(parte) ? (
        <span
          key={`${parte}-${i}`}
          className="text-forest-700 dark:text-forest-400 font-semibold"
        >
          {parte.toUpperCase()}
        </span>
      ) : (
        <React.Fragment key={`${parte}-${i}`}>{parte}</React.Fragment>
      )
    );
  };

  const nitEjemplo = (nitActual || '').trim() || '830510991';

  return (
    <div className="space-y-3 pt-2 border-t border-stonehair dark:border-carbon-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="font-semibold text-ink dark:text-stone-200 flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-forest-600 dark:text-forest-400" />
          <span>Listas de unión</span>
        </label>

        <SlidingTabs
          idGrupo="selector-lista-consolidado"
          compacto
          valorActivo={tipoActivo}
          onChange={(v) => {
            const { lista, cambio } = consolidarListaActiva();
            if (cambio) {
              onCambiarActual(lista);
            }
            setTipoActivo(v as TipoConsolidadoClinico);
          }}
          opciones={[
            { valor: 'PDX', etiqueta: 'PDX', contador: listaNombresPdx.length },
            { valor: 'PDE', etiqueta: 'PDE', contador: listaNombresPde.length },
            { valor: 'CRC', etiqueta: 'CRC', contador: listaNombresCrc.length },
            { valor: 'OPF', etiqueta: 'OPF', contador: listaNombresOpf.length },
          ]}
        />
      </div>

      <div className="flex items-center justify-between text-[10px] font-mono text-graphite dark:text-stone-400">
        <span>Orden jerárquico {tipoActivo}</span>
        <span>{tipoActivo}_NIT_FCXXXXXX.pdf</span>
      </div>

      {/* Entrada para agregar nombres o patrones dinámicos de PDF a la secuencia activa */}
      <div className="space-y-1.5">
        <div className="flex gap-2">
          <input
            ref={inputAgregarRef}
            type="text"
            value={entrada}
            onChange={(e) => setEntrada(e.target.value)}
            onKeyDown={manejarKeyDown}
            placeholder={`Ej: ADC_${nitEjemplo}_{FACTURA}, epicrisis`}
            className="flex-1 rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 focus:border-forest-600 px-3 py-2 font-mono text-ink dark:text-stone-200 outline-none"
          />
          <button
            type="button"
            onClick={agregarEntradas}
            className="px-3.5 py-2 rounded-xl bg-alabaster dark:bg-carbon-950 hover:bg-stone-200/70 dark:hover:bg-carbon-800 border border-stonehair dark:border-carbon-800 font-medium text-ink dark:text-stone-200 flex items-center gap-1 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Añadir</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap gap-1.5">
            {TOKENS_DINAMICOS_LISTA.map((token) => (
              <button
                key={token}
                type="button"
                onClick={() => insertarToken(token)}
                className="px-2 py-0.5 rounded-md bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 font-mono text-[10px] text-graphite dark:text-stone-400 hover:text-forest-700 dark:hover:text-forest-400 hover:border-forest-600/40 transition-colors"
                title={`Insertar ${token} en ${tipoActivo}`}
              >
                {token}
              </button>
            ))}
          </div>
          <span className="text-[10px] text-graphite dark:text-stone-500">
            Variables por factura
          </span>
        </div>
      </div>

      {/* Secuencia jerárquica parametrizada */}
      <div className="rounded-2xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 divide-y divide-stonehair/70 dark:divide-carbon-800 max-h-44 overflow-y-auto">
        {listaActual.length === 0 ? (
          <div className="px-3.5 py-4 text-center text-[11px] text-graphite dark:text-stone-500">
            Sin archivos en la lista {tipoActivo}
          </div>
        ) : (
          listaActual.map((nombre, idx) => (
            <div
              key={`${tipoActivo}-${nombre}-${idx}`}
              className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-porcelain/70 dark:hover:bg-carbon-900/60 transition-colors"
            >
              {indiceEditando === idx ? (
                <div className="flex items-center gap-1.5 flex-1 min-w-0">
                  <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-porcelain dark:bg-carbon-850 border border-stonehair dark:border-carbon-800 text-forest-700 dark:text-forest-400 shrink-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <input
                    ref={inputEditarRef}
                    type="text"
                    value={valorEditando}
                    onChange={(e) => setValorEditando(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        guardarEdicion(idx);
                      } else if (e.key === 'Escape') {
                        setIndiceEditando(null);
                        setValorEditando('');
                      }
                    }}
                    className="flex-1 min-w-0 rounded-lg bg-porcelain dark:bg-carbon-900 border border-forest-600 px-2 py-1 font-mono text-xs text-ink dark:text-stone-200 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => guardarEdicion(idx)}
                    className="p-1 rounded-lg text-forest-700 dark:text-forest-400 hover:bg-forest-50 dark:hover:bg-forest-600/20 transition-colors"
                    title="Guardar cambio"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIndiceEditando(null);
                      setValorEditando('');
                    }}
                    className="p-1 rounded-lg text-graphite hover:text-ink dark:hover:text-white transition-colors"
                    title="Cancelar edición"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-porcelain dark:bg-carbon-850 border border-stonehair dark:border-carbon-800 text-forest-700 dark:text-forest-400 shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span
                      className="font-mono text-xs text-ink dark:text-stone-200 truncate"
                      title={nombre}
                    >
                      {renderNombreConTokens(nombre)}
                    </span>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => iniciarEdicion(idx, nombre)}
                      className="p-1 rounded-lg text-graphite hover:text-ink dark:hover:text-white transition-colors"
                      title="Editar patrón"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moverItem(idx, -1)}
                      disabled={idx === 0}
                      className="p-1 rounded-lg text-graphite hover:text-ink dark:hover:text-white disabled:opacity-25 transition-colors"
                      title="Subir orden"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moverItem(idx, 1)}
                      disabled={idx === listaActual.length - 1}
                      className="p-1 rounded-lg text-graphite hover:text-ink dark:hover:text-white disabled:opacity-25 transition-colors"
                      title="Bajar orden"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => eliminarItem(idx)}
                      className="p-1 rounded-lg text-graphite hover:text-rose-600 transition-colors"
                      title="Quitar de la lista"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))
        )}
      </div>

      {/* Selector de tamaño único de hoja al unir PDFs */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-[11px] font-medium text-graphite dark:text-stone-400">
          Hoja uniforme al unir PDF
        </span>
        <SlidingTabs
          idGrupo="tamano-hoja-pdx"
          compacto
          valorActivo={tamanoHoja}
          onChange={(v) => onCambiarTamanoHoja(v as TamanoHojaUnificacionPdf)}
          opciones={[
            { valor: 'CARTA', etiqueta: 'Carta' },
            { valor: 'OFICIO', etiqueta: 'Oficio' },
            { valor: 'A4', etiqueta: 'A4' },
          ]}
        />
      </div>

      {/* Selector de compresión legible para OCR */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-[11px] font-medium text-graphite dark:text-stone-400">
          Compresión OCR
        </span>
        <SlidingTabs
          idGrupo="compresion-pdx"
          compacto
          valorActivo={nivelCompresion}
          onChange={(v) => onCambiarNivelCompresion(v as NivelCompresionPdx)}
          opciones={[
            { valor: 'maxima', etiqueta: 'Ligera' },
            { valor: 'equilibrada', etiqueta: 'Óptima OCR' },
            { valor: 'alta', etiqueta: 'Alta nitidez' },
          ]}
        />
      </div>

      {/* Opción para conservar o reemplazar los archivos sueltos tras consolidar */}
      <div className="flex items-center justify-between pt-0.5">
        <span className="text-[11px] font-medium text-graphite dark:text-stone-400">
          Conservar PDFs sueltos tras unir
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={conservarOriginales}
          onClick={() => onCambiarConservarOriginales(!conservarOriginales)}
          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center px-[2px] rounded-full transition-colors border ${
            conservarOriginales
              ? 'bg-forest-600 border-forest-600'
              : 'bg-alabaster dark:bg-carbon-950 border-stonehair dark:border-carbon-800'
          }`}
        >
          <motion.span
            initial={false}
            animate={{ x: conservarOriginales ? 16 : 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 32 }}
            className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full ${
              conservarOriginales ? 'bg-white' : 'bg-graphite dark:bg-stone-400'
            }`}
          />
        </button>
      </div>

      {/* Check: unir o no cuando ya existe el PDF consolidado (agregando lo nuevo de último) */}
      <div className="flex items-center justify-between gap-3 pt-1 border-t border-stonehair/60 dark:border-carbon-800/70">
        <div className="min-w-0">
          <span className="text-[11px] font-medium text-ink dark:text-stone-200 block">
            Unir con PDF consolidado ya existente
          </span>
          <span className="text-[10px] text-graphite dark:text-stone-500 block leading-snug">
            {unirConExistente
              ? 'Activo: une agregando los PDFs nuevos de último al final del existente'
              : 'Inactivo: si ya existe el consolidado en la carpeta, no se une'}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={unirConExistente}
          onClick={() => onCambiarUnirConExistente(!unirConExistente)}
          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center px-[2px] rounded-full transition-colors border ${
            unirConExistente
              ? 'bg-forest-600 border-forest-600'
              : 'bg-alabaster dark:bg-carbon-950 border-stonehair dark:border-carbon-800'
          }`}
        >
          <motion.span
            initial={false}
            animate={{ x: unirConExistente ? 16 : 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 32 }}
            className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full ${
              unirConExistente ? 'bg-white' : 'bg-graphite dark:bg-stone-400'
            }`}
          />
        </button>
      </div>

      {/* Check: convertir PDFs unidos a escala de grises sin afectar nitidez ni OCR */}
      <div className="flex items-center justify-between gap-3 pt-1 border-t border-stonehair/60 dark:border-carbon-800/70">
        <div className="min-w-0">
          <span className="text-[11px] font-medium text-ink dark:text-stone-200 block">
            Unir PDFs en escala de grises
          </span>
          <span className="text-[10px] text-graphite dark:text-stone-500 block leading-snug">
            {escalaGrises
              ? 'Activo: convierte a grises sin afectar nitidez ni lectura OCR'
              : 'Inactivo: conserva los colores originales al unir los PDFs'}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={escalaGrises}
          onClick={() => onCambiarEscalaGrises(!escalaGrises)}
          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center px-[2px] rounded-full transition-colors border ${
            escalaGrises
              ? 'bg-forest-600 border-forest-600'
              : 'bg-alabaster dark:bg-carbon-950 border-stonehair dark:border-carbon-800'
          }`}
        >
          <motion.span
            initial={false}
            animate={{ x: escalaGrises ? 16 : 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 32 }}
            className={`pointer-events-none inline-block h-3.5 w-3.5 rounded-full ${
              escalaGrises ? 'bg-white' : 'bg-graphite dark:bg-stone-400'
            }`}
          />
        </button>
      </div>
    </div>
  );
});

PdxListEditor.displayName = 'PdxListEditor';
