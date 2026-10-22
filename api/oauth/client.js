/**
 * GET /api/oauth/client?client_id=...&redirect_uri=...
 *
 * Public lookup for the consent page: who is asking, and where will the user
 * be sent. Lets the page show the real client name and destination instead of
 * assuming every client is Claude, and refuse unregistered redirects (so Deny
 * can't be used as an open redirect).
 *
 * Returns: { clientName, redirectHost, registered, verified }
 */

import { initAdmin } from "../../src/server/firebaseAdmin.js";
import { isVerifiedRedirectUri } from "../../src/server/oauthClients.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  const clientId = typeof req.query?.client_id === "string" ? req.query.client_id : "";
  const redirectUri = typeof req.query?.redirect_uri === "string" ? req.query.redirect_uri : "";
  if (!clientId || !redirectUri) return res.status(400).json({ error: "client_id and redirect_uri are required" });

  let snap;
  try {
    snap = await initAdmin().doc(`oauthClients/${clientId}`).get();
  } catch {
    return res.status(500).json({ error: "Authorization is unavailable right now." });
  }
  if (!snap.exists) return res.status(404).json({ error: "Unknown client" });

  const client = snap.data();
  let redirectHost = "";
  try { redirectHost = new URL(redirectUri).host; } catch {}

  return res.status(200).json({
    clientName: client.clientName || "Unnamed app",
    redirectHost,
    registered: Array.isArray(client.redirectUris) && client.redirectUris.includes(redirectUri),
    verified: isVerifiedRedirectUri(redirectUri),
  });
}
