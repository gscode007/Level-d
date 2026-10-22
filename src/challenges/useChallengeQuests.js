import { useEffect, useRef, useState } from 'react';
import { challengeApi } from './client.js';
import { createChallengePoller } from './polling.js';
export function useChallengeQuests(uid) {
  const [feed, setFeed] = useState(null); const refreshRef = useRef(() => {});
  useEffect(() => {
    if (!uid) { setFeed(null); refreshRef.current = () => {}; return; }
    setFeed({ uid, quests: [], error: '', loading: true });
    const poller = createChallengePoller({
      request: () => challengeApi('today'),
      // The desktop widget keeps check-in schedules current while minimized.
      background: !!window.leveldDesktop,
      onSuccess: result => setFeed({ uid, quests: result.quests, error: '', loading: false }),
      onError: e => {
        // Failed sync must not leave stale quests recordable across midnight/deletion.
        setFeed({ uid, quests: [], error: e.message, loading: false });
      },
    });
    const refresh = () => poller.refresh({ force: true, afterMutation: true });
    refreshRef.current = refresh;
    const unsubscribeWake = window.leveldDesktop?.onCheckinWake?.(refresh);
    window.addEventListener('leveld-challenges-changed', refresh);
    return () => { poller.stop(); if (refreshRef.current === refresh) refreshRef.current = () => {}; unsubscribeWake?.(); window.removeEventListener('leveld-challenges-changed', refresh); };
  }, [uid]);
  const current = !!uid && feed?.uid === uid;
  return { quests: current ? feed.quests : [], error: current ? feed.error : '', loading: !!uid && (!current || feed.loading), refresh: () => refreshRef.current() };
}
