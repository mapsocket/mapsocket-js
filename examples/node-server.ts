/**
 * Server quick start: geofences, tracking and events with a secret key.
 *
 *   MAPSOCKET_SECRET_KEY=sk_live_example npx tsx examples/node-server.ts
 */
import { MapSocket, MapSocketError } from '@mapsocket/sdk';

const mapsocket = new MapSocket({ secretKey: process.env.MAPSOCKET_SECRET_KEY ?? 'sk_live_example' });

async function main() {
  // A 150 m circle around a store. PUT is an upsert, so this is safe to run again.
  const store = await mapsocket.geofences.upsert('stores', 'lisbon-chiado', {
    type: 'circle',
    center: { type: 'Point', coordinates: [-9.1427, 38.7104] }, // [longitude, latitude]
    radius: 150,
    description: 'Chiado store',
  });
  console.log('geofence', store.id);

  // Report a location for a user; the response lists the events it fired.
  const result = await mapsocket.track({
    userId: 'courier-7',
    latitude: 38.7105,
    longitude: -9.1425,
    accuracy: 12,
    stopped: true,
  });
  for (const event of result.events) {
    console.log(event.type, event.geofence?.externalId);
  }

  // Context, place search and elevation.
  const context = await mapsocket.context({ latitude: 38.7105, longitude: -9.1425 });
  console.log('country', context.country?.code, 'geofences', context.geofences.length);
  const cafes = await mapsocket.searchPlaces({ near: { latitude: 38.7105, longitude: -9.1425 }, categories: ['cafe'], limit: 5 });
  console.log('cafes', cafes.map((p) => p.name));
  const { elevations } = await mapsocket.elevation([{ latitude: 38.7105, longitude: -9.1425 }]);
  console.log('elevation (m)', elevations[0]?.elevation);

  // A delivery trip to the store.
  const { trip } = await mapsocket.trips.create({
    externalId: 'order-1001',
    userId: 'courier-7',
    destinationGeofenceTag: 'stores',
    destinationGeofenceExternalId: 'lisbon-chiado',
  });
  console.log('trip', trip.id, trip.status, trip.eta);

  // Recent entries.
  const recent = await mapsocket.events.list({ types: ['user.entered_geofence'], limit: 10 });
  console.log('recent entries', recent.length);
}

main().catch((e) => {
  if (e instanceof MapSocketError) console.error(`MapSocket ${e.status} ${e.code}: ${e.message}`);
  else console.error(e);
  process.exit(1);
});
