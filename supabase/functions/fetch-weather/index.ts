// ============================================================
// Edge Function: fetch-weather
// Actualiza el caché de clima llamando a Open-Meteo (gratuito,
// sin API key). Se ejecuta cada 30 min vía pg_cron.
//
// POST /functions/v1/fetch-weather
// Body (opcional): { "cities": [{ "name": "Madrid", "lat": 40.4168, "lng": -3.7038 }] }
// ============================================================

import { supabaseAdmin } from '../_shared/supabase-admin.ts';

interface CityConfig {
  name: string;
  lat: number;
  lng: number;
}

// Ciudades monitorizadas por defecto
const DEFAULT_CITIES: CityConfig[] = [
  { name: 'Madrid',    lat: 40.4168, lng: -3.7038 },
  { name: 'Barcelona', lat: 41.3851, lng:  2.1734 },
  { name: 'Valencia',  lat: 39.4699, lng: -0.3763 },
  { name: 'Sevilla',   lat: 37.3891, lng: -5.9845 },
];

// ------------------------------------------------------------------
// Open-Meteo API — sin coste, sin API key
// Documentación: https://open-meteo.com/en/docs
// Variables WMO: https://open-meteo.com/en/docs#weathervariables
// ------------------------------------------------------------------
interface OpenMeteoResponse {
  current: {
    temperature_2m: number;
    precipitation: number;
    wind_speed_10m: number;
    weather_code: number;
  };
}

async function fetchOpenMeteo(city: CityConfig): Promise<OpenMeteoResponse['current'] | null> {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude',   city.lat.toString());
  url.searchParams.set('longitude',  city.lng.toString());
  url.searchParams.set('current',    'temperature_2m,precipitation,wind_speed_10m,weather_code');
  url.searchParams.set('wind_speed_unit', 'kmh');
  url.searchParams.set('timezone',   'Europe/Madrid');

  try {
    const res = await fetch(url.toString());
    if (!res.ok) {
      console.error(`[fetch-weather] Open-Meteo HTTP ${res.status} para ${city.name}`);
      return null;
    }
    const json: OpenMeteoResponse = await res.json();
    return json.current;
  } catch (err) {
    console.error(`[fetch-weather] Error fetching ${city.name}:`, err);
    return null;
  }
}

// ------------------------------------------------------------------
// Persistencia en weather_cache
// ------------------------------------------------------------------
async function upsertWeather(city: CityConfig, data: OpenMeteoResponse['current']): Promise<void> {
  const validUntil = new Date(Date.now() + 35 * 60_000); // válido 35 min

  const { error } = await supabaseAdmin
    .from('weather_cache')
    .insert({
      location:           `SRID=4326;POINT(${city.lng} ${city.lat})`,
      city:               city.name,
      valid_until:        validUntil.toISOString(),
      temperature_c:      data.temperature_2m,
      precipitation_mm_h: data.precipitation,
      wind_kmh:           data.wind_speed_10m,
      weather_code:       data.weather_code,
      raw_response:       data,
    });

  if (error) {
    console.error(`[fetch-weather] Error guardando clima de ${city.name}:`, error.message);
  } else {
    console.log(`[fetch-weather] ${city.name}: ${data.temperature_2m}°C, ${data.precipitation}mm/h, code=${data.weather_code}`);
  }
}

// ------------------------------------------------------------------
// HANDLER PRINCIPAL
// ------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  let cities = DEFAULT_CITIES;

  if (req.method === 'POST') {
    try {
      const body = await req.json();
      if (Array.isArray(body.cities) && body.cities.length > 0) {
        cities = body.cities;
      }
    } catch {
      // body vacío — usar defaults
    }
  }

  const results: Record<string, string | number>[] = [];

  for (const city of cities) {
    const current = await fetchOpenMeteo(city);
    if (current) {
      await upsertWeather(city, current);
      results.push({
        city:        city.name,
        temp_c:      current.temperature_2m,
        precip_mm_h: current.precipitation,
        wind_kmh:    current.wind_speed_10m,
        code:        current.weather_code,
        status:      'ok',
      });
    } else {
      results.push({ city: city.name, status: 'error' });
    }
  }

  return new Response(JSON.stringify({ updated: results, ran_at: new Date().toISOString() }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
