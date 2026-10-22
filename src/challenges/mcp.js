import { ChallengeService } from './service.js';
import { insist } from './domain.js';
const string = description => ({ type: 'string', description });
const id = string('Challenge ID from list_challenges.');
const requestId = string('Unique operation ID, such as a UUID. Reuse the same ID when retrying this operation.');
const durationDays = { type: 'integer', minimum: 1, maximum: 3650, description: 'Total consecutive calendar days from challenge activation. All quests share this duration.' };
const quest = { type: 'object', additionalProperties: false, required: ['id', 'requirement', 'frequency', 'assignment', 'surge', 'proof'], properties: {
  id: string('Stable quest ID. Retain it when changing an existing quest.'), requirement: string('What must be completed.'),
  frequency: { type: 'string', enum: ['daily', 'weekdays', 'weekly'] }, assignment: { type: 'string', enum: ['both', 'owner', 'partner'] },
  days: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 }, description: 'Due weekdays, Sunday=0, Monday=1. Required for weekdays frequency.' },
  target: { type: 'integer', minimum: 1, maximum: 7, description: 'Distinct completion dates per full week, required for weekly frequency.' },
  extra: { type: 'integer', minimum: 0, maximum: 7, description: 'Optional weekly extra-frequency threshold, greater than target; 0 disables it.' },
  surge: string('Written per-completion extra-effort threshold.'), proof: { type: 'string', enum: ['none', 'checkin', 'timer', 'photo'] },
} };
const rules = { type: 'object', additionalProperties: false, required: ['durationDays', 'quests', 'missedPunishment', 'shortfallPunishment', 'rewardBasis', 'rewardTarget', 'reward'], properties: {
  durationDays, quests: { type: 'array', minItems: 1, maxItems: 12, items: quest }, missedPunishment: string('Recorded commitment per missed day.'), shortfallPunishment: string('Recorded commitment per weekly shortfall.'),
  rewardBasis: { type: 'string', enum: ['days', 'weekly'] }, rewardTarget: { type: 'integer', minimum: 1, maximum: 12 }, reward: string('Reward earned once per participant per week.'),
} };
const tool = (name, description, properties, required, readOnly = false) => ({ name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, annotations: { readOnlyHint: readOnly, destructiveHint: !readOnly && ['delete_challenge', 'review_challenge_proposal', 'complete_challenge_quest', 'settle_challenge_commitment', 'respond_challenge_invitation'].includes(name), idempotentHint: true, openWorldHint: false } });
export const CHALLENGE_TOOLS = [
  tool('delete_challenge', 'Permanently delete a challenge for both participants, revoke its invitation, and erase quests, proof and history. Only the creator may delete it, strictly within 72 hours of creation (server time), even if it has started. Explain the consequences and obtain explicit user confirmation before passing confirm: true. Retries safely finish an already authorized deletion.', { id, confirm: { type: 'boolean', const: true, description: 'Explicit confirmation that the user wants this challenge and its shared records permanently deleted.' } }, ['id', 'confirm']),
  tool('list_challenges', 'List your private challenges and invitations. Returns challenge IDs and each agreed calendar duration/end date. No other users’ challenge data is exposed.', {}, [], true),
  tool('get_challenge', 'Read the shared dashboard, agreed rules, pending proposals, completions, proof metadata, misses, shortfalls, surges, commitments and rewards. Also finalizes elapsed periods using server time.', { id }, ['id']),
  tool('create_challenge', 'Create a private two-person challenge invitation tied to one verified email. Duration is consecutive calendar days starting when initial rules are mutually approved, not the number of due quest days. Returns a manually shareable link; sends no message.', { title: string('Challenge name.'), email: string('Partner’s verified sign-in email.'), timezone: string('One agreed IANA timezone, e.g. Asia/Kolkata.'), durationDays, requestId }, ['title', 'email', 'timezone', 'durationDays', 'requestId']),
  tool('respond_challenge_invitation', 'Inspect an invitation, or explicitly accept/decline it for your own verified email. Omit accept to inspect. Joining does not approve any quests or rules.', { id, token: string('Token from an invitation link, as an alternative to id.'), accept: { type: 'boolean', description: 'True accepts; false declines. Omit to inspect first.' } }, []),
  tool('propose_challenge_rules', 'Propose a complete agreement including quests, calendar duration and commitments. Your submission is your approval; your partner must explicitly accept. Initial rules activate immediately on acceptance; changes activate the following Monday. Duration changes never rewrite history. Read get_challenge first and preserve quest IDs.', { id, requestId, rules }, ['id', 'requestId', 'rules']),
  tool('review_challenge_proposal', 'Explicitly accept or reject your partner’s pending proposal after reviewing the complete agreement with the user. Cannot approve your own submission, impersonate your partner, or activate a change after the challenge ends.', { id, proposalId: string('Proposal ID from get_challenge.'), accept: { type: 'boolean' } }, ['id', 'proposalId', 'accept']),
  tool('complete_challenge_quest', 'Record your own assigned quest today in the challenge timezone, including optional extra effort and required proof. At most one completion per quest/person/date; surge does not add a second completion. Closed/ended periods cannot be backdated or edited. This never changes personal quest XP.', { id, questId: string('Assigned challenge quest ID.'), date: string('Optional YYYY-MM-DD; must equal server-resolved today.'), surge: { type: 'boolean' }, proof: { type: 'object', additionalProperties: false, properties: { type: { type: 'string', enum: ['checkin', 'timer', 'photo'] }, note: string('Required check-in text.'), seconds: { type: 'integer', minimum: 1, maximum: 86400, description: 'Self-reported elapsed seconds for timer proof.' }, image: string('Photo data URL: PNG, JPEG or WebP, maximum 160 KB decoded. If the client cannot supply it, direct the user to upload proof in the app; never fabricate proof.') }, required: ['type'] } }, ['id', 'questId']),
  tool('get_challenge_photo', 'View a private completion photo belonging to a challenge in which you are a participant. Returns an MCP image; never a public URL.', { id, recordId: string('Completion ID from get_challenge or challenge_history.') }, ['id', 'recordId'], true),
  tool('settle_challenge_commitment', 'Self-report your own punishment fulfilled or earned reward claimed. Retains history and never executes payments, purchases or real-world punishments. Ask which commitment the user fulfilled/claimed; cannot mark your partner’s records.', { id, recordId: string('Obligation ID from get_challenge or history.') }, ['id', 'recordId']),
  tool('challenge_history', 'Read paginated challenge history with the rules used for closed records. Use the next cursor for older records; use get_challenge_photo for photo bytes.', { id, kind: { type: 'string', enum: ['days', 'weeks', 'proposals', 'obligations', 'completions'] }, before: { type: 'array', minItems: 2, maxItems: 2, items: { type: ['string', 'number'] }, description: 'Pagination cursor returned by a prior call.' } }, ['id', 'kind'], true),
];
const actions = { delete_challenge: 'delete', list_challenges: 'list', get_challenge: 'get', create_challenge: 'create', respond_challenge_invitation: 'invitation', propose_challenge_rules: 'propose', review_challenge_proposal: 'review', complete_challenge_quest: 'complete', get_challenge_photo: 'proof', settle_challenge_commitment: 'settle', challenge_history: 'history' };
export function createChallengeHandlers({ db, getUser, clock = () => Date.now(), appOrigin = 'https://life-rpg-gold.vercel.app' }) {
  return Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, async (uid, args = {}) => {
    insist(args && typeof args === 'object' && !Array.isArray(args), 'Tool arguments must be an object.');
    const user = await getUser(uid);
    insist(user && user.uid === uid && !user.disabled, 'This account is unavailable.', 403);
    const actor = { uid, email: user.email, email_verified: user.emailVerified === true, name: user.displayName };
    const service = new ChallengeService(db(), clock);
    const result = await service[action](actor, args);
    if (action === 'create') return { ...result, invitationLink: result.token ? `${appOrigin}/#challenge-invite=${result.token}` : null, note: 'Share manually with the selected partner; no message was sent.' };
    if (action === 'proof') {
      const [header, data] = result.image.split(',');
      return { mcpImage: { type: 'image', mimeType: header.slice(5).split(';')[0], data } };
    }
    return result;
  }]));
}
