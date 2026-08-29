import { useEffect, useCallback } from 'react';
import { useAppStore } from './store';
import { getActiveEventScores, getLatestWeather, haversineKm } from './supabase';

const CITY = process.env.NEXT_PUBLIC_DEFAULT_CITY ?? 'Madrid';
const POLL_INTERVAL_MS = 2 * 60_000; // refresca cada 2 minutos en el cliente
const ALERT_THRESHOLD_MINS = 20;     // alerta si el evento acaba en < 20 min
const ALERT_RADIUS_KM = 5;           // alerta solo si está < 5 km del taxista

export function useDataFetcher() {
  const { setEvents, setWeather, setAlertEvent, driverLocation } = useAppStore();

  const fetchAll = useCallback(async () => {
    try {
      const [events, weather] = await Promise.all([
        getActiveEventScores(),
        getLatestWeather(CITY),
      ]);

      // Enriquecer eventos con distancia al taxista
      const enriched = events.map((e) => ({
        ...e,
        distance_km: driverLocation
          ? haversineKm(driverLocation.lat, driverLocation.lng, e.lat, e.lng)
          : undefined,
      }));

      setEvents(enriched);
      if (weather) setWeather(weather);

      // Detectar evento masivo a punto de terminar cerca del taxista
      const now = Date.now();
      const alert = enriched.find((e) => {
        if (!e.peak_window_start) return false;
        const minsToWindow =
          (new Date(e.peak_window_start).getTime() - now) / 60_000;
        const isNear = !e.distance_km || e.distance_km <= ALERT_RADIUS_KM;
        return minsToWindow <= ALERT_THRESHOLD_MINS && minsToWindow > -45 && isNear;
      });
      setAlertEvent(alert ?? null);

    } catch (err) {
      console.error('[useDataFetcher]', err);
    }
  }, [driverLocation, setEvents, setWeather, setAlertEvent]);

  useEffect(() => {
    fetchAll();
    const id = setInterval(fetchAll, POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [fetchAll]);
}
