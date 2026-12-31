import { Component } from "react";
import styles from "../styles.module.css";
import BrandLogo from "./BrandLogo";
import { captureError } from "../observability/sentry.js";

/* ──────────────────────────────────────────────────────────────────────────
   ErrorBoundary — last line of defence for render crashes. Without it any
   thrown render error blanks the whole app to a white screen. Reports to
   Sentry (no-op without a DSN) and offers a reload; progress lives in
   Firestore, so nothing the user saved is lost.
   ────────────────────────────────────────────────────────────────────────── */

export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    captureError(error, { componentStack: info?.componentStack });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className={styles.setupWrap} role="alert">
        <div className={styles.setupCard} style={{ maxWidth: 460 }}>
          <div style={{ marginBottom: 24 }}><BrandLogo size={28} wordmarkSize={20} /></div>
          <h1 className={styles.setupH} style={{ marginBottom: 12 }}>Something tripped us up</h1>
          <p className={styles.setupDesc} style={{ marginBottom: 20 }}>
            Your progress is saved. Reload to pick up where you left off.
          </p>
          <button className={styles.nextBtn} style={{ marginTop: 0 }} onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }
}
