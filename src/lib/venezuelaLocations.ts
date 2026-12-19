// Catálogo centralizado de ciudades económicas clave de Venezuela (con Cumaná como sede principal)
// y sus zonas/centros comerciales principales, más detección local por GPS sin APIs externas.

export interface VenezuelaCitySpec {
  name: string;
  state: string;
  latitude: number;
  longitude: number;
  zones: string[];
}

export const DEFAULT_CITY = 'Cumaná';

export const VENEZUELA_CITIES: VenezuelaCitySpec[] = [
  {
    name: 'Cumaná',
    state: 'Sucre',
    latitude: 10.4539,
    longitude: -64.1826,
    zones: [
      'Centro de Cumaná',
      'Av. Bermúdez',
      'C.C. Cumaná Plaza',
      'C.C. Marina Plaza',
      'C.C. Hiper Galerías',
      'Av. Perimetral',
      'Av. Gran Mariscal',
      'Av. Cancamure',
      'Tres Picos',
      'Los Chaimas / Cantarrana',
      'La Llanada',
      'El Salado / San Juan',
      'Zona Industrial / El Peñón',
      'Otra zona de Cumaná',
    ],
  },
  {
    name: 'Caracas',
    state: 'Distrito Capital',
    latitude: 10.4806,
    longitude: -66.9036,
    zones: [
      'Chacao',
      'Altamira',
      'Las Mercedes',
      'Sabana Grande',
      'El Rosal',
      'Chacaíto',
      'Plaza Venezuela / El Recreo',
      'C.C. Sambil Chacao',
      'Tolón Fashion Mall',
      'C.C. Líder',
      'Los Palos Grandes',
      'El Hatillo',
      'La Candelaria',
      'Bello Monte',
      'Baruta / La Trinidad',
      'Otra zona de Caracas',
    ],
  },
  {
    name: 'Valencia',
    state: 'Carabobo',
    latitude: 10.162,
    longitude: -68.0077,
    zones: [
      'Naguanagua',
      'El Viñedo',
      'Prebo',
      'San Diego',
      'C.C. Sambil Valencia',
      'C.C. Metrópolis',
      'La Trigaleña',
      'Mañongo',
      'Av. Bolívar Norte',
      'Centro de Valencia',
      'Otra zona de Valencia',
    ],
  },
  {
    name: 'Maracaibo',
    state: 'Zulia',
    latitude: 10.6545,
    longitude: -71.6406,
    zones: [
      'Bella Vista',
      'Av. 5 de Julio',
      'C.C. Sambil Maracaibo',
      'Lago Mall',
      'Delicias',
      'Tierra Negra',
      'La Lago',
      'Indio Mara',
      'Centro de Maracaibo',
      'San Francisco',
      'Otra zona de Maracaibo',
    ],
  },
  {
    name: 'Barquisimeto',
    state: 'Lara',
    latitude: 10.0678,
    longitude: -69.3474,
    zones: [
      'Este de Barquisimeto',
      'Av. Lara',
      'C.C. Sambil Barquisimeto',
      'C.C. Las Trinitarias',
      'C.C. Metrópolis Barquisimeto',
      'Nueva Segovia',
      'El Obelisco',
      'Centro de Barquisimeto',
      'Cabudare',
      'Otra zona de Barquisimeto',
    ],
  },
  {
    name: 'Maracay',
    state: 'Aragua',
    latitude: 10.2469,
    longitude: -67.5958,
    zones: [
      'Las Delicias',
      'C.C. Parque Aragua',
      'C.C. Las Américas',
      'C.C. Hyper Jumbo',
      'C.C. Los Aviadores',
      'Base Aragua',
      'La Soledad',
      'Centro de Maracay',
      'Turmero',
      'Otra zona de Maracay',
    ],
  },
  {
    name: 'Lechería',
    state: 'Anzoátegui',
    latitude: 10.1933,
    longitude: -64.6947,
    zones: [
      'Av. Principal de Lechería',
      'C.C. Plaza Mayor',
      'C.C. Caribean Mall',
      'El Morro',
      'Av. Américo Vespucio',
      'Las Garzas',
      'Otra zona de Lechería',
    ],
  },
  {
    name: 'Puerto La Cruz',
    state: 'Anzoátegui',
    latitude: 10.2156,
    longitude: -64.6328,
    zones: [
      'Paseo de la Cruz y el Mar',
      'Centro de Puerto La Cruz',
      'C.C. Regina',
      'Av. Municipal',
      'Guaraguao',
      'Pozuelos',
      'Otra zona de Puerto La Cruz',
    ],
  },
  {
    name: 'Barcelona',
    state: 'Anzoátegui',
    latitude: 10.1362,
    longitude: -64.6862,
    zones: [
      'Centro de Barcelona',
      'C.C. Puente Real',
      'Av. Fuerzas Armadas',
      'Nueva Barcelona',
      'Av. Intercomunal',
      'Otra zona de Barcelona',
    ],
  },
  {
    name: 'Puerto Ordaz',
    state: 'Bolívar',
    latitude: 8.2974,
    longitude: -62.7376,
    zones: [
      'Alta Vista',
      'C.C. Orinokia Mall',
      'Paseo Caroní',
      'Unare',
      'Centro de Puerto Ordaz',
      'Villa Asia',
      'San Félix',
      'Otra zona de Puerto Ordaz',
    ],
  },
  {
    name: 'Porlamar',
    state: 'Nueva Esparta',
    latitude: 10.9577,
    longitude: -63.8491,
    zones: [
      'Av. 4 de Mayo',
      'Av. Santiago Mariño',
      'C.C. Sambil Margarita',
      'C.C. Parque Costazul',
      'Pampatar',
      'Jorge Coll',
      'Centro de Porlamar',
      'Otra zona de Margarita',
    ],
  },
  {
    name: 'Maturín',
    state: 'Monagas',
    latitude: 9.7457,
    longitude: -63.1832,
    zones: [
      'Av. Bolívar',
      'Tipuro',
      'Juanico',
      'C.C. Monagas Plaza',
      'C.C. Petroriente',
      'Las Avenidas',
      'Centro de Maturín',
      'Otra zona de Maturín',
    ],
  },
  {
    name: 'San Cristóbal',
    state: 'Táchira',
    latitude: 7.7669,
    longitude: -72.225,
    zones: [
      'Barrio Obrero',
      'Av. 19 de Abril',
      'C.C. Sambil San Cristóbal',
      'Pueblo Nuevo',
      'Las Lomas',
      'Centro de San Cristóbal',
      'Otra zona de San Cristóbal',
    ],
  },
  {
    name: 'Mérida',
    state: 'Mérida',
    latitude: 8.5897,
    longitude: -71.1561,
    zones: [
      'Av. Las Américas',
      'C.C. Rodeo Plaza',
      'C.C. Yuan Lin',
      'La Parroquia',
      'El Campito',
      'Centro de Mérida',
      'Ejido',
      'Otra zona de Mérida',
    ],
  },
  {
    name: 'Punto Fijo',
    state: 'Falcón',
    latitude: 11.6918,
    longitude: -70.1996,
    zones: [
      'Centro de Punto Fijo',
      'C.C. Sambil Paraguaná',
      'C.C. Las Virtudes',
      'Puerta Maraven',
      'Judibana',
      'Otra zona de Punto Fijo',
    ],
  },
  {
    name: 'Carúpano',
    state: 'Sucre',
    latitude: 10.6678,
    longitude: -63.2585,
    zones: [
      'Centro de Carúpano',
      'Av. Independencia',
      'Playa Grande',
      'Macarapana',
      'Otra zona de Carúpano',
    ],
  },
];

export const VENEZUELA_CITY_NAMES: string[] = VENEZUELA_CITIES.map((c) => c.name);

export function normalizeLocationKey(value?: string | null): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function normalizeLegacyZone(zone?: string | null): string {
  const clean = String(zone || '').trim();
  if (!clean) return '';
  if (normalizeLocationKey(clean) === 'c.c. hyper galerias') {
    return 'C.C. Hiper Galerías';
  }
  return clean;
}

export function getCitySpec(cityName?: string | null): VenezuelaCitySpec {
  const target = normalizeLocationKey(cityName);
  if (!target) return VENEZUELA_CITIES[0];
  const found = VENEZUELA_CITIES.find((c) => normalizeLocationKey(c.name) === target);
  return found || VENEZUELA_CITIES[0];
}

export function getZonesForCity(cityName?: string | null): string[] {
  return getCitySpec(cityName).zones;
}

/**
 * Infiere la ciudad canónica a partir de una zona guardada previamente
 * (útil para usuarios existentes que solo tenían `profiles.zone`).
 */
export function inferCityFromZone(zone?: string | null): string {
  const normalized = normalizeLocationKey(normalizeLegacyZone(zone));
  if (!normalized) return DEFAULT_CITY;

  for (const city of VENEZUELA_CITIES) {
    if (normalized.includes(normalizeLocationKey(city.name))) {
      return city.name;
    }
    if (city.zones.some((z) => normalizeLocationKey(z) === normalized)) {
      return city.name;
    }
  }
  return DEFAULT_CITY;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Encuentra la ciudad venezolana más cercana a unas coordenadas GPS.
 * Si está a más de `maxDistanceKm` (por defecto 130 km), devuelve null.
 */
export function detectNearestVenezuelaCity(
  latitude: number,
  longitude: number,
  maxDistanceKm = 130
): { city: string; distanceKm: number } | null {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  let bestCity: VenezuelaCitySpec | null = null;
  let bestDist = Infinity;

  for (const city of VENEZUELA_CITIES) {
    const dist = haversineKm(latitude, longitude, city.latitude, city.longitude);
    if (dist < bestDist) {
      bestDist = dist;
      bestCity = city;
    }
  }

  if (!bestCity || bestDist > maxDistanceKm) return null;
  return { city: bestCity.name, distanceKm: Number(bestDist.toFixed(1)) };
}

export const SELECTED_CITY_STORAGE_KEY = 'aura_selected_city';

/**
 * Detecta la ciudad más cercana del usuario usando la geolocalización del navegador.
 * Nunca lanza excepciones; devuelve null si el usuario niega permiso o no está cerca.
 */
export function detectUserCityFromBrowser(): Promise<{
  city: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
} | null> {
  if (typeof window === 'undefined' || !('geolocation' in navigator)) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          const match = detectNearestVenezuelaCity(lat, lng);
          if (!match) {
            resolve(null);
            return;
          }
          resolve({
            city: match.city,
            latitude: lat,
            longitude: lng,
            distanceKm: match.distanceKm,
          });
        },
        () => resolve(null),
        {
          enableHighAccuracy: false,
          timeout: 6000,
          maximumAge: 10 * 60 * 1000,
        }
      );
    } catch {
      resolve(null);
    }
  });
}
