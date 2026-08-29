-- ============================================================
-- TaxiDemand AI — Esquema inicial PostgreSQL + PostGIS
-- Migración 001 — Estructura base
-- ============================================================

-- Activar extensiones necesarias
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- TABLA: events
-- Almacena eventos culturales, deportivos y de ocio de la ciudad.
-- La columna `location` es de tipo GEOGRAPHY para cálculos
-- de distancia precisos en metros sin proyección manual.
-- ============================================================
CREATE TABLE IF NOT EXISTS events (
    id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    external_id      TEXT,                          -- ID en la fuente original (Ticketmaster, etc.)
    source           TEXT NOT NULL,                 -- 'ticketmaster' | 'eventbrite' | 'api_football' | 'manual'
    name             TEXT NOT NULL,
    category         TEXT NOT NULL,                 -- 'concert' | 'sport' | 'theater' | 'congress' | 'festival' | 'other'
    venue_name       TEXT,
    address          TEXT,
    location         GEOGRAPHY(POINT, 4326) NOT NULL,
    starts_at        TIMESTAMPTZ NOT NULL,
    ends_at          TIMESTAMPTZ,                   -- puede ser NULL si no se conoce
    estimated_ends_at TIMESTAMPTZ,                  -- calculado: starts_at + duración típica por categoría
    attendees_min    INTEGER DEFAULT 0,
    attendees_max    INTEGER DEFAULT 0,
    attendees_est    INTEGER GENERATED ALWAYS AS   -- estimación central
                       ((attendees_min + attendees_max) / 2) STORED,
    status           TEXT DEFAULT 'upcoming',       -- 'upcoming' | 'ongoing' | 'finished' | 'cancelled'
    raw_data         JSONB,                         -- payload original de la API
    created_at       TIMESTAMPTZ DEFAULT NOW(),
    updated_at       TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (source, external_id)
);

-- Índice espacial sobre events.location
CREATE INDEX IF NOT EXISTS idx_events_location
    ON events USING GIST (location);

-- Índice temporal para consultas por ventana de tiempo
CREATE INDEX IF NOT EXISTS idx_events_time
    ON events (starts_at, estimated_ends_at);

CREATE INDEX IF NOT EXISTS idx_events_status
    ON events (status);

-- ============================================================
-- TABLA: transport_nodes
-- Nodos de transporte público: metro, cercanías, intercambiadores.
-- Pre-cargados desde OpenStreetMap / Overpass API.
-- ============================================================
CREATE TABLE IF NOT EXISTS transport_nodes (
    id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    osm_id      BIGINT UNIQUE,
    node_type   TEXT NOT NULL,     -- 'metro' | 'cercanias' | 'bus_interchange' | 'hospital' | 'airport'
    name        TEXT NOT NULL,
    location    GEOGRAPHY(POINT, 4326) NOT NULL,
    lines       TEXT[],            -- ['L1', 'L3'] para metro, ['C1', 'C2'] para cercanías
    city        TEXT NOT NULL DEFAULT 'Madrid',
    -- Horarios de última salida nocturna (para Factor C)
    last_service_weekday  TIME,    -- ej. '23:58:00'
    last_service_weekend  TIME,    -- ej. '01:30:00' (viernes/sábado)
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_transport_location
    ON transport_nodes USING GIST (location);

CREATE INDEX IF NOT EXISTS idx_transport_type
    ON transport_nodes (node_type, city);

-- ============================================================
-- TABLA: weather_cache
-- Caché de la API Open-Meteo para no exceder rate limits.
-- Se actualiza cada 30 min vía Cron.
-- ============================================================
CREATE TABLE IF NOT EXISTS weather_cache (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    location      GEOGRAPHY(POINT, 4326) NOT NULL,
    city          TEXT NOT NULL,
    fetched_at    TIMESTAMPTZ DEFAULT NOW(),
    valid_until   TIMESTAMPTZ,
    temperature_c NUMERIC(5, 2),
    precipitation_mm_h NUMERIC(5, 2),   -- mm/hora actuales
    wind_kmh      NUMERIC(5, 2),
    weather_code  INTEGER,              -- código WMO (https://open-meteo.com/docs)
    is_raining    BOOLEAN GENERATED ALWAYS AS (precipitation_mm_h > 2.0) STORED,
    is_extreme_cold BOOLEAN GENERATED ALWAYS AS (temperature_c < 3.0) STORED,
    is_extreme_heat BOOLEAN GENERATED ALWAYS AS (temperature_c > 38.0) STORED,
    raw_response  JSONB
);

CREATE INDEX IF NOT EXISTS idx_weather_city_time
    ON weather_cache (city, fetched_at DESC);

-- Solo mantener las últimas 48 entradas por ciudad
CREATE INDEX IF NOT EXISTS idx_weather_valid
    ON weather_cache (valid_until);

-- ============================================================
-- TABLA: traffic_restrictions
-- Cortes de calle y restricciones de tráfico programadas.
-- Fuente: API de ayuntamientos o inserción manual.
-- ============================================================
CREATE TABLE IF NOT EXISTS traffic_restrictions (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_id      UUID REFERENCES events(id) ON DELETE SET NULL,
    description   TEXT NOT NULL,
    area          GEOGRAPHY(POLYGON, 4326),         -- zona afectada como polígono
    affected_roads TEXT[],                          -- calles por nombre si no hay polígono
    starts_at     TIMESTAMPTZ NOT NULL,
    ends_at       TIMESTAMPTZ NOT NULL,
    severity      TEXT DEFAULT 'medium',            -- 'low' | 'medium' | 'high'
    source        TEXT DEFAULT 'manual',
    created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_restrictions_time
    ON traffic_restrictions (starts_at, ends_at);

CREATE INDEX IF NOT EXISTS idx_restrictions_area
    ON traffic_restrictions USING GIST (area);

-- ============================================================
-- TABLA: demand_scores
-- Resultado del TaxiScoreEngine por evento en un instante dado.
-- Se actualiza cada vez que corre el Cron de cálculo.
-- ============================================================
CREATE TABLE IF NOT EXISTS demand_scores (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_id        UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    calculated_at   TIMESTAMPTZ DEFAULT NOW(),

    -- Puntuaciones parciales (Factor A..E)
    score_attendees INTEGER DEFAULT 0   CHECK (score_attendees BETWEEN 0 AND 30),   -- Factor A
    score_timing    INTEGER DEFAULT 0   CHECK (score_timing    BETWEEN 0 AND 25),   -- Factor B
    score_friction  INTEGER DEFAULT 0   CHECK (score_friction  BETWEEN 0 AND 20),   -- Factor C
    score_weather   INTEGER DEFAULT 0   CHECK (score_weather   BETWEEN 0 AND 15),   -- Factor D
    score_traffic   INTEGER DEFAULT 0   CHECK (score_traffic   BETWEEN 0 AND 10),   -- Factor E

    -- Puntuación total y nivel
    total_score     INTEGER GENERATED ALWAYS AS (
                        score_attendees + score_timing + score_friction +
                        score_weather + score_traffic
                    ) STORED,
    demand_level    TEXT GENERATED ALWAYS AS (
                        CASE
                            WHEN (score_attendees + score_timing + score_friction +
                                  score_weather + score_traffic) >= 70 THEN 'high'
                            WHEN (score_attendees + score_timing + score_friction +
                                  score_weather + score_traffic) >= 40 THEN 'medium'
                            ELSE 'low'
                        END
                    ) STORED,

    -- Contexto snapshot (para auditoría sin joins)
    nearest_metro_distance_m    INTEGER,
    is_night_hours              BOOLEAN,
    weather_snapshot            JSONB,
    peak_window_start           TIMESTAMPTZ,
    peak_window_end             TIMESTAMPTZ,

    UNIQUE (event_id, calculated_at)
);

CREATE INDEX IF NOT EXISTS idx_scores_event
    ON demand_scores (event_id, calculated_at DESC);

CREATE INDEX IF NOT EXISTS idx_scores_level
    ON demand_scores (demand_level, calculated_at DESC);

-- ============================================================
-- VISTA: active_event_scores
-- Vista materializable para el frontend: eventos activos o
-- próximos (<6h) con su puntuación más reciente.
-- ============================================================
CREATE OR REPLACE VIEW active_event_scores AS
SELECT
    e.id,
    e.name,
    e.category,
    e.venue_name,
    e.address,
    ST_AsGeoJSON(e.location)::JSONB AS geojson,
    ST_Y(e.location::GEOMETRY)      AS lat,
    ST_X(e.location::GEOMETRY)      AS lng,
    e.starts_at,
    e.estimated_ends_at,
    e.attendees_est,
    e.status,
    ds.total_score,
    ds.demand_level,
    ds.score_attendees,
    ds.score_timing,
    ds.score_friction,
    ds.score_weather,
    ds.score_traffic,
    ds.peak_window_start,
    ds.peak_window_end,
    ds.nearest_metro_distance_m,
    ds.is_night_hours,
    ds.calculated_at   AS score_updated_at
FROM events e
LEFT JOIN LATERAL (
    SELECT *
    FROM demand_scores
    WHERE event_id = e.id
    ORDER BY calculated_at DESC
    LIMIT 1
) ds ON TRUE
WHERE
    e.status IN ('upcoming', 'ongoing')
    AND e.estimated_ends_at > NOW()
    AND e.starts_at < NOW() + INTERVAL '6 hours';

-- ============================================================
-- FUNCIÓN: update_updated_at()
-- Trigger genérico para mantener updated_at actualizado.
-- ============================================================
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_events_updated_at
    BEFORE UPDATE ON events
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================================
-- FUNCIÓN: estimate_event_end()
-- Calcula estimated_ends_at si ends_at es NULL,
-- basándose en la categoría del evento.
-- ============================================================
CREATE OR REPLACE FUNCTION estimate_event_end()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.ends_at IS NULL AND NEW.estimated_ends_at IS NULL THEN
        NEW.estimated_ends_at := NEW.starts_at + CASE NEW.category
            WHEN 'concert'   THEN INTERVAL '3 hours'
            WHEN 'sport'     THEN INTERVAL '2.5 hours'
            WHEN 'theater'   THEN INTERVAL '2 hours'
            WHEN 'congress'  THEN INTERVAL '8 hours'
            WHEN 'festival'  THEN INTERVAL '6 hours'
            ELSE                  INTERVAL '2 hours'
        END;
    ELSIF NEW.ends_at IS NOT NULL THEN
        NEW.estimated_ends_at := NEW.ends_at;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_estimate_end
    BEFORE INSERT OR UPDATE ON events
    FOR EACH ROW EXECUTE FUNCTION estimate_event_end();

-- ============================================================
-- FUNCIÓN: cleanup_old_weather()
-- Elimina registros de clima expirados (llamada por Cron).
-- ============================================================
CREATE OR REPLACE FUNCTION cleanup_old_weather()
RETURNS void AS $$
BEGIN
    DELETE FROM weather_cache WHERE valid_until < NOW() - INTERVAL '2 hours';
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- CRON JOBS (pg_cron — se configuran desde Supabase Dashboard
-- o mediante SQL si pg_cron está habilitado en el plan)
-- ============================================================
-- Actualizar scores cada 30 minutos
-- SELECT cron.schedule('update-scores', '*/30 * * * *',
--   $$SELECT net.http_post(
--       url := 'https://<PROJECT_REF>.supabase.co/functions/v1/update-scores',
--       headers := '{"Authorization": "Bearer <ANON_KEY>"}'::jsonb
--   )$$
-- );

-- Fetch de eventos cada 3 horas
-- SELECT cron.schedule('fetch-events', '0 */3 * * *',
--   $$SELECT net.http_post(
--       url := 'https://<PROJECT_REF>.supabase.co/functions/v1/fetch-events',
--       headers := '{"Authorization": "Bearer <ANON_KEY>"}'::jsonb
--   )$$
-- );

-- Limpieza de clima expirado cada hora
-- SELECT cron.schedule('cleanup-weather', '0 * * * *',
--   $$SELECT cleanup_old_weather()$$
-- );

-- ============================================================
-- POLÍTICAS RLS (Row Level Security)
-- El frontend usa la clave anon — solo lectura pública.
-- Las Edge Functions usan service_role — escritura total.
-- ============================================================
ALTER TABLE events              ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_nodes     ENABLE ROW LEVEL SECURITY;
ALTER TABLE weather_cache       ENABLE ROW LEVEL SECURITY;
ALTER TABLE traffic_restrictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE demand_scores       ENABLE ROW LEVEL SECURITY;

-- Lectura pública para el frontend (clave anon)
CREATE POLICY "public_read_events"
    ON events FOR SELECT USING (true);

CREATE POLICY "public_read_transport"
    ON transport_nodes FOR SELECT USING (true);

CREATE POLICY "public_read_weather"
    ON weather_cache FOR SELECT USING (true);

CREATE POLICY "public_read_restrictions"
    ON traffic_restrictions FOR SELECT USING (true);

CREATE POLICY "public_read_scores"
    ON demand_scores FOR SELECT USING (true);

-- ============================================================
-- DATOS DE EJEMPLO — Nodos de transporte Madrid
-- (muestra reducida, la carga completa se hace vía script)
-- ============================================================
INSERT INTO transport_nodes (osm_id, node_type, name, location, lines, city, last_service_weekday, last_service_weekend)
VALUES
    (1001, 'metro',     'Sol',               ST_GeographyFromText('POINT(-3.7035 40.4168)'),  ARRAY['L1','L2','L3'],   'Madrid', '23:30', '01:30'),
    (1002, 'metro',     'Gran Vía',          ST_GeographyFromText('POINT(-3.7025 40.4203)'),  ARRAY['L1','L5'],        'Madrid', '23:30', '01:30'),
    (1003, 'metro',     'Retiro',            ST_GeographyFromText('POINT(-3.6839 40.4147)'),  ARRAY['L9'],             'Madrid', '23:30', '01:30'),
    (1004, 'cercanias', 'Atocha Renfe',      ST_GeographyFromText('POINT(-3.6896 40.4067)'),  ARRAY['C1','C2','C3','C4','C7','C10'], 'Madrid', '23:00', '23:00'),
    (1005, 'cercanias', 'Príncipe Pío',      ST_GeographyFromText('POINT(-3.7195 40.4148)'),  ARRAY['C3','C4','C5','C6','C10'],      'Madrid', '23:00', '23:00'),
    (1006, 'metro',     'Estadio Bernabéu',  ST_GeographyFromText('POINT(-3.6885 40.4530)'),  ARRAY['L10'],            'Madrid', '23:30', '01:30'),
    (1007, 'metro',     'Caja Mágica',       ST_GeographyFromText('POINT(-3.6762 40.3695)'),  ARRAY['L3'],             'Madrid', '23:30', '01:30'),
    (1008, 'metro',     'Palacio de Deportes', ST_GeographyFromText('POINT(-3.6620 40.4360)'), ARRAY['L9'],            'Madrid', '23:30', '01:30')
ON CONFLICT (osm_id) DO NOTHING;
