/**
 * ============================================================================
 * HOOK DE LÓGICA: COLA REACTIVA DE TELEMETRÍA Y ALERTAS DE PROCESOS
 * ============================================================================
 * Mantiene la pila viva de eventos de proceso permitiendo mutación en sitio
 * (de LOADING a estado final). El ciclo de vida visual y pausa por hover
 * es gobernado en sincronía exacta de fotogramas por el componente orbital.
 */

import { useState, useCallback } from 'react';
import type { AlertaProceso, TipoAlertaProceso } from '../types/clinical';

interface OpcionesEmitirAlerta {
  id?: string;
  tipo: TipoAlertaProceso;
  titulo: string;
  descripcion?: string;
  duracionMs?: number;
}

export function useProcessAlerts() {
  const [alertas, setAlertas] = useState<AlertaProceso[]>([]);

  const cerrarAlerta = useCallback((id: string) => {
    setAlertas((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const emitirAlerta = useCallback(
    ({ id, tipo, titulo, descripcion, duracionMs }: OpcionesEmitirAlerta): string => {
      const alertaId =
        id || `alerta-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const tiempoEfectivo =
        tipo === 'LOADING' ? 0 : duracionMs ?? (tipo === 'ERROR' ? 5600 : 3900);

      const nueva: AlertaProceso = {
        id: alertaId,
        tipo,
        titulo,
        descripcion,
        duracionMs: tiempoEfectivo,
      };

      setAlertas((prev) => {
        const indice = prev.findIndex((a) => a.id === alertaId);
        if (indice !== -1) {
          const restantes = prev.filter((a) => a.id !== alertaId);
          return [...restantes, nueva];
        }
        return [...prev.slice(-3), nueva];
      });

      return alertaId;
    },
    []
  );

  return {
    alertas,
    emitirAlerta,
    cerrarAlerta,
  };
}
