// ============================================================
// Edge Function: update-scores
// Ejecuta el TaxiScoreEngine sobre todos los eventos activos
// y guarda los resultados en demand_scores.
// Se ejecuta cada 30 min vía pg_cron.
//
// POST /functions/v1/update-scores
// Body (opcional): { "event_ids": ["uuid1", "uuid2"] }
// ============================================================

import { supabaseAdmin } from '../_shared/supabase-admin.ts';

// ------------------------------------------------------------------
// Replica del motor de puntuación (sin imports de Node.js).
// Las Edge Functions de Supabase son Deno — no pueden importar
// desde lib/ del proyecto Next.js directamente.
// ------------------------------------------------------------------

type DemandLevel = 'high' | 'medium' | 'low';

interface WeatherSnapshot {
  temperature_c: number;
  precipitation_mm_h: number;
  wind_kmh: number;
  is_raining: boolean;
  is_extreme_cold: boolean;
  is_extreme_heat: boolean;
}

interface ScoreResult {
  score_attendees: number;
  score_timing:    number;
  score_friction:  number;
  score_weather:   number;
  score_traffic:   number;
  demand_level:    DemandLevel;
  peak_window_start: string;
  peak_window_end:   string;
  is_night_hours:    boolean;
  nearest_metro_distance_m: number;
  weather_snapshot: WeatherSnapshot;
}

function scoreAttendees(n: number): number {
  if (n >= 10_000) return 30;
  if (n >= 5_000)  return 25;
  if (n >= 3_000)  return 20;
  if (n >= 1_500)  return 14;
  if (n >= 500)    return 8;
  return 2;
}

function scoreTiming(endsAtMs: number, nowMs: number) {
  const peakStart = endsAtMs - 15 * 60_000;
  const peakEnd   = endsAtMs + 45 * 60_000;
  const coreStart = endsAtMs - 5  * 60_000;
  const coreEnd   = endsAtMs + 20 * 60_000;

  let score = 0;
  if (nowMs >= coreStart && nowMs <= coreEnd)   score = 25;
  else if (nowMs >= peakStart && nowMs <= peakEnd) score = 18;
  else {
    const twoHBefore = endsAtMs - 2 * 3_600_000;
    const twoHAfter  = endsAtMs + 2 * 3_600_000;
    if (nowMs >= twoHBefore && nowMs <= twoHAfter) score = 8;
  }
  return {
    score,
    peakStart: new Date(peakStart).toISOString(),
    peakEnd:   new Date(peakEnd).toISOString(),
  };
}

function scoreFriction(distM: number, nowHour: number) {
  const isNight = nowHour < 6 || nowHour >= 23;
  let score = isNight ? 15 : 0;
  if (distM > 1200) score += 5;
  else if (distM > 800) score += 3;
  return { score: Math.min(score, 20), isNight };
}

function scoreWeather(w: WeatherSnapshot): number {
  if (w.is_raining)       return 15;
  if (w.is_extreme_cold)  return 12;
  if (w.is_extreme_heat)  return 10;
  if (w.wind_kmh > 50)    return 6;
  return 0;
}

function classifyLevel(total: number): DemandLevel {
  if (total >= 70) return 'high';
  if (total >= 40) return 'medium';
  return 'low';
}

const DURATION_MINUTES: Record<string, number> = {
  concert: 180, sport: 150, theater: 120,
  congress: 480, festival: 360, other: 120,
};

function getEndsAtMs(startsAt: string, endsAt: string | null, category: string): number {
  if (endsAt) return new Date(endsAt).getTime();
  const mins = DURATION_MINUTES[category] ?? 120;
  return new Date(startsAt).getTime() + mins * 60_000;
}

// ------------------------------------------------------------------
// Lógica principal: calcula score para un evento
// ------------------------------------------------------------------
function calculateScore(
  event: {
    attendees_est: number;
    starts_at: string;
    estimated_ends_at: string | null;
    category: string;
  },
  weather: WeatherSnapshot,
  nearestMetroM: number,
  hasRestriction: boolean,
  now: Date
): ScoreResult {
  const nowMs   = now.getTime();
  const endsAtMs = getEndsAtMs(event.starts_at, event.estimated_ends_at, event.category);

  const fA = scoreAttendees(event.attendees_est);
  const { score: fB, peakStart, peakEnd } = scoreTiming(endsAtMs, nowMs);
  const { score: fC, isNight } = scoreFriction(nearestMetroM, now.getHours());
  const fD = scoreWeather(weather);
  const fE = hasRestriction ? 10 : 0;

  const total = Math.min(fA + fB + fC + fD + fE, 100);

  return {
    score_attendees:          fA,
    score_timing:             fB,
    score_friction:           fC,
    score_weather:            fD,
    score_traffic:            fE,
    demand_level:             classifyLevel(total),
    peak_window_start:        peakStart,
    peak_window_end:          peakEnd,
    is_night_hours:           isNight,
    nearest_metro_distance_m: nearestMetroM,
    weather_snapshot:         weather,
  };
}

// ------------------------------------------------------------------
// HANDLER PRINCIPAL
// ------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  let filterEventIds: string[] | null = null;

  if (req.method === 'POST') {
    try {
      const body = await req.json();
      if (Array.isArray(body.event_ids) && body.event_ids.length > 0) {
        filterEventIds = body.event_ids;
      }
    } catch {
      // body vacío
    }
  }

  const now = new Date();

  // 1. Cargar eventos activos/próximos
  let eventsQuery = supabaseAdmin
    .from('events')
    .select('id, name, category, starts_at, estimated_ends_at, attendees_est, location')
    .in('status', ['upcoming', 'ongoing'])
    .gte('estimated_ends_at', now.toISOString())
    .lte('starts_at', new Date(now.getTime() + 6 * 3_600_000).toISOString());

  if (filterEventIds) {
    eventsQuery = eventsQuery.in('id', filterEventIds);
  }

  const { data: events, error: evErr } = await eventsQuery;
  if (evErr) {
    return new Response(JSON.stringify({ error: evErr.message }), { status: 500 });
  }
  if (!events || events.length === 0) {
    return new Response(JSON.stringify({ processed: 0, message: 'Sin eventos activos' }), { status: 200 });
  }

  // 2. Cargar clima más reciente (Madrid por defecto — en producción
  //    se cruza por ciudad/coordenada del evento)
  const { data: weatherRows } = await supabaseAdmin
    .from('weather_cache')
    .select('*')
    .order('fetched_at', { ascending: false })
    .limit(5);

  const weatherByCity: Record<string, WeatherSnapshot> = {};
  for (const w of weatherRows ?? []) {
    if (!weatherByCity[w.city]) {
      weatherByCity[w.city] = {
        temperature_c:      w.temperature_c,
        precipitation_mm_h: w.precipitation_mm_h,
        wind_kmh:           w.wind_kmh,
        is_raining:         w.is_raining,
        is_extreme_cold:    w.is_extreme_cold,
        is_extreme_heat:    w.is_extreme_heat,
      };
    }
  }

  const defaultWeather: WeatherSnapshot = {
    temperature_c: 20, precipitation_mm_h: 0,
    wind_kmh: 10, is_raining: false,
    is_extreme_cold: false, is_extreme_heat: false,
  };

  // 3. Obtener restricciones de tráfico activas
  const { data: restrictions } = await supabaseAdmin
    .from('traffic_restrictions')
    .select('event_id')
    .lte('starts_at', now.toISOString())
    .gte('ends_at', now.toISOString());

  const restrictedEventIds = new Set((restrictions ?? []).map((r: { event_id: string }) => r.event_id));

  // 4. Para cada evento, calcular distancia al metro más cercano via RPC
  //    y calcular score
  const scoreRows: Record<string, unknown>[] = [];

  for (const event of events) {
    let nearestMetroM = 800; // fallback razonable

    try {
      const { data: nearestData } = await supabaseAdmin.rpc('get_nearest_metro_distance', {
        p_event_id: event.id,
      });
      if (nearestData && nearestData > 0) {
        nearestMetroM = nearestData;
      }
    } catch {
      // usar fallback
    }

    const weather = weatherByCity['Madrid'] ?? defaultWeather;
    const hasRestriction = restrictedEventIds.has(event.id);

    const score = calculateScore(
      {
        attendees_est:     event.attendees_est ?? 500,
        starts_at:         event.starts_at,
        estimated_ends_at: event.estimated_ends_at,
        category:          event.category,
      },
      weather,
      nearestMetroM,
      hasRestriction,
      now
    );

    scoreRows.push({
      event_id:                 event.id,
      calculated_at:            now.toISOString(),
      score_attendees:          score.score_attendees,
      score_timing:             score.score_timing,
      score_friction:           score.score_friction,
      score_weather:            score.score_weather,
      score_traffic:            score.score_traffic,
      nearest_metro_distance_m: score.nearest_metro_distance_m,
      is_night_hours:           score.is_night_hours,
      weather_snapshot:         score.weather_snapshot,
      peak_window_start:        score.peak_window_start,
      peak_window_end:          score.peak_window_end,
    });
  }

  // 5. Insertar scores en lote
  const { error: insertErr } = await supabaseAdmin
    .from('demand_scores')
    .insert(scoreRows);

  if (insertErr) {
    console.error('[update-scores] Error al insertar scores:', insertErr.message);
    return new Response(JSON.stringify({ error: insertErr.message }), { status: 500 });
  }

  console.log(`[update-scores] ${scoreRows.length} scores calculados y guardados`);

  return new Response(
    JSON.stringify({
      processed:  scoreRows.length,
      ran_at:     now.toISOString(),
      high:       scoreRows.filter((s) => (s as ScoreResult).demand_level === 'high').length,
      medium:     scoreRows.filter((s) => (s as ScoreResult).demand_level === 'medium').length,
      low:        scoreRows.filter((s) => (s as ScoreResult).demand_level === 'low').length,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});
