'use client';

import dynamic from 'next/dynamic';
import { useGeolocation } from '@/lib/useGeolocation';
import { useDataFetcher } from '@/lib/useDataFetcher';
import { AppHeader } from '@/components/AppHeader';
import { QuickFilters } from '@/components/Filters/QuickFilters';
import { AlertBanner } from '@/components/Alert/AlertBanner';
import { OpportunityRadar } from '@/components/Radar/OpportunityRadar';

// El mapa se carga en cliente puro (Leaflet necesita window)
const DemandMap = dynamic(
  () => import('@/components/Map/DemandMap').then((m) => m.DemandMap),
  {
    ssr: false,
    loading: () => (
      <div
        className="w-full bg-surface-800 animate-pulse flex items-center justify-center text-gray-600 text-sm"
        style={{ height: '55dvh', minHeight: 280 }}
      >
        Cargando mapa...
      </div>
    ),
  }
);

export default function HomePage() {
  // Inicialización de hooks globales — se ejecutan una sola vez en el árbol
  useGeolocation();
  useDataFetcher();

  return (
    <>
      {/* Alerta flotante — aparece cuando hay evento masivo próximo */}
      <AlertBanner />

      {/* Layout principal: columna completa, sin scroll en el contenedor raíz */}
      <main className="flex flex-col h-dvh bg-surface-900 overflow-hidden">
        <AppHeader />
        <QuickFilters />

        {/* Mapa de calor — altura fija */}
        <DemandMap />

        {/* Radar de oportunidades — ocupa el resto y hace scroll interno */}
        <OpportunityRadar />
      </main>
    </>
  );
}
