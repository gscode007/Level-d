import { useEffect, useState } from "react";
import { auth } from "../firebase";
import styles from "../styles.module.css";
import LoginScreen from "./LoginScreen";
import BrandLogo from "./BrandLogo";

/* ──────────────────────────────────────────────────────────────────────────
   OAuthAuthorize — the user-facing "Allow Claude to access Level-d?" page.
   Mounted at /oauth/authorize?... (Vercel SPA-fallbacks unknown paths to
   index.html, so this route is purely client-side).

   Flow:
     1. Parse OAuth params from URL.
     2. If user not signed in, show LoginScreen.
     3. Otherwise show approval UI.
     4. On Allow: POST to /api/oauth/code with Firebase ID token + params,
        receive auth code, redirect browser to redirect_uri?code=...&state=...
     5. On Deny: redirect to redirect_uri?error=access_denied&state=...
   ────────────────────────────────────────────────────────────────────────── */

export default function OAuthAuthorize({ user, onSignIn, signInError }) {
  const params = readOAuthParams();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError]           = useState(null);

  // If the URL is missing required params, that's a client integration bug —
  // show a flat error rather than a half-functional form.
  const paramError = validateParams(params);

  // Who is asking, and is redirect_uri one they registered? Until this
  // resolves we render nothing actionable, so Deny can't become an open redirect.
  const [client, setClient]           = useState(null);
  const [clientError, setClientError] = useState(null);

  useEffect(() => {
    document.title = "Authorize · Level-d";
  }, []);

  useEffect(() => {
    if (paramError) return;
    const q = new URLSearchParams({ client_id: params.clientId, redirect_uri: params.redirectUri });
    fetch(`/api/oauth/client?${q}`)
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (r.status === 404) throw new Error("This app isn't registered with Level-d.");
        if (!r.ok) throw new Error(data?.error || "Couldn't verify the app requesting access.");
        if (!data.registered) throw new Error("This app's return address doesn't match what it registered, so we stopped here to keep your account safe.");
        setClient(data);
      })
      .catch((e) => setClientError(e.message || String(e)));
  }, [paramError, params.clientId, params.redirectUri]);

  if (paramError) return <FailScreen heading="Invalid authorization request" message={paramError} />;
  if (clientError) return <FailScreen heading="Can't authorize this app" message={clientError} />;
  if (!client) return <FailScreen heading="Checking the app…" message="One moment while we verify who is asking for access." />;

  const appName = client.verified ? "Claude" : client.clientName;

  if (!user) {
    return (
      <div style={{ position: "relative" }}>
        <div style={{
          position: "fixed", top: 24, left: 0, right: 0,
          textAlign: "center", zIndex: 10,
          fontSize: 12, color: "var(--text-tertiary)",
          fontFamily: "var(--font-mono)", letterSpacing: "0.06em",
        }}>
          Sign in to authorize <strong style={{ color: "var(--accent)" }}>{appName}</strong> for your Level-d account
        </div>
        <LoginScreen onSignIn={onSignIn} error={signInError} />
      </div>
    );
  }

  function deny() {
    const u = new URL(params.redirectUri);
    u.searchParams.set("error", "access_denied");
    if (params.state) u.searchParams.set("state", params.state);
    window.location.href = u.toString();
  }

  async function allow() {
    setSubmitting(true);
    setError(null);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error("No active session — please sign in again.");
      const r = await fetch("/api/oauth/code", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          idToken,
          clientId: params.clientId,
          redirectUri: params.redirectUri,
          codeChallenge: params.codeChallenge,
          codeChallengeMethod: params.codeChallengeMethod,
          state: params.state,
          scope: params.scope,
        }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data?.error || `Authorization failed (${r.status})`);

      const u = new URL(data.redirectUri);
      u.searchParams.set("code", data.code);
      if (data.state) u.searchParams.set("state", data.state);
      window.location.href = u.toString();
    } catch (e) {
      setError(e.message || String(e));
      setSubmitting(false);
    }
  }

  return (
    <div className={styles.setupWrap}>
      <div className={styles.setupCard} style={{ maxWidth: 460, padding: "36px 36px 32px" }}>
        <div style={{ marginBottom: 24 }}><BrandLogo size={28} wordmarkSize={20} /></div>
        <p className={styles.eyebrow}>OAuth Authorize</p>
        <h1 className={styles.setupH} style={{ marginBottom: 12 }}>
          Allow <span style={{ color: "var(--accent)" }}>{appName}</span> to read &amp; write your Level-d data?
        </h1>
        <p className={styles.setupDesc} style={{ marginBottom: 18 }}>
          Granting access lets {appName} see your quests, identities, weekly votes, and create or complete goals on your behalf.
          {" "}You'll be sent back to <strong style={{ color: "var(--text-primary)" }}>{client.redirectHost}</strong>.
        </p>

        {!client.verified && (
          <div role="alert" style={{
            padding: "10px 14px", marginBottom: 18,
            background: "rgba(239,68,68,0.06)",
            border: "1px solid rgba(239,68,68,0.25)",
            borderRadius: 6,
            fontSize: 12, color: "var(--red)", lineHeight: 1.45,
          }}>
            Unverified app. This isn't Claude's official connector. Only allow it if you set it up yourself and recognise {client.redirectHost}.
          </div>
        )}

        <div style={{
          padding: "12px 14px", marginBottom: 18,
          background: "var(--surface-2)",
          border: "1px solid var(--border)",
          borderLeft: "2px solid var(--accent)",
          borderRadius: 6,
        }}>
          <p style={{ fontSize: 10, color: "var(--text-tertiary)", fontFamily: "var(--font-mono)", letterSpacing: "0.08em", marginBottom: 4 }}>
            SIGNED IN AS
          </p>
          <p style={{ fontSize: 13, color: "var(--text-primary)", lineHeight: 1.4 }}>
            {user.displayName || user.email}
          </p>
        </div>

        <ul style={{
          listStyle: "none", padding: 0, margin: "0 0 22px",
          display: "flex", flexDirection: "column", gap: 8,
        }}>
          <Permission text="Read your chapter, identities, quests, and weekly summary" />
          <Permission text="Create quests and milestones" />
          <Permission text="Mark quests complete for today" />
        </ul>

        {error && (
          <div style={{
            padding: "10px 14px", marginBottom: 16,
            background: "rgba(239,68,68,0.06)",
            border: "1px solid rgba(239,68,68,0.25)",
            borderRadius: 6,
            fontSize: 11, color: "var(--red)",
            fontFamily: "var(--font-mono)", letterSpacing: "0.02em",
          }}>{error}</div>
        )}

        <div style={{ display: "flex", gap: 10 }}>
          <button
            onClick={deny}
            disabled={submitting}
            className={styles.backBtn}
            style={{ flex: 1, opacity: submitting ? 0.5 : 1 }}
          >
            Deny
          </button>
          <button
            onClick={allow}
            disabled={submitting}
            className={styles.nextBtn}
            style={{ marginTop: 0, flex: 1.6, opacity: submitting ? 0.5 : 1 }}
          >
            {submitting ? "Authorizing…" : "Allow"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Permission({ text }) {
  return (
    <li style={{ display: "flex", alignItems: "flex-start", gap: 9, fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.45 }}>
      <span style={{ color: "var(--accent)", fontSize: 12, marginTop: 1 }}>◆</span>
      <span>{text}</span>
    </li>
  );
}

function FailScreen({ heading, message }) {
  return (
    <div className={styles.setupWrap}>
      <div className={styles.setupCard} style={{ maxWidth: 460 }}>
        <div style={{ marginBottom: 24 }}><BrandLogo size={28} wordmarkSize={20} /></div>
        <p className={styles.eyebrow}>OAuth</p>
        <h1 className={styles.setupH} style={{ marginBottom: 12 }}>{heading}</h1>
        <p className={styles.setupDesc}>{message}</p>
      </div>
    </div>
  );
}

function readOAuthParams() {
  const q = new URLSearchParams(window.location.search);
  return {
    clientId:            q.get("client_id"),
    redirectUri:         q.get("redirect_uri"),
    codeChallenge:       q.get("code_challenge"),
    codeChallengeMethod: q.get("code_challenge_method"),
    state:               q.get("state"),
    scope:               q.get("scope"),
    responseType:        q.get("response_type"),
  };
}

function validateParams(p) {
  if (p.responseType && p.responseType !== "code") return `Unsupported response_type=${p.responseType} (only "code" is supported).`;
  if (!p.clientId)             return "Missing client_id parameter.";
  if (!p.redirectUri)          return "Missing redirect_uri parameter.";
  if (!p.codeChallenge)        return "Missing code_challenge parameter (PKCE required).";
  if (p.codeChallengeMethod && p.codeChallengeMethod !== "S256") {
    return `Unsupported code_challenge_method=${p.codeChallengeMethod} (only S256 is supported).`;
  }
  let redirect;
  try { redirect = new URL(p.redirectUri); } catch { return "redirect_uri is not a valid URL."; }
  // Blocks javascript:/data: URIs, which deny() would otherwise execute on this origin.
  if (redirect.protocol !== "https:" && redirect.protocol !== "http:") return "redirect_uri must use http or https.";
  return null;
}
