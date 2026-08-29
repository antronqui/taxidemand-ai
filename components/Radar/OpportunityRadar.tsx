'use client';

import { useAppStore } from '@/lib/store';
import { EventCard } from './EventCard';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';

export function OpportunityRadar() {
  const events    = useAppStore((s) => s.filteredEvents()());
  const lastFetch = useAppStore((s) => s.lastFetch);

  const highCount   = events.filter((e) => e.demand_level === 'high').length;
  const mediumCount = events.filter((e) => e.demand_level === 'medium').length;

  return (
    <section className="flex flex-col flex-1 min-h-0">
      {/* Cabecera del radar */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-surface-700 bg-surface-800 flex-shrink-0">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold text-white">Radar de Oportunidades</h2>
          {(highCount > 0 || mediumCount > 0) && (
            <div className="flex gap-1">
              {highCount > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-400 border border-red-500/30">
                  {highCount} alta{highCount !== 1 ? 's' : ''}
                </span>
              )}
              {mediumCount > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/30">
                  {mediumCount} media{mediumCount !== 1 ? 's' : ''}
                </span>
              )}
            </div>
          )}
        </div>

        {lastFetch && (
          <span className="text-[10px] text-gray-600">
            Act. {formatDistanceToNow(lastFetch, { addSuffix: true, locale: es })}
          </span>
        )}
      </div>

      {/* Lista de eventos */}
      <div className="flex-1 overflow-y-auto overscroll-contain">
        {events.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="px-3 py-3 space-y-3 pb-24">
            {events.map((event, idx) => (
              <EventCard key={event.id} event={event} rank={idx + 1} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center h-40 text-center px-6">
      <span className="text-4xl mb-3">🚕</span>
      <p className="text-gray-400 text-sm font-medium">Sin eventos activos</p>
      <p className="text-gray-600 text-xs mt-1">
        No hay eventos próximos con los filtros actuales.<br />
        Los datos se actualizan cada 2 minutos.
      </p>
    </div>
  );
}
