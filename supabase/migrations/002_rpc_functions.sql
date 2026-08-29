-- ============================================================
-- TaxiDemand AI — Migración 002
-- Funciones RPC auxiliares para Edge Functions y frontend
-- ============================================================

-- ────────────────────────────────────────────────────────────
-- RPC: get_nearby_transport
-- Devuelve nodos de transporte dentro de un radio dado.
-- Llamada desde: lib/supabase.ts (cliente Next.js)
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION get_nearby_transport(
    p_lat      DOUBLE PRECISION,
    p_lng      DOUBLE PRECISION,
    p_radius_m INTEGER DEFAULT 2000
)
RETURNS TABLE (
    id         UUID,
    node_type  TEXT,
    name       TEXT,
    lat        DOUBLE PRECISION,
    lng        DOUBLE PRECISION,
    lines      TEXT[],
    city       TEXT,
    last_service_weekday TIME,
    last_service_weekend TIME,
    distance_m DOUBLE PRECISION
)
LANGUAGE sql
STABLE
AS $$
    SELECT
        t.id,
        t.node_type,
        t.name,
        ST_Y(t.location::GEOMETRY)  AS lat,
        ST_X(t.location::GEOMETRY)  AS lng,
        t.lines,
        t.city,
        t.last_service_weekday,
        t.last_service_weekend,
        ST_Distance(
            t.location,
            ST_MakePoint(p_lng, p_lat)::GEOGRAPHY
        ) AS distance_m
    FROM transport_nodes t
    WHERE ST_DWithin(
        t.location,
        ST_MakePoint(p_lng, p_lat)::GEOGRAPHY,
        p_radius_m
    )
    ORDER BY distance_m ASC;
$$;

-- ────────────────────────────────────────────────────────────
-- RPC: get_nearest_metro_distance
-- Devuelve la distancia en metros al nodo metro/cercanías
-- más cercano a un evento dado.
-- Llamada desde: Edge Function update-scores
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION get_nearest_metro_distance(p_event_id UUID)
RETURNS DOUBLE PRECISION
LANGUAGE sql
STABLE
AS $$
    SELECT MIN(
        ST_Distance(e.location, t.location)
    )
    FROM events e
    CROSS JOIN transport_nodes t
    WHERE e.id = p_event_id
      AND t.node_type IN ('metro', 'cercanias');
$$;

-- ────────────────────────────────────────────────────────────
-- RPC: get_heatmap_points
-- Devuelve puntos para el heatmap de Leaflet:
-- [lat, lng, intensity (0-1)]
-- Llamada desde: componente DemandMap.tsx
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION get_heatmap_points(
    p_city TEXT DEFAULT 'Madrid'
)
RETURNS TABLE (
    lat       DOUBLE PRECISION,
    lng       DOUBLE PRECISION,
    intensity DOUBLE PRECISION,
    event_id  UUID,
    name      TEXT,
    demand_level TEXT
)
LANGUAGE sql
STABLE
AS $$
    SELECT
        ST_Y(e.location::GEOMETRY)        AS lat,
        ST_X(e.location::GEOMETRY)        AS lng,
        LEAST(ds.total_score::DOUBLE PRECISION / 100.0, 1.0) AS intensity,
        e.id                              AS event_id,
        e.name,
        ds.demand_level
    FROM events e
    JOIN LATERAL (
        SELECT total_score, demand_level
        FROM demand_scores
        WHERE event_id = e.id
        ORDER BY calculated_at DESC
        LIMIT 1
    ) ds ON TRUE
    WHERE
        e.status IN ('upcoming', 'ongoing')
        AND e.estimated_ends_at > NOW()
        AND e.starts_at < NOW() + INTERVAL '6 hours';
$$;

-- ────────────────────────────────────────────────────────────
-- RPC: mark_finished_events
-- Marca como 'finished' los eventos cuya estimated_ends_at
-- ya pasó. Llamada por pg_cron cada hora.
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION mark_finished_events()
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    updated_count INTEGER;
BEGIN
    UPDATE events
    SET status = 'finished'
    WHERE status IN ('upcoming', 'ongoing')
      AND estimated_ends_at < NOW() - INTERVAL '30 minutes';

    GET DIAGNOSTICS updated_count = ROW_COUNT;
    RETURN updated_count;
END;
$$;

-- ────────────────────────────────────────────────────────────
-- RPC: get_events_near_driver
-- Eventos próximos ordenados por distancia al taxista.
-- Llamada desde: componente OpportunityRadar.tsx
-- ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION get_events_near_driver(
    p_driver_lat  DOUBLE PRECISION,
    p_driver_lng  DOUBLE PRECISION,
    p_radius_km   DOUBLE PRECISION DEFAULT 15.0
)
RETURNS TABLE (
    id                   UUID,
    name                 TEXT,
    category             TEXT,
    venue_name           TEXT,
    lat                  DOUBLE PRECISION,
    lng                  DOUBLE PRECISION,
    starts_at            TIMESTAMPTZ,
    estimated_ends_at    TIMESTAMPTZ,
    attendees_est        INTEGER,
    total_score          INTEGER,
    demand_level         TEXT,
    peak_window_start    TIMESTAMPTZ,
    peak_window_end      TIMESTAMPTZ,
    is_night_hours       BOOLEAN,
    distance_km          DOUBLE PRECISION
)
LANGUAGE sql
STABLE
AS $$
    SELECT
        e.id,
        e.name,
        e.category,
        e.venue_name,
        ST_Y(e.location::GEOMETRY)  AS lat,
        ST_X(e.location::GEOMETRY)  AS lng,
        e.starts_at,
        e.estimated_ends_at,
        e.attendees_est,
        ds.total_score,
        ds.demand_level,
        ds.peak_window_start,
        ds.peak_window_end,
        ds.is_night_hours,
        ST_Distance(
            e.location,
            ST_MakePoint(p_driver_lng, p_driver_lat)::GEOGRAPHY
        ) / 1000.0 AS distance_km
    FROM events e
    JOIN LATERAL (
        SELECT total_score, demand_level, peak_window_start, peak_window_end, is_night_hours
        FROM demand_scores
        WHERE event_id = e.id
        ORDER BY calculated_at DESC
        LIMIT 1
    ) ds ON TRUE
    WHERE
        e.status IN ('upcoming', 'ongoing')
        AND e.estimated_ends_at > NOW()
        AND e.starts_at < NOW() + INTERVAL '6 hours'
        AND ST_DWithin(
            e.location,
            ST_MakePoint(p_driver_lng, p_driver_lat)::GEOGRAPHY,
            p_radius_km * 1000
        )
    ORDER BY ds.total_score DESC, distance_km ASC;
$$;

-- ────────────────────────────────────────────────────────────
-- Actualizar pg_cron con las nuevas tareas
-- (descomentar tras ejecutar la migración en Supabase)
-- ────────────────────────────────────────────────────────────
-- SELECT cron.schedule('mark-finished', '0 * * * *',
--   $$SELECT mark_finished_events()$$
-- );
