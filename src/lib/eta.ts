export const CITY_COORDINATES: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export function getCityCoords(city: string): { lat: number; lng: number } {
  const match = Object.keys(CITY_COORDINATES).find(
    (k) => k.toLowerCase() === city.trim().toLowerCase()
  );
  return match ? CITY_COORDINATES[match] : CITY_COORDINATES.Bengaluru;
}

/**
 * Deterministic Haversine distance in kilometers.
 */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Deterministic delivery ETA:
 *   travel_minutes = max(5, round(distance_km * 3))  [assumes ~20 km/h urban delivery]
 *   eta_minutes = max_prep_minutes + travel_minutes
 */
export function calculateEtaMinutes(
  restaurantLat: number,
  restaurantLng: number,
  userLat: number,
  userLng: number,
  maxPrepMinutes: number
): { eta_minutes: number; distance_km: number; travel_minutes: number; prep_minutes: number } {
  const distanceKm = Math.round(haversineKm(restaurantLat, restaurantLng, userLat, userLng) * 100) / 100;
  const travelMinutes = Math.max(5, Math.round(distanceKm * 3));
  const prepMinutes = Math.max(1, maxPrepMinutes);
  return {
    eta_minutes: prepMinutes + travelMinutes,
    distance_km: distanceKm,
    travel_minutes: travelMinutes,
    prep_minutes: prepMinutes,
  };
}
