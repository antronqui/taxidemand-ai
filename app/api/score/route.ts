// API Route: POST /api/score
// Calcula el score para un evento dado con datos de clima actuales.
// Útil para recalcular en cliente sin esperar el Cron de 30 min.

import { NextRequest, NextResponse } from 'next/server';
import { calculate } from '@/lib/score-engine/TaxiScoreCalculator';
import type { ScoreInput } from '@/lib/types';

export async function POST(req: NextRequest) {
  let body: Partial<ScoreInput>;

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }

  if (!body.event || !body.weather || body.nearest_metro_distance_m == null) {
    return NextResponse.json(
      { error: 'Faltan campos requeridos: event, weather, nearest_metro_distance_m' },
      { status: 422 }
    );
  }

  const result = calculate(body as ScoreInput);

  return NextResponse.json(result, {
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}
