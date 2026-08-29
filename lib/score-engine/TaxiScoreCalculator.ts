// ============================================================
// TaxiDemand AI — Motor de Puntuación de Demanda
// Algoritmo ponderado P (0-100) basado en 5 factores:
//   A: Aforo (0-30)
//   B: Ventana temporal (0-25)
//   C: Fricción transporte público (0-20)
//   D: Climatología (0-15)
//   E: Tráfico/Restricciones (0-10)
// ============================================================

import type { ScoreBreakdown, ScoreInput, DemandLevel } from '../types';

// ----------------------------------------------------------
// FACTOR A — Aforo / Asistencia Estimada (0-30 pts)
// ----------------------------------------------------------
function scoreAttendees(attendees: number): number {
  if (attendees >= 10_000) return 30;
  if (attendees >= 5_000)  return 25;
  if (attendees >= 3_000)  return 20;
  if (attendees >= 1_500)  return 14;
  if (attendees >= 500)    return 8;
  return 2;
}

// ----------------------------------------------------------
// FACTOR B — Ventana Temporal de Salida (0-25 pts)
// Pico: desde 15 min ANTES de que acabe hasta 45 min DESPUÉS.
// Máximo rendimiento en el núcleo [fin - 5min, fin + 20min].
// ----------------------------------------------------------
function scoreTiming(endsAt: Date, now: Date): { score: number; peakStart: Date; peakEnd: Date } {
  const peakStart = new Date(endsAt.getTime() - 15 * 60_000);   // -15 min
  const peakEnd   = new Date(endsAt.getTime() + 45 * 60_000);   // +45 min
  const coreStart = new Date(endsAt.getTime() - 5  * 60_000);
  const coreEnd   = new Date(endsAt.getTime() + 20 * 60_000);

  const nowMs = now.getTime();

  if (nowMs >= coreStart.getTime() && nowMs <= coreEnd.getTime()) {
    return { score: 25, peakStart, peakEnd };
  }
  if (nowMs >= peakStart.getTime() && nowMs <= peakEnd.getTime()) {
    return { score: 18, peakStart, peakEnd };
  }

  // Puntuación decreciente fuera de ventana pero < 2h para avisar al taxista
  const twoHoursBefore = new Date(endsAt.getTime() - 2 * 60 * 60_000);
  const twoHoursAfter  = new Date(endsAt.getTime() + 2 * 60 * 60_000);
  if (nowMs >= twoHoursBefore.getTime() && nowMs <= twoHoursAfter.getTime()) {
    return { score: 8, peakStart, peakEnd };
  }

  return { score: 0, peakStart, peakEnd };
}

// ----------------------------------------------------------
// FACTOR C — Fricción del Transporte Público (0-20 pts)
// Aumenta cuando el transporte público no es una alternativa
// real (horario nocturno o estación lejana).
// ----------------------------------------------------------
function scoreFriction(
  nearestMetroM: number,
  now: Date
): { score: number; isNight: boolean } {
  let score = 0;
  const hour = now.getHours();
  // Hora nocturna: metro reducido/cerrado (00:00 - 06:00 + 23:30 - 00:00)
  const isNight = hour < 6 || hour >= 23;

  if (isNight) score += 15;

  if (nearestMetroM > 1200) score += 5;       // muy lejos
  else if (nearestMetroM > 800) score += 3;   // lejos

  return { score: Math.min(score, 20), isNight };
}

// ----------------------------------------------------------
// FACTOR D — Climatología (0-15 pts)
// Open-Meteo: lluvia > 2mm/h, frío < 3°C, calor > 38°C.
// ----------------------------------------------------------
function scoreWeather(weather: ScoreInput['weather']): number {
  if (weather.is_raining)       return 15;
  if (weather.is_extreme_cold)  return 12;
  if (weather.is_extreme_heat)  return 10;
  if (weather.wind_kmh > 50)    return 6;   // viento fuerte
  return 0;
}

// ----------------------------------------------------------
// FACTOR E — Tráfico / Restricciones (0-10 pts)
// ----------------------------------------------------------
function scoreTraffic(hasRestriction: boolean): number {
  return hasRestriction ? 10 : 0;
}

// ----------------------------------------------------------
// Clasificación de nivel de demanda
// ----------------------------------------------------------
function classifyLevel(total: number): DemandLevel {
  if (total >= 70) return 'high';
  if (total >= 40) return 'medium';
  return 'low';
}

// ----------------------------------------------------------
// FUNCIÓN PRINCIPAL: calculate(input) → ScoreBreakdown
// ----------------------------------------------------------
export function calculate(input: ScoreInput): ScoreBreakdown {
  const now = input.now ?? new Date();

  const endsAt = input.event.estimated_ends_at
    ? new Date(input.event.estimated_ends_at)
    : addDefaultDuration(new Date(input.event.starts_at), input.event.category);

  const factorA = scoreAttendees(input.event.attendees_est);
  const { score: factorB, peakStart, peakEnd } = scoreTiming(endsAt, now);
  const { score: factorC, isNight } = scoreFriction(input.nearest_metro_distance_m, now);
  const factorD = scoreWeather(input.weather);
  const factorE = scoreTraffic(input.has_traffic_restriction);

  const total = factorA + factorB + factorC + factorD + factorE;

  return {
    score_attendees: factorA,
    score_timing:    factorB,
    score_friction:  factorC,
    score_weather:   factorD,
    score_traffic:   factorE,
    total_score:     Math.min(total, 100),
    demand_level:    classifyLevel(total),
    peak_window_start: peakStart,
    peak_window_end:   peakEnd,
    is_night_hours:    isNight,
  };
}

// ----------------------------------------------------------
// Duración típica por categoría (cuando ends_at es NULL)
// ----------------------------------------------------------
function addDefaultDuration(start: Date, category: string): Date {
  const durations: Record<string, number> = {
    concert:  3 * 60,
    sport:    2.5 * 60,
    theater:  2 * 60,
    congress: 8 * 60,
    festival: 6 * 60,
    other:    2 * 60,
  };
  const minutesToAdd = durations[category] ?? 120;
  return new Date(start.getTime() + minutesToAdd * 60_000);
}

// ----------------------------------------------------------
// Utilidad: calcula puntuación para una lista de eventos
// y los ordena por demanda descendente.
// ----------------------------------------------------------
export function rankEvents<T extends ScoreInput>(
  events: T[]
): Array<T & { breakdown: ScoreBreakdown }> {
  return events
    .map((e) => ({ ...e, breakdown: calculate(e) }))
    .sort((a, b) => b.breakdown.total_score - a.breakdown.total_score);
}
