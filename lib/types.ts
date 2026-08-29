// ============================================================
// TaxiDemand AI — Tipos globales TypeScript
// ============================================================

export type DemandLevel = 'high' | 'medium' | 'low';

export type EventCategory =
  | 'concert'
  | 'sport'
  | 'theater'
  | 'congress'
  | 'festival'
  | 'other';

export type EventStatus = 'upcoming' | 'ongoing' | 'finished' | 'cancelled';

export type TransportNodeType =
  | 'metro'
  | 'cercanias'
  | 'bus_interchange'
  | 'hospital'
  | 'airport';

// ----------------------------------------------------------
// Evento enriquecido (resultado de active_event_scores view)
// ----------------------------------------------------------
export interface EventScore {
  id: string;
  name: string;
  category: EventCategory;
  venue_name: string | null;
  address: string | null;
  lat: number;
  lng: number;
  starts_at: string;
  estimated_ends_at: string | null;
  attendees_est: number;
  status: EventStatus;

  // Scores
  total_score: number;
  demand_level: DemandLevel;
  score_attendees: number;
  score_timing: number;
  score_friction: number;
  score_weather: number;
  score_traffic: number;

  // Contexto
  peak_window_start: string | null;
  peak_window_end: string | null;
  nearest_metro_distance_m: number | null;
  is_night_hours: boolean;
  score_updated_at: string;

  // Calculados en cliente
  distance_km?: number;  // distancia desde posición del taxista
}

// ----------------------------------------------------------
// Nodo de transporte público
// ----------------------------------------------------------
export interface TransportNode {
  id: string;
  node_type: TransportNodeType;
  name: string;
  lat: number;
  lng: number;
  lines: string[];
  city: string;
  last_service_weekday: string | null;
  last_service_weekend: string | null;
}

// ----------------------------------------------------------
// Caché de clima
// ----------------------------------------------------------
export interface WeatherData {
  temperature_c: number;
  precipitation_mm_h: number;
  wind_kmh: number;
  weather_code: number;
  is_raining: boolean;
  is_extreme_cold: boolean;
  is_extreme_heat: boolean;
  fetched_at: string;
}

// ----------------------------------------------------------
// Payload del TaxiScoreEngine (entrada)
// ----------------------------------------------------------
export interface ScoreInput {
  event: Pick<
    EventScore,
    | 'attendees_est'
    | 'starts_at'
    | 'estimated_ends_at'
    | 'lat'
    | 'lng'
    | 'category'
  >;
  weather: WeatherData;
  nearest_metro_distance_m: number;
  has_traffic_restriction: boolean;
  now?: Date;
}

// ----------------------------------------------------------
// Resultado parcial del TaxiScoreEngine
// ----------------------------------------------------------
export interface ScoreBreakdown {
  score_attendees: number;   // Factor A (0-30)
  score_timing: number;      // Factor B (0-25)
  score_friction: number;    // Factor C (0-20)
  score_weather: number;     // Factor D (0-15)
  score_traffic: number;     // Factor E (0-10)
  total_score: number;       // Suma (0-100)
  demand_level: DemandLevel;
  peak_window_start: Date;
  peak_window_end: Date;
  is_night_hours: boolean;
}

// ----------------------------------------------------------
// Filtros del UI
// ----------------------------------------------------------
export interface DemandFilters {
  max_minutes_to_end: number | null;    // "Salen en < 30 mins"
  only_raining: boolean;                // "Lluvia activa"
  min_attendees: number | null;         // "Eventos > 2,000 personas"
  demand_levels: DemandLevel[];         // ['high', 'medium', 'low']
}

// ----------------------------------------------------------
// Estado de geolocalización del taxista
// ----------------------------------------------------------
export interface DriverLocation {
  lat: number;
  lng: number;
  accuracy_m: number;
  timestamp: number;
}
