/**
 * Receive MapSocket webhooks with Express. The body must stay raw: the signature covers the exact bytes.
 *
 *   npm install express
 *   MAPSOCKET_WEBHOOK_SECRET=whsec_example npx tsx examples/webhook-express.ts
 */
import express from 'express';
import { verifyWebhook, type WebhookEvent } from '@mapsocket/sdk/webhooks';

const app = express();
const secret = process.env.MAPSOCKET_WEBHOOK_SECRET ?? 'whsec_example';

app.post('/webhooks/mapsocket', express.raw({ type: 'application/json' }), async (req, res) => {
  let delivery: WebhookEvent;
  try {
    delivery = await verifyWebhook<WebhookEvent>(req.body, req.header('mapsocket-signature'), secret);
  } catch (err) {
    console.warn('Rejected webhook:', (err as Error).message);
    return res.status(400).send('Invalid signature');
  }

  switch (delivery.type) {
    case 'user.entered_geofence':
      console.log(`${delivery.event.userId} entered ${delivery.event.geofence?.externalId}`);
      break;
    case 'user.arrived_at_trip_destination':
      console.log(`${delivery.event.userId} arrived`);
      break;
    default:
      console.log('event', delivery.type);
  }
  // Answer quickly with a 2xx; do slow work after responding. Deliveries can repeat: dedupe on delivery.id.
  res.sendStatus(204);
});

app.listen(3000, () => console.log('Listening on http://localhost:3000/webhooks/mapsocket'));
