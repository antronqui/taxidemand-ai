'use client';

import { useMemo } from 'react';
import dynamic from 'next/dynamic';
import { useAppStore } from '@/lib/store';
import type { EventScore } from '@/lib/types';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';

// Carga dinámica sin SSR — Leaflet requiere window
const MapContainer   = dynamic(() => import('react-leaflet').then((m) => m.MapContainer),   { ssr: false });
const TileLayer      = dynamic(() => import('react-leaflet').then((m) => m.TileLayer),      { ssr: false });
const Marker         = dynamic(() => import('react-leaflet').then((m) => m.Marker),         { ssr: false });
const Popup          = dynamic(() => import('react-leaflet').then((m) => m.Popup),          { ssr: false });
const CircleMarker   = dynamic(() => import('react-leaflet').then((m) => m.CircleMarker),   { ssr: false });
const HeatmapLayerDynamic = dynamic(
  () => import('./HeatmapLayer').then((m) => m.HeatmapLayer),
  { ssr: false }
);

const DEMAND_COLORS: Record<string, string> = {
  high:   '#ef4444',
  medium: '#f59e0b',
  low:    '#22c55e',
};

const DEMAND_LABELS: Record<string, string> = {
  high:   'ALTA',
  medium: 'MEDIA',
  low:    'BAJA',
};

const CATEGORY_ICONS: Record<string, string> = {
  concert:  '🎵',
  sport:    '⚽',
  theater:  '🎭',
  congress: '🏛',
  festival: '🎪',
  other:    '📍',
};

function EventPopup({ event }: { event: EventScore }) {
  const peakStart = event.peak_window_start ? new Date(event.peak_window_start) : null;
  const peakEnd   = event.peak_window_end   ? new Date(event.peak_window_end)   : null;

  return (
    <div className="min-w-[200px] space-y-2">
      <div className="flex items-start gap-2">
        <span className="text-lg">{CATEGORY_ICONS[event.category] ?? '📍'}</span>
        <div>
          <h3 className="font-bold text-sm text-white leading-tight">{event.name}</h3>
          {event.venue_name && (
            <p className="text-gray-400 text-xs mt-0.5">{event.venue_name}</p>
          )}
        </div>
      </div>

      {/* Score badge */}
      <div className="flex items-center gap-2">
        <span
          className="text-xs font-bold px-2 py-0.5 rounded-full"
          style={{ backgroundColor: DEMAND_COLORS[event.demand_level] + '30', color: DEMAND_COLORS[event.demand_level] }}
        >
          {DEMAND_LABELS[event.demand_level]}
        </span>
        <span className="text-white font-black text-lg">{event.total_score}</span>
        <span className="text-gray-400 text-xs">/ 100 pts</span>
      </div>

      {/* Datos clave */}
      <div className="grid grid-cols-2 gap-1 text-xs">
        <div className="bg-surface-700 rounded p-1.5">
          <p className="text-gray-500 uppercase tracking-wide" style={{ fontSize: 9 }}>Asistentes</p>
          <p className="text-white font-semibold">{event.attendees_est.toLocaleString('es-ES')}</p>
        </div>
        {peakStart && (
          <div className="bg-surface-700 rounded p-1.5">
            <p className="text-gray-500 uppercase tracking-wide" style={{ fontSize: 9 }}>Pico salida</p>
            <p className="text-white font-semibold">
              {format(peakStart, 'HH:mm', { locale: es })} – {peakEnd ? format(peakEnd, 'HH:mm', { locale: es }) : '?'}
            </p>
          </div>
        )}
        <div className="bg-surface-700 rounded p-1.5">
          <p className="text-gray-500 uppercase tracking-wide" style={{ fontSize: 9 }}>Metro</p>
          <p className="text-white font-semibold">
            {event.nearest_metro_distance_m != null
              ? `${Math.round(event.nearest_metro_distance_m)} m`
              : '—'}
          </p>
        </div>
        {event.distance_km != null && (
          <div className="bg-surface-700 rounded p-1.5">
            <p className="text-gray-500 uppercase tracking-wide" style={{ fontSize: 9 }}>Tu distancia</p>
            <p className="text-white font-semibold">{event.distance_km.toFixed(1)} km</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function DemandMap() {
  const events        = useAppStore((s) => s.filteredEvents()());
  const driverLocation = useAppStore((s) => s.driverLocation);

  const center = useMemo<[number, number]>(() => {
    if (driverLocation) return [driverLocation.lat, driverLocation.lng];
    return [
      parseFloat(process.env.NEXT_PUBLIC_DEFAULT_LAT ?? '40.4168'),
      parseFloat(process.env.NEXT_PUBLIC_DEFAULT_LNG ?? '-3.7038'),
    ];
  }, [driverLocation]);

  return (
    <div className="relative w-full" style={{ height: '55dvh', minHeight: 280 }}>
      <MapContainer
        center={center}
        zoom={13}
        style={{ height: '100%', width: '100%' }}
        zoomControl={false}
        attributionControl={false}
      >
        {/* Tiles oscuros de CartoDB */}
        <TileLayer
          url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
          attribution='&copy; <a href="https://carto.com/">CARTO</a>'
          maxZoom={19}
        />

        {/* Heatmap de demanda */}
        <HeatmapLayerDynamic events={events} />

        {/* Marcadores de eventos con popup */}
        {events.map((event) => (
          <CircleMarker
            key={event.id}
            center={[event.lat, event.lng]}
            radius={event.demand_level === 'high' ? 10 : event.demand_level === 'medium' ? 7 : 5}
            pathOptions={{
              color:       DEMAND_COLORS[event.demand_level],
              fillColor:   DEMAND_COLORS[event.demand_level],
              fillOpacity: 0.8,
              weight:      2,
            }}
          >
            <Popup className="dark-popup" maxWidth={260} minWidth={200}>
              <EventPopup event={event} />
            </Popup>
          </CircleMarker>
        ))}

        {/* Posición del taxista */}
        {driverLocation && (
          <CircleMarker
            center={[driverLocation.lat, driverLocation.lng]}
            radius={8}
            pathOptions={{ color: '#facc15', fillColor: '#facc15', fillOpacity: 1, weight: 3 }}
          />
        )}
      </MapContainer>

      {/* Leyenda superpuesta */}
      <div className="absolute bottom-3 left-3 z-[1000] bg-surface-800/90 backdrop-blur rounded-lg px-3 py-2 flex gap-3 text-xs border border-surface-700">
        {Object.entries(DEMAND_LABELS).map(([level, label]) => (
          <div key={level} className="flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-full"
              style={{ backgroundColor: DEMAND_COLORS[level] }}
            />
            <span className="text-gray-300">{label}</span>
          </div>
        ))}
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-accent border border-black" />
          <span className="text-gray-300">Tú</span>
        </div>
      </div>

      {/* Contador de eventos visibles */}
      <div className="absolute top-3 right-3 z-[1000] bg-surface-800/90 backdrop-blur rounded-full px-3 py-1 text-xs border border-surface-700 text-gray-300">
        {events.length} evento{events.length !== 1 ? 's' : ''}
      </div>
    </div>
  );
}
