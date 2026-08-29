import { createClient } from '@supabase/supabase-js';
import type { EventScore, TransportNode, WeatherData } from './types';

// Las variables de entorno se configuran en .env.local (desarrollo)
// y en Vercel Dashboard (producción).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

// ----------------------------------------------------------
// Consultas tipadas para el frontend
// ----------------------------------------------------------

/** Obtiene eventos activos/próximos con su puntuación de demanda. */
export async function getActiveEventScores(): Promise<EventScore[]> {
  const { data, error } = await supabase
    .from('active_event_scores')
    .select('*')
    .order('total_score', { ascending: false });

  if (error) throw new Error(`getActiveEventScores: ${error.message}`);
  return (data ?? []) as EventScore[];
}

/** Obtiene el clima más reciente cacheado para una ciudad. */
export async function getLatestWeather(city: string): Promise<WeatherData | null> {
  const { data, error } = await supabase
    .from('weather_cache')
    .select('*')
    .eq('city', city)
    .order('fetched_at', { ascending: false })
    .limit(1)
    .single();

  if (error) return null;
  return data as WeatherData;
}

/** Obtiene nodos de transporte cercanos a una posición (radio en metros). */
export async function getNearbyTransport(
  lat: number,
  lng: number,
  radiusM = 2000
): Promise<TransportNode[]> {
  // Usa la función PostGIS ST_DWithin via RPC
  const { data, error } = await supabase.rpc('get_nearby_transport', {
    p_lat: lat,
    p_lng: lng,
    p_radius_m: radiusM,
  });

  if (error) throw new Error(`getNearbyTransport: ${error.message}`);
  return (data ?? []) as TransportNode[];
}

/** Calcula distancia en km entre dos coordenadas (Haversine). */
export function haversineKm(
  lat1: number, lng1: number,
  lat2: number, lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
