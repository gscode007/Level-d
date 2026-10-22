/**
 * Redirect-URI policy shared by OAuth registration and the consent page lookup.
 *
 * Allowed: https URLs, or http on a loopback host (native/CLI clients such as
 * Claude Code listen on localhost). Verified: hosts we know belong to Claude —
 * anything else is shown to the user as an unverified app.
 */

export const VERIFIED_REDIRECT_HOSTS = ["claude.ai", "claude.com"];
const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

function parse(uri) {
  try { return new URL(uri); } catch { return null; }
}

export function isAllowedRedirectUri(uri) {
  const u = parse(uri);
  if (!u) return false;
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && LOOPBACK_HOSTS.includes(u.hostname);
}

export function isVerifiedRedirectUri(uri) {
  const u = parse(uri);
  return !!u && u.protocol === "https:" && VERIFIED_REDIRECT_HOSTS.includes(u.hostname);
}
