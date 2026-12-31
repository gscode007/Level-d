import { useState } from 'react';
import { disablePush, enablePush, pushEnabledHere, pushSupport } from '../notifications/push.js';
import styles from '../styles.module.css';

const MESSAGES = {
  install: 'On iPhone and iPad, notifications only work from the installed app. In Safari, tap Share → Add to Home Screen, then open Leveld from your Home Screen and come back here.',
  unsupported: 'This browser can’t receive push notifications. Use Chrome on Android, or install Leveld to the Home Screen on iOS 16.4 or later.',
  unconfigured: 'Push notifications aren’t configured on this server yet.',
  denied: 'Notifications are blocked for Leveld. Allow them in your device or browser settings, then reload.',
};

export default function NotificationSettings({ uid }) {
  const [support, setSupport] = useState(pushSupport);
  const [enabled, setEnabled] = useState(() => pushEnabledHere(uid));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function toggle() {
    setBusy(true); setError('');
    try {
      if (enabled) { await disablePush(uid); setEnabled(false); }
      else { await enablePush(uid); setEnabled(true); }
    } catch (err) { setError(err.message || 'Could not update notifications. Please try again.'); }
    finally { setBusy(false); setSupport(pushSupport()); }
  }

  const blocked = MESSAGES[support.state];
  return <div style={{ padding: 16, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface)', fontSize: 13 }}>
    <p style={{ color: 'var(--text-secondary)', lineHeight: 1.6, marginTop: 0 }}>
      Quests with a reminder time notify you at that time and still count all day. Other quests share periodic reminders that follow your check-in interval and hours above, in your account’s timezone.
    </p>
    {blocked && !enabled
      ? <p role="status" style={{ color: 'var(--text-tertiary)', lineHeight: 1.6, marginBottom: 0 }}>{blocked}</p>
      : <button className={styles.ghostBtn} disabled={busy} onClick={toggle}>
          {busy ? 'Working…' : enabled ? 'Turn off on this device' : 'Turn on for this device'}
        </button>}
    {enabled && <p role="status" style={{ color: 'var(--text-tertiary)', fontSize: 11, marginBottom: 0 }}>Notifications are on for this device.</p>}
    {error && <p role="alert" style={{ color: 'var(--red)', marginBottom: 0 }}>{error}</p>}
  </div>;
}
