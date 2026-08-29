'use client';

import { useEffect, useRef } from 'react';
import { useAppStore } from '@/lib/store';
import { formatDistanceToNow } from 'date-fns';
import { es } from 'date-fns/locale';

export function AlertBanner() {
  const alertEvent = useAppStore((s) => s.alertEvent);
  const audioRef   = useRef<AudioContext | null>(null);

  // Pitido de alerta mediante Web Audio API (sin archivo externo)
  useEffect(() => {
    if (!alertEvent) return;

    try {
      const ctx = new AudioContext();
      audioRef.current = ctx;

      const playBeep = (freq: number, start: number, duration: number) => {
        const osc  = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.value = freq;
        osc.type = 'sine';
        gain.gain.setValueAtTime(0.3, ctx.currentTime + start);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + duration);
        osc.start(ctx.currentTime + start);
        osc.stop(ctx.currentTime + start + duration);
      };

      playBeep(880, 0,    0.15);
      playBeep(1100, 0.2, 0.15);
      playBeep(880, 0.4,  0.25);
    } catch {
      // El navegador puede bloquear AudioContext sin gesto del usuario
    }

    return () => { audioRef.current?.close(); };
  }, [alertEvent?.id]);

  if (!alertEvent) return null;

  const timeLabel = alertEvent.peak_window_start
    ? formatDistanceToNow(new Date(alertEvent.peak_window_start), { addSuffix: true, locale: es })
    : 'ahora';

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="
        fixed top-0 left-0 right-0 z-[9999]
        bg-gradient-to-r from-red-600 to-red-500
        animate-slide-up
        safe-area-top
      "
    >
      <div className="flex items-center gap-3 px-4 py-3 max-w-lg mx-auto">
        {/* Icono pulsante */}
        <div className="relative flex-shrink-0">
          <span className="absolute inline-flex h-4 w-4 rounded-full bg-white opacity-75"
                style={{ animation: 'pulseRing 1s ease-out infinite' }} />
          <span className="relative inline-flex h-4 w-4 rounded-full bg-white" />
        </div>

        <div className="flex-1 min-w-0">
          <p className="font-bold text-white text-sm leading-tight truncate">
            ¡EVENTO MASIVO PRÓXIMO!
          </p>
          <p className="text-red-100 text-xs truncate">
            {alertEvent.name} — Pico de salida {timeLabel}
          </p>
        </div>

        <div className="flex-shrink-0 text-right">
          <span className="text-white font-black text-xl leading-none">
            {alertEvent.total_score}
          </span>
          <p className="text-red-200 text-xs">pts</p>
        </div>
      </div>
    </div>
  );
}
