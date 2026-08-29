import { useEffect, useRef } from 'react';
import { useAppStore } from './store';

const DEFAULT_LAT = parseFloat(process.env.NEXT_PUBLIC_DEFAULT_LAT ?? '40.4168');
const DEFAULT_LNG = parseFloat(process.env.NEXT_PUBLIC_DEFAULT_LNG ?? '-3.7038');

export function useGeolocation() {
  const setDriverLocation = useAppStore((s) => s.setDriverLocation);
  const watchIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!navigator.geolocation) {
      // Fallback al centro de Madrid si no hay API de geolocalización
      setDriverLocation({ lat: DEFAULT_LAT, lng: DEFAULT_LNG, accuracy_m: 9999, timestamp: Date.now() });
      return;
    }

    // Intento inicial rápido
    navigator.geolocation.getCurrentPosition(
      (pos) => setDriverLocation({
        lat:        pos.coords.latitude,
        lng:        pos.coords.longitude,
        accuracy_m: pos.coords.accuracy,
        timestamp:  pos.timestamp,
      }),
      () => setDriverLocation({ lat: DEFAULT_LAT, lng: DEFAULT_LNG, accuracy_m: 9999, timestamp: Date.now() }),
      { enableHighAccuracy: true, timeout: 5000 }
    );

    // Seguimiento continuo
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => setDriverLocation({
        lat:        pos.coords.latitude,
        lng:        pos.coords.longitude,
        accuracy_m: pos.coords.accuracy,
        timestamp:  pos.timestamp,
      }),
      (err) => console.warn('[Geolocation]', err.message),
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 10_000 }
    );

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, [setDriverLocation]);
}
