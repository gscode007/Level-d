import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import { app, db } from '../firebase.js';

const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY;
const deviceKey = uid => `leveld-push-device:${uid}`;

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
}

function platform() {
  if (isIOS()) return 'ios';
  return /Android/i.test(navigator.userAgent) ? 'android' : 'other';
}

// 'install' = iOS Safari tab: web push only exists once added to the Home Screen.
export function pushSupport() {
  const ios = isIOS();
  if (ios && !isStandalone()) return { state: 'install', ios };
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return { state: 'unsupported', ios };
  if (!VAPID_KEY) return { state: 'unconfigured', ios };
  return { state: Notification.permission, ios };
}

export function pushEnabledHere(uid) {
  try { return !!localStorage.getItem(deviceKey(uid)) && Notification.permission === 'granted'; } catch { return false; }
}

async function sha256(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function serviceWorker() {
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('The app’s offline worker is not ready. Reload and try again.')), 10_000));
  return Promise.race([navigator.serviceWorker.ready, timeout]);
}

async function registerToken(uid) {
  const { getMessaging, getToken, isSupported } = await import('firebase/messaging');
  if (!(await isSupported())) throw new Error('This browser does not support push notifications.');
  const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: await serviceWorker() });
  if (!token) throw new Error('Could not register this device for notifications.');
  const id = await sha256(token);
  const previous = localStorage.getItem(deviceKey(uid));
  await setDoc(doc(db, 'users', uid, 'pushDevices', id), { token, platform: platform(), updatedAt: Date.now() });
  if (previous && previous !== id) await deleteDoc(doc(db, 'users', uid, 'pushDevices', previous)).catch(() => {});
  localStorage.setItem(deviceKey(uid), id);
}

// Must run directly from a tap: iOS rejects permission prompts outside a user gesture.
export async function enablePush(uid) {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error(permission === 'denied'
    ? 'Notifications are blocked. Allow them for Leveld in your device settings.'
    : 'Notification permission was not granted.');
  await registerToken(uid);
}

export async function disablePush(uid) {
  const id = localStorage.getItem(deviceKey(uid));
  try {
    const { getMessaging, deleteToken } = await import('firebase/messaging');
    await deleteToken(getMessaging(app));
  } catch { /* the server also prunes tokens FCM reports as dead */ }
  if (id) await deleteDoc(doc(db, 'users', uid, 'pushDevices', id));
  localStorage.removeItem(deviceKey(uid));
}

// FCM tokens rotate; re-register quietly on launch for devices that opted in.
export async function refreshPush(uid) {
  if (pushSupport().state !== 'granted' || !pushEnabledHere(uid)) return;
  await registerToken(uid);
}
