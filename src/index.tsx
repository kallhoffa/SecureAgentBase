import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import { AuthProvider } from './firestore-utils/auth-context';
import { getFirebaseApp, getFirebaseDb } from './firebase';

import * as Sentry from '@sentry/react';

import { getAuth, connectAuthEmulator, Auth } from 'firebase/auth';
import { connectFirestoreEmulator, Firestore } from 'firebase/firestore';

if (import.meta.env.VITE_SENTRY_DSN) {
  // Credential scrubbing: the wizard handles GitHub PATs, Discord bot tokens,
  // and short-lived OAuth tokens. Nothing resembling a credential may reach
  // the Sentry dashboard — not in events, not in console breadcrumbs.
  const SECRET_PATTERNS: RegExp[] = [
    /gh[pousr]_[A-Za-z0-9]{16,}/g, // GitHub classic PATs
    /github_pat_[A-Za-z0-9_]{16,}/g, // GitHub fine-grained PATs
    /[MN][A-Za-z\d]{23,28}\.[\w-]{6}\.[\w-]{27,40}/g, // Discord bot tokens (base64id.timestamp.hmac)
    /xox[baprs]-[A-Za-z0-9-]{10,}/g, // Slack tokens (defence in depth)
    /ya29\.[A-Za-z0-9._-]{10,}/g, // Google OAuth access tokens
    /AIza[0-9A-Za-z_-]{20,}/g, // Google API keys
    /Bearer\s+[A-Za-z0-9._~+/=-]{15,}/gi, // Authorization headers
  ];
  const redactString = (s: string): string =>
    SECRET_PATTERNS.reduce((acc, re) => acc.replace(re, '[REDACTED]'), s);
  const redactUnknown = (value: unknown, depth = 0): unknown => {
    if (depth > 4) return '[depth limit]';
    if (typeof value === 'string') return redactString(value);
    if (Array.isArray(value)) return value.map((v) => redactUnknown(v, depth + 1));
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        out[redactString(k)] = redactUnknown(v, depth + 1);
      }
      return out;
    }
    return value;
  };

  Sentry.init({
    dsn: import.meta.env.VITE_SENTRY_DSN,
    environment: import.meta.env.VITE_APP_ENV || 'production',
    integrations: [
      Sentry.browserTracingIntegration(),
      // Replays record DOM state on errors. The wizard's inputs are where
      // credentials live, so everything is masked — text included — rather
      // than trusting ourselves to know which fields are sensitive.
      Sentry.replayIntegration({
        maskAllText: true,
        maskAllInputs: true,
        blockAllMedia: true,
      }),
    ],
    tracesSampleRate: 0.1,
    replaysSessionSampleRate: 0.1,
    replaysOnErrorSampleRate: 1.0,
    beforeSend(event) {
      if (event.message) event.message = redactString(event.message);
      if (event.exception?.values) {
        event.exception.values = event.exception.values.map((ex) => ({
          ...ex,
          value: ex.value ? redactString(ex.value) : ex.value,
        }));
      }
      if (event.request) event.request = redactUnknown(event.request) as typeof event.request;
      if (event.breadcrumbs) {
        event.breadcrumbs = event.breadcrumbs.map((crumb) => ({
          ...crumb,
          message: crumb.message ? redactString(crumb.message) : crumb.message,
          data: crumb.data
            ? (redactUnknown(crumb.data) as Record<string, unknown>)
            : crumb.data,
        })) as typeof event.breadcrumbs;
      }
      if (event.extra) event.extra = redactUnknown(event.extra) as typeof event.extra;
      if (event.contexts) event.contexts = redactUnknown(event.contexts) as typeof event.contexts;
      if (event.tags) event.tags = redactUnknown(event.tags) as typeof event.tags;
      return event;
    },
  });
}

const app = getFirebaseApp();
const db: Firestore = getFirebaseDb();
const auth: Auth = getAuth(app);

if (import.meta.env.VITE_USE_FIREBASE_EMULATOR === 'true') {
  connectFirestoreEmulator(db, 'localhost', 8080);
  connectAuthEmulator(auth, 'http://localhost:9099');
}

const root = ReactDOM.createRoot(document.getElementById('root')!);
root.render(
  <Sentry.ErrorBoundary fallback={<div>Something went wrong. Please refresh the page.</div>}>
    <AuthProvider auth={auth}>
      <App db={db} auth={auth}/>
    </AuthProvider>
  </Sentry.ErrorBoundary>
);
