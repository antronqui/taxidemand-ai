'use client';

import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import type { EventScore } from '@/lib/types';

interface HeatPoint {
  lat: number;
  lng: number;
  intensity: number; // 0.0 – 1.0
}

interface Props {
  events: EventScore[];
}

// Convierte el nivel de demanda a intensidad de calor
function toHeatIntensity(score: number): number {
  return Math.max(0.1, Math.min(1.0, score / 100));
}

export function HeatmapLayer({ events }: Props) {
  const map      = useMap();
  const layerRef = useRef<unknown>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // leaflet.heat se carga dinámicamente para evitar SSR
    import('leaflet.heat').then(() => {
      // @ts-expect-error — leaflet.heat augmenta L en el namespace global
      const L = window.L ?? (await import('leaflet')).default;
      if (!L?.heatLayer) return;

      // Eliminar capa anterior
      if (layerRef.current) {
        map.removeLayer(layerRef.current as L.Layer);
      }

      const points: HeatPoint[] = events.map((e) => ({
        lat:       e.lat,
        lng:       e.lng,
        intensity: toHeatIntensity(e.total_score),
      }));

      // @ts-expect-error — tipado de L.heatLayer no está en @types/leaflet
      const heat = L.heatLayer(
        points.map((p) => [p.lat, p.lng, p.intensity]),
        {
          radius:    35,
          blur:      25,
          maxZoom:   14,
          max:       1.0,
          gradient: {
            0.0:  '#22c55e',  // verde — baja
            0.4:  '#f59e0b',  // ámbar — media
            0.7:  '#ef4444',  // rojo — alta
            1.0:  '#ff0000',  // rojo intenso — crítico
          },
        }
      );

      heat.addTo(map);
      layerRef.current = heat;
    });

    return () => {
      if (layerRef.current) {
        map.removeLayer(layerRef.current as L.Layer);
      }
    };
  }, [events, map]);

  return null;
}
