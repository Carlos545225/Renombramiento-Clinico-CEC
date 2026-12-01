/**
 * ============================================================================
 * COMPONENTE: LIENZO RESPONSIVO DE FACTURAS Y BARRA DE FILTRADO
 * ============================================================================
 * Integra las pestañas deslizantes, el check individual/general de facturas y
 * el buscador FC... directamente en la cabecera de la lista.
 */

import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  Loader2,
  Minus,
  AlertCircle,
  AlertTriangle,
  ShieldCheck,
  Paperclip,
  Layers,
  Search,
  X,
} from 'lucide-react';
import type {
  CategoriaSoportePde,
  ItemFactura,
  EstadoProcesamiento,
  ResumenSesion,
  FiltroEstadoTabla,
  ValidacionPdeRips,
} from '../../types/clinical';
import { InteractiveFolder } from '../ui/InteractiveFolder';
import { SlidingTabs } from '../ui/SlidingTabs';

export type { FiltroEstadoTabla };

interface PreviewTableProps {
  items: ItemFactura[];
  resumen: ResumenSesion;
  xmlActivo: boolean;
  fomagActivo: boolean;
  pdxActivo: boolean;
  pdeActivo: boolean;
  crcActivo: boolean;
  opfActivo: boolean;
  unirConExistente?: boolean;
  prefijoActivo: string;
  estaProcesando?: boolean;
  onToggleRenombrarFactura: (id: string) => void;
  onToggleTodasFacturas: (ids: string[], activo: boolean) => void;
  filtroActivo: FiltroEstadoTabla;
  onCambiarFiltro: (filtro: FiltroEstadoTabla) => void;
  busqueda: string;
  onCambiarBusqueda: (valor: string) => void;
  totalConObservaciones?: number;
  onAbrirAuditoria?: () => void;
}

export const PreviewTable: React.FC<PreviewTableProps> = ({
  items,
  resumen,
  xmlActivo,
  fomagActivo,
  pdxActivo,
  pdeActivo,
  crcActivo,
  opfActivo,
  unirConExistente = false,
  prefijoActivo,
  estaProcesando = false,
  onToggleRenombrarFactura,
  onToggleTodasFacturas,
  filtroActivo,
  onCambiarFiltro,
  busqueda,
  onCambiarBusqueda,
  totalConObservaciones = 0,
  onAbrirAuditoria,
}) => {
  const idsVisibles = items.map((i) => i.id);
  const totalVisibles = items.length;
  const cantidadMarcadas = items.filter((i) => i.renombrarPdf !== false).length;
  const todasMarcadas = totalVisibles > 0 && cantidadMarcadas === totalVisibles;
  const algunasMarcadas = cantidadMarcadas > 0 && !todasMarcadas;

  const renderIndicadorEstado = (estado: EstadoProcesamiento, mensajeError?: string) => {
    switch (estado) {
      case 'PROCESANDO':
        return (
          <span className="w-6 h-6 rounded-full bg-forest-50 dark:bg-forest-600/20 flex items-center justify-center text-forest-600 dark:text-forest-400 shrink-0">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          </span>
        );
      case 'EXITOSO':
        return (
          <span className="w-6 h-6 rounded-full bg-forest-600 text-white flex items-center justify-center shadow-sm shrink-0">
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
          </span>
        );
      case 'OMITIDO':
        return (
          <span className="w-6 h-6 rounded-full bg-alabaster dark:bg-carbon-800 text-graphite dark:text-stone-400 flex items-center justify-center border border-stonehair dark:border-stone-700 shrink-0">
            <Minus className="w-3 h-3" />
          </span>
        );
      case 'ERROR':
        return (
          <span
            title={mensajeError || 'Error al procesar esta carpeta'}
            className="w-6 h-6 rounded-full bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center border border-rose-200 dark:border-rose-800 shrink-0"
          >
            <AlertCircle className="w-3.5 h-3.5" />
          </span>
        );
      default:
        return (
          <span className="w-6 h-6 rounded-full bg-amber-50 dark:bg-amber-950/30 border border-amber-300/70 dark:border-amber-700/50 flex items-center justify-center shrink-0">
            <span className="w-2 h-2 rounded-full bg-amber-600 dark:bg-amber-400" />
          </span>
        );
    }
  };

  const etiquetaCategoriaPde = (cat?: CategoriaSoportePde): string => {
    switch (cat) {
      case 'AUTORIZACION_RIPS':
        return ' [Autorización RIPS]';
      case 'AUTORIZACION':
        return ' [Autorización]';
      case 'ADRES':
        return ' [ADRES · último]';
      case 'CEDULA':
        return ' [Cédula / Registro Civil · último]';
      default:
        return '';
    }
  };

  const renderFilaConsolidado = (
    etiqueta: string,
    activo: boolean,
    unido: boolean,
    tieneExistente: boolean,
    archivoExistente: string | undefined,
    archivosOrdenados: string[] | undefined,
    nombreObjetivo: string,
    tamanoResultante?: string,
    validacionPdeRips?: ValidacionPdeRips
  ) => {
    const lista = archivosOrdenados || [];
    const detalleOrdenPde = (n: string) =>
      etiqueta === 'PDE' && validacionPdeRips?.ejecutada
        ? etiquetaCategoriaPde(validacionPdeRips.clasificacionPorArchivo?.[n])
        : '';
    const encabezadoRips =
      etiqueta === 'PDE' && validacionPdeRips?.ejecutada
        ? validacionPdeRips.numAutorizacionesRips.length > 0
          ? `RIPS numAutorizacion: ${validacionPdeRips.numAutorizacionesRips.join(', ')}${
              validacionPdeRips.encontradaEnFactura ? ' (Factura OK)' : ' (No hallado en factura)'
            }\n`
          : 'Validación RIPS PDE ejecutada (sin numAutorizacion válido)\n'
        : '';
    if (unido) {
      return (
        <div className="flex items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-forest-50 dark:bg-forest-600/15 border border-forest-600/20 text-forest-700 dark:text-forest-400 font-medium truncate">
            <Layers className="w-3 h-3 shrink-0" />
            <span className="truncate">{nombreObjetivo}</span>
            {tamanoResultante && <span className="opacity-75">({tamanoResultante})</span>}
          </span>
        </div>
      );
    }

    if (activo && lista.length > 0 && tieneExistente) {
      const baseNombre = archivoExistente || nombreObjetivo;
      if (unirConExistente) {
        return (
          <div
            className="flex flex-wrap items-center gap-1.5 text-[11px]"
            title={`${encabezadoRips}Unión ${etiqueta} con PDF existente (lo nuevo se une de último):\n1. ${baseNombre} (existente)\n${lista
              .map((n, idx) => `${idx + 2}. ${n}${detalleOrdenPde(n)} (de último)`)
              .join('\n')}`}
          >
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 text-graphite dark:text-stone-400">
              <Layers className="w-3 h-3 text-forest-600 dark:text-forest-400 shrink-0" />
              <span>Existente + {lista.length} PDF de último</span>
            </span>
            <ArrowRight className="w-3 h-3 text-stone-400 shrink-0" />
            <span className="text-forest-700 dark:text-forest-400 font-medium truncate">
              {nombreObjetivo}
            </span>
          </div>
        );
      }

      return (
        <div
          className="flex flex-wrap items-center gap-1.5 text-[11px]"
          title={`${encabezadoRips}Reemplazará el consolidado existente "${baseNombre}" por los ${lista.length} PDF actuales:\n${lista
            .map((n, idx) => `${idx + 1}. ${n}${detalleOrdenPde(n)}`)
            .join('\n')}`}
        >
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/35 border border-amber-300/70 dark:border-amber-700/50 text-amber-800 dark:text-amber-300">
            <Layers className="w-3 h-3 shrink-0" />
            <span>Reemplazar ({lista.length} PDF)</span>
          </span>
          <ArrowRight className="w-3 h-3 text-stone-400 shrink-0" />
          <span className="text-forest-700 dark:text-forest-400 font-medium truncate">
            {nombreObjetivo}
          </span>
        </div>
      );
    }

    if (activo && lista.length > 0) {
      return (
        <div
          className="flex flex-wrap items-center gap-1.5 text-[11px]"
          title={`${encabezadoRips}Orden de unión ${etiqueta}:\n${lista
            .map((n, idx) => `${idx + 1}. ${n}${detalleOrdenPde(n)}`)
            .join('\n')}`}
        >
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 text-graphite dark:text-stone-400">
            <Layers className="w-3 h-3 text-forest-600 dark:text-forest-400 shrink-0" />
            <span>{lista.length} PDF en orden</span>
          </span>
          <ArrowRight className="w-3 h-3 text-stone-400 shrink-0" />
          <span className="text-forest-700 dark:text-forest-400 font-medium truncate">
            {nombreObjetivo}
          </span>
        </div>
      );
    }

    if (tieneExistente) {
      return (
        <div className="flex items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-alabaster dark:bg-carbon-850 border border-stonehair dark:border-carbon-800 text-graphite dark:text-stone-400">
            <Layers className="w-3 h-3 shrink-0" />
            <span>{archivoExistente || nombreObjetivo}</span>
          </span>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="flex-1 min-h-[380px] lg:min-h-0 rounded-2xl bg-porcelain dark:bg-carbon-900 border border-stonehair dark:border-carbon-800 shadow-studio overflow-hidden flex flex-col transition-colors">
      {/* Barra de herramientas integrada (Tabs + Buscador responsivo) */}
      <div className="px-5 py-3.5 border-b border-stonehair dark:border-carbon-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
        <div className="overflow-x-auto">
          <SlidingTabs
            idGrupo="filtro-facturas"
            compacto
            valorActivo={filtroActivo}
            onChange={(v) => onCambiarFiltro(v as FiltroEstadoTabla)}
            opciones={[
              { valor: 'TODAS', etiqueta: 'Todas', contador: resumen.totalDetectadas },
              { valor: 'PENDIENTES', etiqueta: 'Pendientes', contador: resumen.pendientes },
              {
                valor: 'EXITOSAS',
                etiqueta: 'Listas',
                contador: resumen.exitosas + resumen.omitidas,
              },
              ...(totalConObservaciones > 0 || filtroActivo === 'OBSERVACIONES'
                ? [
                    {
                      valor: 'OBSERVACIONES',
                      etiqueta: 'Sueltos',
                      contador: totalConObservaciones,
                    },
                  ]
                : []),
            ]}
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {resumen.totalDetectadas > 0 && onAbrirAuditoria && (
            <button
              type="button"
              disabled={estaProcesando}
              onClick={onAbrirAuditoria}
              title="Verificar archivos sueltos y estructura SIGLA_NIT_FACTURA / SIGLA_FACTURA (excluyendo .xml, .json y .txt)"
              className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors disabled:opacity-40 ${
                totalConObservaciones > 0
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/60 text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-900/40'
                  : 'bg-alabaster dark:bg-carbon-950 border-stonehair dark:border-carbon-800 text-forest-700 dark:text-forest-400 hover:border-forest-600/40'
              }`}
            >
              {totalConObservaciones > 0 ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>Sueltos ({totalConObservaciones})</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Verificar</span>
                </>
              )}
            </button>
          )}

          <div className="relative flex-1 sm:w-52">
            <Search className="w-3.5 h-3.5 text-graphite dark:text-stone-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => onCambiarBusqueda(e.target.value)}
              placeholder="Filtrar FC..."
              className="w-full rounded-xl bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 pl-8 pr-7 py-1.5 text-xs font-mono text-ink dark:text-stone-200 placeholder-graphite/60 outline-none focus:border-forest-600 transition-colors"
            />
            {busqueda && (
              <button
                type="button"
                onClick={() => onCambiarBusqueda('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-graphite hover:text-ink dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Control maestro en pantallas móviles */}
      {totalVisibles > 0 && (
        <div className="md:hidden px-5 py-2 border-b border-stonehair dark:border-carbon-800 bg-alabaster/60 dark:bg-carbon-950/50 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            role="checkbox"
            aria-checked={algunasMarcadas ? 'mixed' : todasMarcadas}
            disabled={estaProcesando}
            onClick={() => onToggleTodasFacturas(idsVisibles, !todasMarcadas)}
            className="inline-flex items-center gap-2 text-[11px] font-semibold text-ink dark:text-stone-200 disabled:opacity-40"
          >
            <span
              className={`w-4 h-4 rounded-[5px] border flex items-center justify-center transition-colors shrink-0 ${
                todasMarcadas
                  ? 'bg-forest-600 border-forest-600 text-white'
                  : algunasMarcadas
                  ? 'bg-forest-50 dark:bg-forest-600/20 border-forest-600 text-forest-700 dark:text-forest-400'
                  : 'bg-porcelain dark:bg-carbon-900 border-stone-300 dark:border-stone-600'
              }`}
            >
              {todasMarcadas ? (
                <Check className="w-3 h-3 stroke-[2.75]" />
              ) : algunasMarcadas ? (
                <Minus className="w-2.5 h-2.5 stroke-[2.75]" />
              ) : null}
            </span>
            <span>Renombrar PDF factura</span>
          </button>
          <span className="font-mono text-[10px] text-graphite dark:text-stone-400">
            {cantidadMarcadas}/{totalVisibles} marcadas
          </span>
        </div>
      )}

      {/* Cabecera de columnas (visible en pantallas medianas y grandes) */}
      <div className="hidden md:grid md:grid-cols-12 gap-4 px-5 py-2.5 border-b border-stonehair dark:border-carbon-800 bg-alabaster/60 dark:bg-carbon-950/50 text-[10px] font-semibold uppercase tracking-wider text-graphite dark:text-stone-500 shrink-0">
        <div className="col-span-3 flex items-center gap-2.5">
          <button
            type="button"
            role="checkbox"
            aria-checked={algunasMarcadas ? 'mixed' : todasMarcadas}
            disabled={estaProcesando || totalVisibles === 0}
            onClick={() => onToggleTodasFacturas(idsVisibles, !todasMarcadas)}
            title={
              todasMarcadas
                ? 'Desmarcar todas las facturas visibles (no renombrar sus PDF)'
                : 'Marcar todas las facturas visibles para renombrar sus PDF'
            }
            className={`w-4 h-4 rounded-[5px] border flex items-center justify-center transition-colors shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
              todasMarcadas
                ? 'bg-forest-600 border-forest-600 text-white'
                : algunasMarcadas
                ? 'bg-forest-50 dark:bg-forest-600/20 border-forest-600 text-forest-700 dark:text-forest-400'
                : 'bg-porcelain dark:bg-carbon-900 border-stone-300 dark:border-stone-600 hover:border-forest-600'
            }`}
          >
            {todasMarcadas ? (
              <Check className="w-3 h-3 stroke-[2.75]" />
            ) : algunasMarcadas ? (
              <Minus className="w-2.5 h-2.5 stroke-[2.75]" />
            ) : null}
          </button>
          <span>Factura</span>
          {totalVisibles > 0 && cantidadMarcadas < totalVisibles && (
            <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-300/60 dark:border-amber-700/50 font-mono text-[9px] font-semibold text-amber-700 dark:text-amber-400 normal-case tracking-normal">
              {cantidadMarcadas}/{totalVisibles}
            </span>
          )}
        </div>
        <div className="col-span-7">Transformación de archivos</div>
        <div className="col-span-2 text-right">LDP</div>
      </div>

      {/* Cuerpo desplazable adaptable */}
      <div className="flex-1 overflow-y-auto divide-y divide-stonehair/70 dark:divide-carbon-800/80 select-text">
        {items.length === 0 ? (
          <div className="h-full min-h-[280px] flex flex-col items-center justify-center gap-3 text-center p-8">
            <InteractiveFolder prefijo={prefijoActivo} />
            <span className="text-xs font-medium text-graphite dark:text-stone-400">
              Sin facturas en vista
            </span>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {items.map((item, idx) => {
              const checkFacturaActivo = item.renombrarPdf !== false;
              const pdfYaConNombreFinal = Boolean(
                item.archivoPdfOriginal &&
                  item.archivoPdfOriginal.trim().toLowerCase() ===
                    item.nuevoNombrePdf.trim().toLowerCase()
              );

              return (
                <motion.div
                  key={item.id}
                  layout
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18, delay: Math.min(idx * 0.02, 0.16) }}
                  className="flex flex-col md:grid md:grid-cols-12 gap-2.5 md:gap-4 md:items-center px-5 py-3.5 hover:bg-alabaster/65 dark:hover:bg-carbon-850/60 transition-colors"
                >
                  {/* Check + Factura + Estado + LDP móvil */}
                  <div className="md:col-span-3 flex items-center justify-between md:justify-start gap-3 min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={checkFacturaActivo}
                        disabled={estaProcesando}
                        onClick={() => onToggleRenombrarFactura(item.id)}
                        title={
                          checkFacturaActivo
                            ? `Desmarcar ${item.codigoFactura} para no renombrar su PDF de factura`
                            : `Marcar ${item.codigoFactura} para renombrar su PDF de factura`
                        }
                        className={`w-4 h-4 rounded-[5px] border flex items-center justify-center transition-colors shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                          checkFacturaActivo
                            ? 'bg-forest-600 border-forest-600 text-white shadow-sm'
                            : 'bg-porcelain dark:bg-carbon-950 border-stone-300 dark:border-stone-600 hover:border-forest-600'
                        }`}
                      >
                        {checkFacturaActivo && <Check className="w-3 h-3 stroke-[2.75]" />}
                      </button>

                      {renderIndicadorEstado(item.estado, item.mensajeError)}

                      <div className="min-w-0">
                        <button
                          type="button"
                          disabled={estaProcesando}
                          onClick={() => onToggleRenombrarFactura(item.id)}
                          title={
                            checkFacturaActivo
                              ? `Clic para omitir el renombrado del PDF de ${item.codigoFactura}`
                              : `Clic para activar el renombrado del PDF de ${item.codigoFactura}`
                          }
                          className={`font-mono text-xs font-semibold truncate block text-left transition-colors disabled:cursor-not-allowed ${
                            checkFacturaActivo
                              ? 'text-ink dark:text-[#F2F0EA] hover:text-forest-700 dark:hover:text-forest-400'
                              : 'text-graphite/70 dark:text-stone-500 line-through decoration-stone-400/70'
                          }`}
                        >
                          {item.codigoFactura}
                        </button>
                        <div className="text-[10px] font-mono text-graphite dark:text-stone-500 truncate">
                          {!checkFacturaActivo
                            ? 'PDF sin renombrar'
                            : item.tamanoLegible || item.nombreCarpeta}
                        </div>
                      </div>
                    </div>

                    {/* Insignia LDP en móvil */}
                    <div className="md:hidden shrink-0">
                      {item.fomagCopiado ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-forest-50 dark:bg-forest-600/20 text-forest-700 dark:text-forest-400 border border-forest-600/20">
                          Copiado
                        </span>
                      ) : item.tieneFomag ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-alabaster dark:bg-carbon-850 text-graphite dark:text-stone-300 border border-stonehair dark:border-carbon-800">
                          Incluido
                        </span>
                      ) : fomagActivo ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border border-amber-300/60">
                          + LDP
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Transformación Original -> Nuevo Nombre + Consolidados */}
                  <div className="md:col-span-7 flex flex-col gap-1.5 min-w-0 font-mono text-xs pl-[54px] md:pl-0">
                    {item.archivoPdfOriginal ? (
                      checkFacturaActivo ? (
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0">
                          <span
                            className="text-graphite dark:text-stone-500 truncate max-w-[170px]"
                            title={item.archivoPdfOriginal}
                          >
                            {item.archivoPdfOriginal}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-stone-400 dark:text-stone-600 shrink-0" />
                          <span
                            className={`truncate font-medium px-2.5 py-1 rounded-lg border ${
                              item.pdfRenombrado || pdfYaConNombreFinal
                                ? 'bg-forest-50 dark:bg-forest-600/15 border-forest-600/20 text-forest-700 dark:text-forest-400'
                                : 'bg-alabaster dark:bg-carbon-950 border-stonehair dark:border-carbon-800 text-ink dark:text-stone-200'
                            }`}
                            title={item.nuevoNombrePdf}
                          >
                            {item.nuevoNombrePdf}
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0">
                          <span
                            className="text-graphite dark:text-stone-400 truncate max-w-[170px]"
                            title={item.archivoPdfOriginal}
                          >
                            {item.archivoPdfOriginal}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-stone-300 dark:text-stone-700 shrink-0" />
                          <span
                            className="truncate font-medium px-2.5 py-1 rounded-lg border bg-amber-50/70 dark:bg-amber-950/25 border-amber-300/60 dark:border-amber-800/50 text-amber-800 dark:text-amber-300 text-[11px]"
                            title={`Se conservará "${item.archivoPdfOriginal}" sin renombrar`}
                          >
                            Se conserva igual (PDF sin renombrar)
                          </span>
                        </div>
                      )
                    ) : null}

                    {/* Transformación de archivo .xml */}
                    {(xmlActivo || item.xmlRenombrado) &&
                    item.archivoXmlOriginal &&
                    item.nuevoNombreXml ? (
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0 text-[11px]">
                        <span className="px-1.5 py-0.5 rounded bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 text-[9px] font-semibold uppercase tracking-wider text-graphite dark:text-stone-400 shrink-0">
                          XML
                          {item.archivosXmlEnCarpeta && item.archivosXmlEnCarpeta.length > 1
                            ? ` ×${item.archivosXmlEnCarpeta.length}`
                            : ''}
                        </span>
                        <span
                          className="text-graphite dark:text-stone-500 truncate max-w-[160px]"
                          title={item.archivoXmlOriginal}
                        >
                          {item.archivoXmlOriginal}
                        </span>
                        <ArrowRight className="w-3 h-3 text-stone-400 dark:text-stone-600 shrink-0" />
                        <span
                          className={`truncate font-medium px-2 py-0.5 rounded-lg border ${
                            item.xmlRenombrado || item.estado === 'EXITOSO'
                              ? 'bg-forest-50 dark:bg-forest-600/15 border-forest-600/20 text-forest-700 dark:text-forest-400'
                              : 'bg-alabaster dark:bg-carbon-950 border-stonehair dark:border-carbon-800 text-ink dark:text-stone-200'
                          }`}
                          title={item.nuevoNombreXml}
                        >
                          {item.nuevoNombreXml}
                        </span>
                      </div>
                    ) : null}

                    {/* Insignias de secuencias ordenadas PDX, PDE, CRC y OPF */}
                    {renderFilaConsolidado(
                      'PDX',
                      pdxActivo,
                      item.pdxUnido,
                      item.tienePdxGenerado,
                      item.archivoPdxExistente,
                      item.archivosPdxOrdenados,
                      item.nombrePdxObjetivo,
                      item.tamanoPdxResultante
                    )}
                    {renderFilaConsolidado(
                      'PDE',
                      pdeActivo,
                      item.pdeUnido,
                      item.tienePdeGenerado,
                      item.archivoPdeExistente,
                      item.archivosPdeOrdenados,
                      item.nombrePdeObjetivo,
                      item.tamanoPdeResultante,
                      item.validacionPdeRips
                    )}
                    {renderFilaConsolidado(
                      'CRC',
                      crcActivo,
                      item.crcUnido,
                      item.tieneCrcGenerado,
                      item.archivoCrcExistente,
                      item.archivosCrcOrdenados,
                      item.nombreCrcObjetivo,
                      item.tamanoCrcResultante
                    )}
                    {renderFilaConsolidado(
                      'OPF',
                      opfActivo,
                      item.opfUnido,
                      item.tieneOpfGenerado,
                      item.archivoOpfExistente,
                      item.archivosOpfOrdenados,
                      item.nombreOpfObjetivo,
                      item.tamanoOpfResultante
                    )}

                    {/* Insignia de anexo LDP renombrado a LDP_NIT_FCXXXXXX.pdf */}
                    {item.fomagCopiado && item.nombreLdpObjetivo ? (
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-forest-50 dark:bg-forest-600/15 border border-forest-600/20 text-forest-700 dark:text-forest-400 font-medium truncate">
                          <Paperclip className="w-3 h-3 shrink-0" />
                          <span className="truncate">{item.nombreLdpObjetivo}</span>
                        </span>
                      </div>
                    ) : fomagActivo && !item.tieneFomag && item.nombreLdpObjetivo ? (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-alabaster dark:bg-carbon-950 border border-stonehair dark:border-carbon-800 text-graphite dark:text-stone-400">
                          <Paperclip className="w-3 h-3 text-forest-600 dark:text-forest-400 shrink-0" />
                          <span>Anexo LDP</span>
                        </span>
                        <ArrowRight className="w-3 h-3 text-stone-400 shrink-0" />
                        <span className="text-forest-700 dark:text-forest-400 font-medium truncate">
                          {item.nombreLdpObjetivo}
                        </span>
                      </div>
                    ) : item.tieneFomag && item.nombreLdpObjetivo ? (
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-alabaster dark:bg-carbon-850 border border-stonehair dark:border-carbon-800 text-graphite dark:text-stone-400">
                          <Paperclip className="w-3 h-3 shrink-0" />
                          <span>{item.nombreLdpObjetivo}</span>
                        </span>
                      </div>
                    ) : null}

                    {/* Alerta de archivos sueltos o que no cumplen SIGLA_NIT_FACTURA / SIGLA_FACTURA */}
                    {item.novedadesAuditoria && item.novedadesAuditoria.length > 0 && (
                      <div
                        className="flex flex-wrap items-center gap-1.5 text-[11px] pt-0.5"
                        title={item.novedadesAuditoria
                          .map((nov) => `• ${nov.archivo}: ${nov.detalle}`)
                          .join('\n')}
                      >
                        <button
                          type="button"
                          onClick={onAbrirAuditoria}
                          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-300/80 dark:border-amber-700/60 text-amber-800 dark:text-amber-300 font-medium hover:bg-amber-100/80 dark:hover:bg-amber-900/40 transition-colors max-w-full"
                        >
                          <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span className="truncate">
                            {item.novedadesAuditoria.length === 1
                              ? item.novedadesAuditoria[0].tipo === 'VALIDACION_PDE_RIPS'
                                ? `PDE/RIPS: ${item.novedadesAuditoria[0].detalle}`
                                : `Suelto / estructura: ${item.novedadesAuditoria[0].archivo}`
                              : `${item.novedadesAuditoria.length} novedades (${item.novedadesAuditoria
                                  .map((n) => n.archivo)
                                  .join(', ')})`}
                          </span>
                        </button>
                      </div>
                    )}

                    {/* Detalle de error si falló el procesamiento de esta carpeta */}
                    {item.estado === 'ERROR' && item.mensajeError && (
                      <div
                        title={item.mensajeError}
                        className="flex items-start gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-[11px] font-sans"
                      >
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span className="break-words line-clamp-2">{item.mensajeError}</span>
                      </div>
                    )}
                  </div>

                  {/* LDP en escritorio */}
                  <div className="hidden md:flex md:col-span-2 justify-end">
                    {item.fomagCopiado ? (
                      <span
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-forest-50 dark:bg-forest-600/20 text-forest-700 dark:text-forest-400 border border-forest-600/20"
                        title={item.nombreLdpObjetivo}
                      >
                        <Paperclip className="w-2.5 h-2.5" />
                        Copiado
                      </span>
                    ) : item.tieneFomag ? (
                      <span
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-alabaster dark:bg-carbon-850 text-graphite dark:text-stone-300 border border-stonehair dark:border-carbon-800"
                        title={item.nombreLdpObjetivo}
                      >
                        Incluido
                      </span>
                    ) : fomagActivo ? (
                      <span
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border border-amber-300/60 dark:border-amber-700/40"
                        title={
                          item.nombreLdpObjetivo
                            ? `Se copiará como ${item.nombreLdpObjetivo}`
                            : undefined
                        }
                      >
                        + Adjuntar
                      </span>
                    ) : (
                      <span className="text-[11px] text-stone-300 dark:text-stone-700">—</span>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
};
