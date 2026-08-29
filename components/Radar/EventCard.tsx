'use client';

import clsx from 'clsx';
import { formatDistanceToNow, format, isPast } from 'date-fns';
import { es } from 'date-fns/locale';
import type { EventScore } from '@/lib/types';

const CATEGORY_ICONS: Record<string, string> = {
  concert:  '🎵',
  sport:    '⚽',
  theater:  '🎭',
  congress: '🏛',
  festival: '🎪',
  other:    '📍',
};

const DEMAND_CONFIG = {
  high:   { label: 'ALTA',  bar: 'bg-red-500',   text: 'text-red-400',   bg: 'bg-red-500/10   border-red-500/20'   },
  medium: { label: 'MEDIA', bar: 'bg-amber-500',  text: 'text-amber-400', bg: 'bg-amber-500/10 border-amber-500/20' },
  low:    { label: 'BAJA',  bar: 'bg-green-500',  text: 'text-green-400', bg: 'bg-green-500/10 border-green-500/20' },
};

interface Props {
  event: EventScore;
  rank: number;
}

export function EventCard({ event, rank }: Props) {
  const cfg = DEMAND_CONFIG[event.demand_level];
  const peakStart = event.peak_window_start ? new Date(event.peak_window_start) : null;
  const peakEnd   = event.peak_window_end   ? new Date(event.peak_window_end)   : null;
  const isInPeak  = peakStart && peakEnd
    ? Date.now() >= peakStart.getTime() && Date.now() <= peakEnd.getTime()
    : false;

  const peakLabel = peakStart
    ? isPast(peakStart)
      ? `Activo hasta ${peakEnd ? format(peakEnd, 'HH:mm') : '—'}`
      : `Pico ${formatDistanceToNow(peakStart, { addSuffix: true, locale: es })}`
    : null;

  return (
    <article
      className={clsx(
        'relative rounded-xl border p-4 transition-all duration-200',
        'active:scale-[0.98]',
        cfg.bg,
        isInPeak && 'ring-1 ring-offset-1 ring-offset-surface-900',
        isInPeak && event.demand_level === 'high' && 'ring-red-500',
        isInPeak && event.demand_level === 'medium' && 'ring-amber-500',
      )}
    >
      {/* Fila superior: rango + nombre + score */}
      <div className="flex items-start gap-3">
        {/* Número de ranking */}
        <span className="flex-shrink-0 w-7 h-7 rounded-full bg-surface-700 flex items-center justify-center text-xs font-bold text-gray-400">
          {rank}
        </span>

        {/* Info principal */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 mb-0.5">
            <span className="text-base">{CATEGORY_ICONS[event.category] ?? '📍'}</span>
            <h3 className="font-semibold text-sm text-white leading-tight truncate">
              {event.name}
            </h3>
          </div>
          {event.venue_name && (
            <p className="text-gray-500 text-xs truncate">{event.venue_name}</p>
          )}
        </div>

        {/* Score circular */}
        <div className="flex-shrink-0 text-right">
          <div className={clsx('text-2xl font-black leading-none tabular-nums', cfg.text)}>
            {event.total_score}
          </div>
          <div className="text-gray-500 text-[10px] uppercase tracking-widest">pts</div>
        </div>
      </div>

      {/* Barra de score */}
      <div className="mt-3 mb-3 h-1 bg-surface-700 rounded-full overflow-hidden">
        <div
          className={clsx('h-full rounded-full transition-all duration-500', cfg.bar)}
          style={{ width: `${event.total_score}%` }}
        />
      </div>

      {/* Fila de datos: pico | asistentes | distancia | metro */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        {peakLabel && (
          <div className="flex items-center gap-1.5 col-span-2">
            <span className={clsx('w-1.5 h-1.5 rounded-full flex-shrink-0', isInPeak ? 'bg-current animate-pulse-fast' : 'bg-gray-600', cfg.text)} />
            <span className={clsx(isInPeak ? cfg.text : 'text-gray-400', 'font-medium')}>
              {peakLabel}
            </span>
          </div>
        )}

        <div className="flex items-center gap-1 text-gray-400">
          <span>👥</span>
          <span>{event.attendees_est.toLocaleString('es-ES')} pers.</span>
        </div>

        {event.distance_km != null && (
          <div className="flex items-center gap-1 text-gray-400">
            <span>📍</span>
            <span>A {event.distance_km.toFixed(1)} km</span>
          </div>
        )}

        {event.nearest_metro_distance_m != null && (
          <div className="flex items-center gap-1 text-gray-400">
            <span>🚇</span>
            <span>Metro {Math.round(event.nearest_metro_distance_m)} m</span>
          </div>
        )}

        {event.is_night_hours && (
          <div className="flex items-center gap-1 text-amber-400">
            <span>🌙</span>
            <span>Horario nocturno</span>
          </div>
        )}
      </div>

      {/* Desglose de factores (colapsado visualmente como mini-barras) */}
      <div className="mt-3 flex gap-1" title="Desglose: Aforo | Horario | Transporte | Clima | Tráfico">
        {[
          { label: 'A', val: event.score_attendees,  max: 30 },
          { label: 'B', val: event.score_timing,     max: 25 },
          { label: 'C', val: event.score_friction,   max: 20 },
          { label: 'D', val: event.score_weather,    max: 15 },
          { label: 'E', val: event.score_traffic,    max: 10 },
        ].map((f) => (
          <div key={f.label} className="flex-1 flex flex-col items-center gap-0.5">
            <div className="w-full h-1 bg-surface-600 rounded-full overflow-hidden">
              <div
                className={clsx('h-full rounded-full', cfg.bar, 'opacity-80')}
                style={{ width: `${(f.val / f.max) * 100}%` }}
              />
            </div>
            <span className="text-gray-600 font-mono" style={{ fontSize: 8 }}>{f.label}</span>
          </div>
        ))}
      </div>
    </article>
  );
}
