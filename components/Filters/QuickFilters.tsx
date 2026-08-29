'use client';

import { useAppStore } from '@/lib/store';
import clsx from 'clsx';
import type { DemandLevel } from '@/lib/types';

interface Chip {
  id: string;
  label: string;
  icon: string;
  active: (state: ReturnType<typeof useAppStore.getState>['filters'], weather: ReturnType<typeof useAppStore.getState>['weather']) => boolean;
  toggle: () => void;
}

export function QuickFilters() {
  const { filters, weather, setFilters } = useAppStore();

  const chips: Chip[] = [
    {
      id: 'urgent',
      label: '< 30 min',
      icon: '⚡',
      active: (f) => f.max_minutes_to_end === 30,
      toggle: () =>
        setFilters({ max_minutes_to_end: filters.max_minutes_to_end === 30 ? null : 30 }),
    },
    {
      id: 'rain',
      label: 'Lluvia',
      icon: '🌧',
      active: (f) => f.only_raining,
      toggle: () => setFilters({ only_raining: !filters.only_raining }),
    },
    {
      id: 'big',
      label: '+2.000',
      icon: '👥',
      active: (f) => f.min_attendees === 2000,
      toggle: () =>
        setFilters({ min_attendees: filters.min_attendees === 2000 ? null : 2000 }),
    },
    {
      id: 'high',
      label: 'Alta',
      icon: '🔴',
      active: (f) => f.demand_levels.includes('high') && f.demand_levels.length === 1,
      toggle: () =>
        setFilters({
          demand_levels:
            filters.demand_levels.length === 1 && filters.demand_levels[0] === 'high'
              ? (['high', 'medium', 'low'] as DemandLevel[])
              : (['high'] as DemandLevel[]),
        }),
    },
  ];

  const activeCount = [
    filters.max_minutes_to_end !== null,
    filters.only_raining,
    filters.min_attendees !== null,
    filters.demand_levels.length < 3,
  ].filter(Boolean).length;

  return (
    <div className="flex items-center gap-2 px-4 py-2 overflow-x-auto scrollbar-hide bg-surface-800 border-b border-surface-700">
      {/* Indicador de clima en tiempo real */}
      {weather && (
        <div className="flex-shrink-0 flex items-center gap-1.5 bg-surface-700 rounded-full px-3 py-1.5 text-xs text-gray-300">
          <span>{weather.is_raining ? '🌧' : weather.temperature_c < 3 ? '🥶' : weather.temperature_c > 35 ? '🌡' : '🌤'}</span>
          <span className="font-mono font-semibold">{weather.temperature_c.toFixed(0)}°C</span>
          {weather.is_raining && (
            <span className="text-blue-400">{weather.precipitation_mm_h.toFixed(1)}mm/h</span>
          )}
        </div>
      )}

      {/* Divisor */}
      <div className="w-px h-6 bg-surface-600 flex-shrink-0" />

      {/* Chips de filtro */}
      {chips.map((chip) => {
        const isActive = chip.active(filters, weather);
        return (
          <button
            key={chip.id}
            onClick={chip.toggle}
            className={clsx(
              'flex-shrink-0 flex items-center gap-1.5 rounded-full px-3 py-1.5',
              'text-xs font-semibold transition-all duration-150 active:scale-95',
              'border',
              isActive
                ? 'bg-accent/20 text-accent border-accent/50'
                : 'bg-surface-700 text-gray-400 border-surface-600 hover:border-gray-500'
            )}
          >
            <span>{chip.icon}</span>
            <span>{chip.label}</span>
          </button>
        );
      })}

      {/* Botón reset si hay filtros activos */}
      {activeCount > 0 && (
        <button
          onClick={() =>
            setFilters({ max_minutes_to_end: null, only_raining: false, min_attendees: null, demand_levels: ['high', 'medium', 'low'] })
          }
          className="flex-shrink-0 text-xs text-gray-500 underline px-1 py-1.5"
        >
          Limpiar
        </button>
      )}
    </div>
  );
}
