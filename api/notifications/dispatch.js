import crypto from 'node:crypto';
import { initAdmin, admin } from '../../src/server/firebaseAdmin.js';
import { dueReminders } from '../../src/notifications/reminders.js';
export const config = { maxDuration: 300 };

// Tokens FCM reports as permanently dead; anything else is retried next run.
const DEAD_TOKEN_CODES = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument']);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const expected = process.env.CRON_SECRET;
  const supplied = req.headers.authorization || '';
  const wanted = `Bearer ${expected}`;
  const suppliedBytes = Buffer.from(supplied); const wantedBytes = Buffer.from(wanted);
  if (!expected || suppliedBytes.length !== wantedBytes.length || !crypto.timingSafeEqual(suppliedBytes, wantedBytes)) return res.status(401).json({ error: 'Unauthorized' });
  if (req.method !== 'GET') return res.status(405).end();
  try {
    const db = initAdmin(); const messaging = admin.messaging();
    const devices = await db.collectionGroup('pushDevices').get();
    const byUser = new Map();
    for (const device of devices.docs) {
      const uid = device.ref.parent.parent.id;
      if (!byUser.has(uid)) byUser.set(uid, []);
      byUser.get(uid).push(device);
    }
    const deadline = Date.now() + 240000; let sent = 0;
    for (const [uid, userDevices] of byUser) {
      if (Date.now() >= deadline) break;
      try {
        const [userSnap, stateSnap] = await Promise.all([db.doc(`users/${uid}`).get(), db.doc(`pushState/${uid}`).get()]);
        if (!userSnap.exists) continue;
        const { messages, nextState } = dueReminders(userSnap.data(), stateSnap.data() || {});
        if (!messages.length) continue;
        const tokens = userDevices.map(device => device.get('token'));
        for (const message of messages) {
          const result = await messaging.sendEachForMulticast({
            tokens,
            data: { url: '/?source=push' },
            webpush: {
              headers: { Urgency: 'high', TTL: '1800' },
              notification: { title: message.title, body: message.body, tag: message.tag, icon: '/pwa-192x192.png', badge: '/pwa-192x192.png' },
              fcmOptions: { link: '/?source=push' },
            },
          });
          sent += result.successCount;
          await Promise.all(result.responses.map((response, i) => !response.success && DEAD_TOKEN_CODES.has(response.error?.code)
            ? userDevices[i].ref.delete() : null));
        }
        // Record after sending: a crash mid-send repeats a reminder rather than dropping it.
        await db.doc(`pushState/${uid}`).set(nextState);
      } catch (e) { console.error('Push reminder failed for a user:', e.code || e.message); }
    }
    return res.json({ users: byUser.size, sent });
  } catch (e) { console.error('Push dispatch:', e.code || e.message); return res.status(503).json({ error: 'Dispatch failed; the next run will retry.' }); }
}
