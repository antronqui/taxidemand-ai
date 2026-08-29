// ============================================================
// Edge Function: fetch-events
// Ingesta eventos desde Ticketmaster, Eventbrite y API-Football.
// Se ejecuta cada 3 horas vía pg_cron o GitHub Actions.
//
// POST /functions/v1/fetch-events
// Body (opcional): { "city": "Madrid", "sources": ["ticketmaster"] }
// ============================================================

import { supabaseAdmin } from '../_shared/supabase-admin.ts';

// ------------------------------------------------------------------
// Tipos internos de la función
// ------------------------------------------------------------------
interface NormalizedEvent {
  external_id: string;
  source: string;
  name: string;
  category: string;
  venue_name: string | null;
  address: string | null;
  lat: number;
  lng: number;
  starts_at: string;       // ISO 8601
  ends_at: string | null;
  attendees_min: number;
  attendees_max: number;
  raw_data: unknown;
}

// ------------------------------------------------------------------
// TICKETMASTER — Normalización
// Docs: https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/
// ------------------------------------------------------------------
async function fetchTicketmaster(city: string): Promise<NormalizedEvent[]> {
  const apiKey = Deno.env.get('TICKETMASTER_API_KEY');
  if (!apiKey) {
    console.warn('[fetch-events] TICKETMASTER_API_KEY no configurada, omitiendo fuente.');
    return [];
  }

  const url = new URL('https://app.ticketmaster.com/discovery/v2/events.json');
  url.searchParams.set('apikey', apiKey);
  url.searchParams.set('city', city);
  url.searchParams.set('countryCode', 'ES');
  url.searchParams.set('size', '100');
  url.searchParams.set('sort', 'date,asc');
  // Solo los próximos 7 días
  url.searchParams.set('startDateTime', new Date().toISOString().split('.')[0] + 'Z');
  const endDate = new Date(Date.now() + 7 * 24 * 60 * 60_000);
  url.searchParams.set('endDateTime', endDate.toISOString().split('.')[0] + 'Z');

  const res = await fetch(url.toString());
  if (!res.ok) {
    console.error(`[Ticketmaster] HTTP ${res.status}: ${await res.text()}`);
    return [];
  }

  const json = await res.json();
  const rawEvents = json._embedded?.events ?? [];

  return rawEvents
    .filter((e: Record<string, unknown>) => {
      const venue = (e._embedded as Record<string, unknown>)?.venues?.[0] as Record<string, unknown> | undefined;
      return venue?.location != null;
    })
    .map((e: Record<string, unknown>): NormalizedEvent => {
      const venue = ((e._embedded as Record<string, unknown>)?.venues as Record<string, unknown>[])?.[0] ?? {};
      const loc = venue.location as { longitude: string; latitude: string } | undefined;
      const dates = e.dates as Record<string, unknown>;
      const startDate = (dates?.start as Record<string, unknown>)?.dateTime as string;

      return {
        external_id: e.id as string,
        source: 'ticketmaster',
        name: e.name as string,
        category: mapTicketmasterCategory(
          ((e.classifications as Record<string, unknown>[])?.[0]?.segment as Record<string, unknown>)?.name as string
        ),
        venue_name: venue.name as string | null,
        address: [
          (venue.address as Record<string, unknown>)?.line1,
          venue.city ? (venue.city as Record<string, unknown>).name : null,
        ]
          .filter(Boolean)
          .join(', ') || null,
        lat: parseFloat(loc?.latitude ?? '0'),
        lng: parseFloat(loc?.longitude ?? '0'),
        starts_at: startDate,
        ends_at: null,
        attendees_min: 0,
        attendees_max: estimateCapacity(
          (venue.upcomingEvents as Record<string, unknown>)?._total as number | undefined
        ),
        raw_data: e,
      };
    });
}

function mapTicketmasterCategory(segment: string | undefined): string {
  const map: Record<string, string> = {
    Music: 'concert',
    Sports: 'sport',
    'Arts & Theatre': 'theater',
    Film: 'other',
    Miscellaneous: 'other',
  };
  return map[segment ?? ''] ?? 'other';
}

function estimateCapacity(total: number | undefined): number {
  if (!total || total < 1) return 1000;
  if (total > 10) return 5000;
  return 2000;
}

// ------------------------------------------------------------------
// EVENTBRITE — Normalización
// Docs: https://www.eventbrite.com/platform/api
// ------------------------------------------------------------------
async function fetchEventbrite(city: string): Promise<NormalizedEvent[]> {
  const apiKey = Deno.env.get('EVENTBRITE_API_KEY');
  if (!apiKey) {
    console.warn('[fetch-events] EVENTBRITE_API_KEY no configurada, omitiendo fuente.');
    return [];
  }

  const url = new URL('https://www.eventbriteapi.com/v3/events/search/');
  url.searchParams.set('location.address', city);
  url.searchParams.set('location.within', '20km');
  url.searchParams.set('start_date.range_start', new Date().toISOString());
  url.searchParams.set('expand', 'venue,ticket_availability');
  url.searchParams.set('page_size', '50');

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${apiKey}` },
  });

  if (!res.ok) {
    console.error(`[Eventbrite] HTTP ${res.status}: ${await res.text()}`);
    return [];
  }

  const json = await res.json();
  const rawEvents = json.events ?? [];

  return rawEvents
    .filter((e: Record<string, unknown>) => {
      const venue = e.venue as Record<string, unknown> | undefined;
      return venue?.latitude && venue?.longitude;
    })
    .map((e: Record<string, unknown>): NormalizedEvent => {
      const venue = e.venue as Record<string, unknown>;
      const availability = e.ticket_availability as Record<string, unknown> | undefined;

      return {
        external_id: e.id as string,
        source: 'eventbrite',
        name: (e.name as Record<string, unknown>)?.text as string,
        category: mapEventbriteCategory(
          (e.category_id as string) ?? ''
        ),
        venue_name: venue.name as string | null,
        address: venue.address
          ? (venue.address as Record<string, unknown>).localized_address_display as string
          : null,
        lat: parseFloat(venue.latitude as string),
        lng: parseFloat(venue.longitude as string),
        starts_at: (e.start as Record<string, unknown>)?.utc as string,
        ends_at:   (e.end   as Record<string, unknown>)?.utc as string ?? null,
        attendees_min: 0,
        attendees_max: availability?.maximum_ticket_price
          ? 500
          : (e.capacity as number | null) ?? 500,
        raw_data: e,
      };
    });
}

function mapEventbriteCategory(categoryId: string): string {
  // https://www.eventbrite.com/platform/api#/reference/category/list/list-categories
  const map: Record<string, string> = {
    '103': 'concert',  // Music
    '108': 'sport',    // Sports & Fitness
    '105': 'theater',  // Performing & Visual Arts
    '101': 'congress', // Business & Professional
  };
  return map[categoryId] ?? 'other';
}

// ------------------------------------------------------------------
// API-FOOTBALL — Partidos de fútbol en España
// Docs: https://www.api-football.com/documentation-v3
// ------------------------------------------------------------------
async function fetchFootball(): Promise<NormalizedEvent[]> {
  const apiKey = Deno.env.get('API_FOOTBALL_KEY');
  if (!apiKey) {
    console.warn('[fetch-events] API_FOOTBALL_KEY no configurada, omitiendo fuente.');
    return [];
  }

  // Liga española (La Liga = 140) + Copa del Rey = 143
  const leagueIds = ['140', '143'];
  const results: NormalizedEvent[] = [];

  for (const leagueId of leagueIds) {
    const url = new URL('https://v3.football.api-sports.io/fixtures');
    url.searchParams.set('league', leagueId);
    url.searchParams.set('season', new Date().getFullYear().toString());
    url.searchParams.set('next', '14');  // próximos 14 partidos

    const res = await fetch(url.toString(), {
      headers: { 'x-apisports-key': apiKey },
    });

    if (!res.ok) continue;

    const json = await res.json();
    const fixtures = json.response ?? [];

    // Coordenadas de estadios principales en España
    const STADIUM_COORDS: Record<string, [number, number]> = {
      'Santiago Bernabeu':   [40.4531, -3.6883],
      'Spotify Camp Nou':    [41.3809,  2.1228],
      'Civitas Metropolitano': [40.4361, -3.5992],
      'Mestalla':            [39.4747, -0.3585],
      'Estadio de la Ceramica': [39.9440, -0.1017],
      'Ramon Sanchez Pizjuan': [37.3839, -5.9706],
      'San Mames':           [43.2641, -2.9496],
    };

    for (const f of fixtures) {
      const venueName: string = f.fixture?.venue?.name ?? 'Estadio desconocido';
      const coords = STADIUM_COORDS[venueName] ?? [40.4168, -3.7038];

      results.push({
        external_id: String(f.fixture?.id),
        source: 'api_football',
        name: `${f.teams?.home?.name} vs ${f.teams?.away?.name}`,
        category: 'sport',
        venue_name: venueName,
        address: f.fixture?.venue?.city ?? null,
        lat: coords[0],
        lng: coords[1],
        starts_at: f.fixture?.date ?? new Date().toISOString(),
        ends_at: null,
        attendees_min: 40_000,
        attendees_max: 85_000,
        raw_data: f,
      });
    }
  }

  return results;
}

// ------------------------------------------------------------------
// PERSISTENCIA — Upsert en Supabase
// Usa ON CONFLICT (source, external_id) para no duplicar.
// ------------------------------------------------------------------
async function upsertEvents(events: NormalizedEvent[]): Promise<number> {
  if (events.length === 0) return 0;

  // Convertir lat/lng a formato WKT que PostGIS acepta via Supabase
  const rows = events.map((e) => ({
    external_id: e.external_id,
    source:      e.source,
    name:        e.name,
    category:    e.category,
    venue_name:  e.venue_name,
    address:     e.address,
    // Supabase acepta WKT en columnas geography con el cast correcto
    location: `SRID=4326;POINT(${e.lng} ${e.lat})`,
    starts_at:     e.starts_at,
    ends_at:       e.ends_at,
    attendees_min: e.attendees_min,
    attendees_max: e.attendees_max,
    raw_data:      e.raw_data,
    status:        'upcoming',
  }));

  const { error, count } = await supabaseAdmin
    .from('events')
    .upsert(rows, {
      onConflict: 'source,external_id',
      ignoreDuplicates: false,
      count: 'exact',
    });

  if (error) throw new Error(`upsertEvents: ${error.message}`);
  return count ?? rows.length;
}

// ------------------------------------------------------------------
// HANDLER PRINCIPAL
// ------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  if (req.method !== 'POST' && req.method !== 'GET') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  let city = 'Madrid';
  let sources = ['ticketmaster', 'eventbrite', 'api_football'];

  if (req.method === 'POST') {
    try {
      const body = await req.json();
      if (body.city) city = body.city;
      if (Array.isArray(body.sources)) sources = body.sources;
    } catch {
      // body vacío — usar defaults
    }
  }

  const results: Record<string, number | string> = {};

  try {
    const fetchers: Promise<NormalizedEvent[]>[] = [];

    if (sources.includes('ticketmaster')) fetchers.push(fetchTicketmaster(city));
    if (sources.includes('eventbrite'))   fetchers.push(fetchEventbrite(city));
    if (sources.includes('api_football')) fetchers.push(fetchFootball());

    const allResults = await Promise.allSettled(fetchers);
    const events: NormalizedEvent[] = [];

    for (const result of allResults) {
      if (result.status === 'fulfilled') {
        events.push(...result.value);
      } else {
        console.error('[fetch-events] Error en fetcher:', result.reason);
      }
    }

    const upserted = await upsertEvents(events);
    results.fetched  = events.length;
    results.upserted = upserted;
    results.city     = city;
    results.sources  = sources.join(',');
    results.ran_at   = new Date().toISOString();

    console.log(`[fetch-events] OK — ${events.length} eventos obtenidos, ${upserted} guardados`);
  } catch (err) {
    console.error('[fetch-events] Error fatal:', err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return new Response(JSON.stringify(results), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
