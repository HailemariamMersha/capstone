import { researchFetch } from '../sync/nativeHttp';
import 'react-native-url-polyfill/auto';
import 'react-native-get-random-values';
import 'fast-text-encoding';
import { sha256 } from '@noble/hashes/sha2.js';
import { createClient, type Session } from '@supabase/supabase-js';
import * as Keychain from 'react-native-keychain';
import { InAppBrowser } from 'react-native-inappbrowser-reborn';
import configuration from '../config/public.json';
import { deadline } from '../services/deadline';
import { Buffer } from 'buffer';
import type { ApiObserver } from '../sync/transport';

// React Native supplies randomness through get-random-values. Supabase's PKCE
// must use S256 even where WebCrypto.digest is absent (never the plain fallback).
const cryptoGlobal = (globalThis as unknown as { crypto: { subtle?: unknown } })
  .crypto;
if (!cryptoGlobal.subtle) {
  Object.defineProperty(cryptoGlobal, 'subtle', {
    value: {
      async digest(algorithm: string, data: ArrayBuffer) {
        if (algorithm !== 'SHA-256') throw new Error('Unsupported digest');
        return sha256(new Uint8Array(data)).buffer;
      },
    },
  });
}
export const secureStorage = {
  async getItem(key: string) {
    const result = await Keychain.getGenericPassword({
      service: `skymeasure.${key}`,
    });
    return result ? result.password : null;
  },
  async setItem(key: string, value: string) {
    await Keychain.setGenericPassword('skymeasure', value, {
      service: `skymeasure.${key}`,
      accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  },
  async removeItem(key: string) {
    await Keychain.resetGenericPassword({ service: `skymeasure.${key}` });
  },
};
export const configured = Boolean(
  configuration.supabaseUrl &&
    configuration.supabasePublishableKey &&
    configuration.apiUrl,
);
// A credential refresh belongs to the same bounded upload opportunity as its
// API request. Concurrent auth waiters use the earliest active deadline; a
// cancelled refresh is recoverable and never releases a probe before cleanup.
const apiAuthSignals = new Set<AbortSignal>();
const authTransports = new Set<Promise<Response>>();
async function boundedCredentials<T>(
  action: () => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  apiAuthSignals.add(signal);
  const work = Promise.resolve().then(action);
  // Supabase can retain a JS backoff after cancellation. Keep its aborted scope
  // until that action settles, so a later retry cannot dispatch during probes.
  work.then(
    () => apiAuthSignals.delete(signal),
    () => apiAuthSignals.delete(signal),
  );
  let cancel!: () => void;
  const stopped = new Promise<never>((_resolve, reject) => {
    cancel = () => reject(new Error('Upload opportunity ended; retry pending'));
    signal.aborted ? cancel() : signal.addEventListener('abort', cancel);
  });
  try {
    return await Promise.race([work, stopped]);
  } catch (error) {
    if (signal.aborted) await Promise.allSettled([...authTransports]);
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
export const auth = createClient(
  configuration.supabaseUrl || 'https://unconfigured.supabase.co',
  configuration.supabasePublishableKey || 'unconfigured',
  {
    global: {
      fetch: async (input, init) => {
        const combined = new AbortController();
        const parents = [
          ...apiAuthSignals,
          ...(init?.signal ? [init.signal] : []),
        ];
        const cancel = () => combined.abort();
        parents.forEach(parent =>
          parent.aborted ? cancel() : parent.addEventListener('abort', cancel),
        );
        const requestDeadline = deadline(10000, combined.signal);
        let pending: Promise<Response> | undefined;
        try {
          pending = researchFetch(String(input), {
            ...init,
            signal: requestDeadline.signal,
          });
          authTransports.add(pending);
          return await pending;
        } finally {
          if (pending) authTransports.delete(pending);
          requestDeadline.dispose();
          parents.forEach(parent =>
            parent.removeEventListener('abort', cancel),
          );
        }
      },
    },
    auth: {
      storageKey: 'skymeasure.auth',
      storage: secureStorage,
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  },
);
// Read only the encrypted prior session for offline UI. Authorization still
// requires a refreshed/verified token in api(); cached identity grants no server access.
export async function localSession(): Promise<Session | null> {
  const raw =
    (await secureStorage.getItem('participant.identity')) ??
    (await secureStorage.getItem('skymeasure.auth'));
  if (!raw) return null;
  try {
    const session = JSON.parse(raw);
    return typeof session?.user?.id === 'string' &&
      typeof session?.access_token === 'string'
      ? session
      : null;
  } catch {
    return null;
  }
}
const participantListeners = new Set<(session: Session | null) => void>();
export function subscribeParticipant(
  listener: (session: Session | null) => void,
) {
  participantListeners.add(listener);
  return () => {
    participantListeners.delete(listener);
  };
}
export async function rememberParticipant(session: Session) {
  await secureStorage.setItem('participant.identity', JSON.stringify(session));
  participantListeners.forEach(listener => listener(session));
}
export async function signOutParticipant() {
  try {
    await auth.auth.signOut({ scope: 'local' });
  } finally {
    await secureStorage.removeItem('participant.identity');
    await secureStorage.removeItem('skymeasure.auth');
    await secureStorage.removeItem('oauth-started');
    participantListeners.forEach(listener => listener(null));
  }
}
let exchanging: Promise<void> | null = null;
export async function handleAuthCallback(url: string) {
  const parsed = new URL(url);
  const expected = new URL(configuration.redirectUrl);
  if (
    parsed.protocol !== expected.protocol ||
    parsed.host !== expected.host ||
    parsed.pathname !== expected.pathname ||
    parsed.hash ||
    parsed.username ||
    parsed.password
  )
    return;
  const pending = Number(await secureStorage.getItem('oauth-started'));
  if (!pending || Date.now() - pending > 600000) return;
  if (parsed.searchParams.has('error')) {
    await secureStorage.removeItem('oauth-started');
    throw new Error(
      'Google sign-in was cancelled or declined. Please try again.',
    );
  }
  const code = parsed.searchParams.get('code');
  if (!code) return;
  if (exchanging) return exchanging;
  exchanging = (async () => {
    const { error } = await auth.auth.exchangeCodeForSession(
      code,
      parsed.searchParams.get('sb_flow_id')
        ? { flowId: parsed.searchParams.get('sb_flow_id')! }
        : undefined,
    );
    await secureStorage.removeItem('oauth-started');
    if (error)
      throw new Error('Sign-in could not be completed. Please try again.');
  })();
  try {
    await exchanging;
  } finally {
    exchanging = null;
  }
}
export async function signIn() {
  if (!configured)
    throw new Error(
      'This app build is missing its connection settings. Please install the latest SkyMeasure pilot.',
    );
  await secureStorage.setItem('oauth-started', String(Date.now()));
  const { data, error } = await auth.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: configuration.redirectUrl,
      skipBrowserRedirect: true,
      queryParams: { prompt: 'select_account' },
    },
  });
  if (error || !data.url)
    throw new Error('Could not open Google sign-in. Check your connection.');
  if (
    new URL(data.url).searchParams
      .get('code_challenge_method')
      ?.toLowerCase() !== 's256'
  )
    throw new Error('Secure sign-in could not be initialized.');
  const result = await InAppBrowser.openAuth(
    data.url,
    configuration.redirectUrl,
    {
      ephemeralWebSession: true,
      showTitle: false,
      forceCloseOnRedirection: true,
    },
  );
  if (result.type === 'success') await handleAuthCallback(result.url);
  else await secureStorage.removeItem('oauth-started');
}
export interface Profile {
  participantId: string;
  role: 'participant' | 'researcher' | 'administrator';
  consentVersion: string | null;
  requiredConsentVersion: string;
  mobileUploads: boolean;
}
export class ResearchAccessError extends Error {
  constructor(
    public readonly status: number,
    public readonly reason:
      | 'sign_in_required'
      | 'account_deleted'
      | 'consent_required'
      | 'researcher_required'
      | 'forbidden',
    message: string,
  ) {
    super(message);
    this.name = 'ResearchAccessError';
  }
}
const signInRequired = () =>
  new ResearchAccessError(
    401,
    'sign_in_required',
    'Your sign-in needs to be restored. Sign in again to reconnect; saved recordings stay on this phone.',
  );
async function validSession(expectedOwner?: string, forceRefresh = false) {
  let {
    data: { session },
  } = await auth.auth.getSession();
  if (!session || (expectedOwner && session.user.id !== expectedOwner))
    throw signInRequired();
  const owner = expectedOwner ?? session.user.id;
  if (forceRefresh || (session.expires_at ?? 0) < Date.now() / 1000 + 90) {
    const refreshed = await auth.auth.refreshSession();
    if (refreshed.error || !refreshed.data.session) throw signInRequired();
    session = refreshed.data.session;
  }
  if (session.user.id !== owner) throw new Error('Account changed');
  return session;
}
export async function accessToken(expectedOwner?: string) {
  return (await validSession(expectedOwner)).access_token;
}
export async function api<T>(
  path: string,
  options: RequestInit = {},
  owner?: string,
  observer?: ApiObserver,
): Promise<T> {
  if (options.signal?.aborted)
    throw new Error('Upload opportunity ended; retry pending');
  const requestDeadline = deadline(15000, options.signal);
  const controller = requestDeadline;
  try {
    const initial = await boundedCredentials(
      () => validSession(owner),
      controller.signal,
    );
    if (controller.signal.aborted)
      throw new Error('Upload opportunity ended; retry pending');
    let response: Response;
    const request = (token: string) => {
      observer?.dispatched?.();
      return researchFetch(`${configuration.apiUrl}/api/v2${path}`, {
        ...options,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...options.headers,
        },
      });
    };
    response = await request(initial.access_token);
    // A server may reject a revoked/expired token before the phone's expiry check.
    // Retry a bodyless read once, preserving the initiating owner. Uploads are
    // retried by the durable queue so each request is charged to its budget.
    if (
      response.status === 401 &&
      (options.method ?? 'GET').toUpperCase() === 'GET' &&
      options.body == null &&
      !controller.signal.aborted &&
      !options.signal?.aborted
    ) {
      const refreshed = await boundedCredentials(
        () => validSession(initial.user.id, true),
        controller.signal,
      );
      if (controller.signal.aborted || options.signal?.aborted)
        throw new Error('Upload opportunity ended; retry pending');
      response = await request(refreshed.access_token);
    }
    // Read exactly once. Decoded response text is a conservative body-byte count
    // if the platform transparently decompresses the response.
    const text = await response.text();
    const retry = response.headers.get('Retry-After');
    const retryAfterMs =
      retry == null
        ? null
        : /^\d+(\.\d+)?$/.test(retry)
        ? Number(retry) * 1000
        : Math.max(0, Date.parse(retry) - Date.now());
    observer?.response?.({
      status: response.status,
      responseBytes: Buffer.byteLength(text, 'utf8'),
      syncVersion: Number(response.headers.get('X-SkyMeasure-Sync') ?? 1),
      requestId: response.headers.get('X-Request-ID'),
      serverTiming: response.headers.get('Server-Timing'),
      retryAfterMs: Number.isFinite(retryAfterMs) ? retryAfterMs : null,
    });
    const json = () => (text ? JSON.parse(text) : {});
    if (!response.ok) {
      if (response.status === 410) {
        let body: any = {};
        try {
          body = json();
        } catch {
          /* Bounded generic error below. */
        }
        if (body.detail?.code === 'DATA_REMOVED')
          throw Object.assign(
            new Error('This test was archived and removed from study history.'),
            { status: 410, code: 'DATA_REMOVED' },
          );
      }
      if (response.status === 401) throw signInRequired();
      if (response.status === 403) {
        let detail = '';
        try {
          const body = json();
          detail = typeof body.detail === 'string' ? body.detail : '';
        } catch {
          /* Use a safe generic authorization message. */
        }
        if (detail === 'Account deletion requested; uploads are disabled')
          throw new ResearchAccessError(
            403,
            'account_deleted',
            'This account has been deleted and cannot upload recordings. Choose another account or contact the study team.',
          );
        if (detail === 'Current research consent required')
          throw new ResearchAccessError(
            403,
            'consent_required',
            'Please review the current research information before uploading.',
          );
        if (
          detail.startsWith('Researcher access required') ||
          detail === 'Administrator access required'
        )
          throw new ResearchAccessError(
            403,
            'researcher_required',
            'This account needs approval from a study administrator to use researcher tools.',
          );
        throw new ResearchAccessError(
          403,
          'forbidden',
          'This account does not have access to that action. Your saved recordings are retained.',
        );
      }
      throw Object.assign(
        new Error(
          `Research service could not complete this request (${response.status}). Your saved data is safe.`,
        ),
        {
          status: response.status,
          retryAt:
            retryAfterMs != null && Number.isFinite(retryAfterMs)
              ? Date.now() + retryAfterMs
              : undefined,
        },
      );
    }
    return json();
  } catch (error) {
    if (requestDeadline.timedOut())
      throw Object.assign(
        new Error('Research request timeout; retry pending.'),
        { code: 'REQUEST_TIMEOUT' },
      );
    throw error;
  } finally {
    requestDeadline.dispose();
  }
}

export async function loadProfile(owner: string): Promise<Profile> {
  const result = await api<Profile>('/profile', {}, owner);
  await secureStorage.setItem(`profile.${owner}`, JSON.stringify(result));
  return result;
}

// Only explicit first enrollment creates an identity. Refresh failures never do.
let enrolling: Promise<void> | null = null;
export async function enrollParticipant(captchaToken?: string): Promise<void> {
  if (enrolling) return enrolling;
  enrolling = (async () => {
    if (
      (await secureStorage.getItem('participant.identity')) ||
      (await secureStorage.getItem('skymeasure.auth'))
    )
      throw new Error(
        'An identity already exists. Restore its access or explicitly reset it.',
      );
    if (!configured) throw new Error('Research service setup is pending.');
    const { data, error } = await auth.auth.signInAnonymously({
      options: { captchaToken },
    });
    if (error || !data.session) {
      if (
        error?.code === 'anonymous_provider_disabled' ||
        /anonymous.*disabled/i.test(error?.message ?? '')
      )
        throw new Error(
          'Anonymous enrollment is not enabled for this study yet. Ask the study team to enable it, then retry.',
        );
      if (error?.code === 'captcha_failed')
        throw new Error(
          'Enrollment verification is required. Complete the verification check or ask the study team to configure it.',
        );
      if (error?.status === 429)
        throw new Error(
          'Too many enrollment attempts. Please wait before trying again.',
        );
      throw new Error(
        'Could not enroll. Check connectivity and study enrollment availability.',
      );
    }
    await rememberParticipant(data.session);
  })();
  try {
    await enrolling;
  } finally {
    enrolling = null;
  }
}
