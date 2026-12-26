/**
 * Optional Web Push notifications for wicket alerts (Bonus feature).
 * Activated when VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY env vars are set.
 */

const webpush = require('web-push');

let configured = false;

function initPush() {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:admin@krikbuzz.demo';
  if (pub && priv) {
    try {
      webpush.setVapidDetails(subject, pub, priv);
      configured = true;
      console.log('[push] Web Push VAPID configured');
    } catch (err) {
      console.warn('[push] Invalid VAPID keys:', err.message);
      configured = false;
    }
  }
}

function getPublicVapidKey() {
  return configured ? process.env.VAPID_PUBLIC_KEY : null;
}

async function sendWicketPush(store, matchId, payload) {
  if (!configured) return;
  const subs = await store.getPushSubscriptions(matchId);
  if (!subs || subs.length === 0) return;

  const body = JSON.stringify(payload);
  await Promise.allSettled(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(s.subscription, body);
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) {
          await store.removePushSubscription(s.endpoint);
        }
      }
    })
  );
}

module.exports = { initPush, getPublicVapidKey, sendWicketPush };
