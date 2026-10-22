import { auth } from '../firebase.js';
import { createChallengeTransport } from './transport.js';

export const challengeApi = createChallengeTransport({
  getUser: () => auth.currentUser,
  getOrigin: () => window.leveldDesktop ? (import.meta.env.VITE_CHALLENGES_API_ORIGIN || 'https://life-rpg-gold.vercel.app') : window.location.origin,
  onMutation: () => window.dispatchEvent(new Event('leveld-challenges-changed')),
});
