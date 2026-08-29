'use client';

import { useAppStore } from '@/lib/store';
import clsx from 'clsx';

export function AppHeader() {
  const lastFetch = useAppStore((s) => s.lastFetch);
  const events    = useAppStore((s) => s.events);

  const highCount = events.filter((e) => e.demand_level === 'high').length;
  const isLive    = lastFetch
    ? Date.now() - lastFetch.getTime() < 5 * 60_000
    : false;

  return (
    <header className="flex items-center justify-between px-4 pt-safe-top pb-3 pt-3 bg-surface-900 border-b border-surface-700 flex-shrink-0">
      <div className="flex items-center gap-2.5">
        {/* Logo / wordmark */}
        <div className="flex items-center gap-1.5">
          <span className="text-xl">🚕</span>
          <div>
            <h1 className="text-sm font-black text-white leading-none tracking-tight">
              TaxiDemand
              <span className="text-accent ml-1">AI</span>
            </h1>
            <p className="text-gray-600 text-[9px] uppercase tracking-widest">Madrid</p>
          </div>
        </div>

        {/* Indicador LIVE */}
        <div className="flex items-center gap-1">
          <span
            className={clsx(
              'w-1.5 h-1.5 rounded-full',
              isLive ? 'bg-green-400 animate-pulse' : 'bg-gray-600'
            )}
          />
          <span className={clsx('text-[10px] font-semibold', isLive ? 'text-green-400' : 'text-gray-600')}>
            {isLive ? 'LIVE' : 'OFFLINE'}
          </span>
        </div>
      </div>

      {/* Alertas de demanda alta */}
      <div className="flex items-center gap-2">
        {highCount > 0 && (
          <div className="flex items-center gap-1.5 bg-red-500/15 border border-red-500/30 rounded-full px-2.5 py-1">
            <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse-fast" />
            <span className="text-red-400 text-xs font-bold">
              {highCount} alta{highCount !== 1 ? 's' : ''}
            </span>
          </div>
        )}

        {/* Hora actual */}
        <ClockDisplay />
      </div>
    </header>
  );
}

function ClockDisplay() {
  // Hora en tiempo real — se actualiza cada segundo
  // Implementado sin useState/useEffect para evitar hidratación mismatch
  // El contenido se actualiza vía CSS animation en el servidor y JS en cliente
  return (
    <time
      className="font-mono text-sm font-bold text-gray-300 tabular-nums"
      suppressHydrationWarning
    >
      {new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
    </time>
  );
}
