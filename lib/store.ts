// ============================================================
// TaxiDemand AI — Store global con Zustand
// ============================================================
import { create } from 'zustand';
import type { EventScore, DemandFilters, DriverLocation, WeatherData } from './types';

interface AppState {
  // Datos
  events:        EventScore[];
  weather:       WeatherData | null;
  driverLocation: DriverLocation | null;
  lastFetch:     Date | null;

  // Filtros activos
  filters: DemandFilters;

  // Alerta: evento masivo a punto de terminar cerca del taxista
  alertEvent: EventScore | null;

  // Acciones
  setEvents:        (events: EventScore[]) => void;
  setWeather:       (w: WeatherData) => void;
  setDriverLocation:(loc: DriverLocation) => void;
  setFilters:       (f: Partial<DemandFilters>) => void;
  setAlertEvent:    (e: EventScore | null) => void;

  // Eventos filtrados (getter derivado)
  filteredEvents: () => EventScore[];
}

const DEFAULT_FILTERS: DemandFilters = {
  max_minutes_to_end: null,
  only_raining:       false,
  min_attendees:      null,
  demand_levels:      ['high', 'medium', 'low'],
};

export const useAppStore = create<AppState>((set, get) => ({
  events:         [],
  weather:        null,
  driverLocation: null,
  lastFetch:      null,
  filters:        DEFAULT_FILTERS,
  alertEvent:     null,

  setEvents:        (events) => set({ events, lastFetch: new Date() }),
  setWeather:       (weather) => set({ weather }),
  setDriverLocation:(driverLocation) => set({ driverLocation }),
  setAlertEvent:    (alertEvent) => set({ alertEvent }),

  setFilters: (partial) =>
    set((s) => ({ filters: { ...s.filters, ...partial } })),

  filteredEvents: () => {
    const { events, filters, weather, driverLocation } = get();
    const now = new Date();

    return events.filter((e) => {
      // Filtro de nivel de demanda
      if (!filters.demand_levels.includes(e.demand_level)) return false;

      // Solo eventos que terminan en X minutos
      if (filters.max_minutes_to_end !== null && e.peak_window_end) {
        const minsToEnd =
          (new Date(e.peak_window_end).getTime() - now.getTime()) / 60_000;
        if (minsToEnd > filters.max_minutes_to_end) return false;
      }

      // Solo si hay lluvia activa
      if (filters.only_raining && !weather?.is_raining) return false;

      // Mínimo de asistentes
      if (filters.min_attendees !== null && e.attendees_est < filters.min_attendees)
        return false;

      return true;
    });
  },
}));
