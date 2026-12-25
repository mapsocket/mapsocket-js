/* Calls a publishable key may make, shared by the server client and the browser tracker. */
import { MapSocketError } from './errors.js';
import { formatLatLng, type HttpClient } from './http.js';
import type {
  ContextResponse,
  CreateTripInput,
  ElevationOptions,
  ElevationProfile,
  ElevationProfileInput,
  ElevationResponse,
  LatLng,
  PlaceWithDistance,
  SearchPlacesParams,
  TrackInput,
  TrackResponse,
  TripResult,
  UpdateTripInput,
} from './types.js';

export const MAX_ELEVATION_POINTS = 100;

export async function track(http: HttpClient, input: TrackInput): Promise<TrackResponse> {
  const res = await http.request<TrackResponse>('POST', '/v1/track', { body: input });
  return { ...res, events: res?.events ?? [], geofences: res?.geofences ?? [] };
}

export async function getContext(http: HttpClient, at: LatLng): Promise<ContextResponse> {
  const res = await http.request<ContextResponse>('GET', '/v1/context', { query: { coordinates: formatLatLng(at) } });
  return { ...res, geofences: res?.geofences ?? [] };
}

export async function searchPlaces(http: HttpClient, params: SearchPlacesParams): Promise<PlaceWithDistance[]> {
  const res = await http.request<{ places?: PlaceWithDistance[] }>('GET', '/v1/search/places', {
    query: {
      near: formatLatLng(params.near),
      radius: params.radius,
      chains: params.chains,
      categories: params.categories,
      limit: params.limit,
    },
  });
  return res?.places ?? [];
}

export async function getElevation(
  http: HttpClient,
  points: readonly LatLng[],
  options: ElevationOptions = {},
): Promise<ElevationResponse> {
  if (points.length === 0 || points.length > MAX_ELEVATION_POINTS) {
    throw new MapSocketError(0, 'invalid_request', `elevation takes 1–${MAX_ELEVATION_POINTS} points (got ${points.length})`);
  }
  const res = await http.request<ElevationResponse>('GET', '/v1/elevation', {
    query: { locations: points.map(formatLatLng).join('|'), units: options.units },
  });
  return { units: res?.units ?? options.units ?? 'm', elevations: res?.elevations ?? [] };
}

/** `POST /v1/elevation/profile`: read-only, so retried like a GET. */
export async function getElevationProfile(http: HttpClient, input: ElevationProfileInput): Promise<ElevationProfile> {
  const res = await http.request<ElevationProfile>('POST', '/v1/elevation/profile', { body: input });
  return { ...res, elevations: res?.elevations ?? [] };
}

export async function createTrip(http: HttpClient, input: CreateTripInput): Promise<TripResult> {
  const res = await http.request<TripResult>('POST', '/v1/trips', { body: input });
  return { trip: res.trip, events: res.events ?? [] };
}

export async function updateTrip(http: HttpClient, id: string, input: UpdateTripInput): Promise<TripResult> {
  const res = await http.request<TripResult>('PATCH', `/v1/trips/${encodeURIComponent(id)}`, { body: input });
  return { trip: res.trip, events: res.events ?? [] };
}
