import { auth } from '../firebase';
import { getTimeoutFallbackMessage, isTimeoutError } from './timeoutFallback';

const TRANSIENT_STATUSES = new Set([502, 503, 504]);

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface AuthFetchOptions extends RequestInit {
  timeoutMs?: number;
  timeoutContext?: 'chat' | 'market' | 'screen' | 'general';
}

export async function authFetch(input: RequestInfo | URL, init: AuthFetchOptions = {}): Promise<Response> {
  const { timeoutMs = 28_000, timeoutContext = 'general', ...fetchInit } = init;
  const headers = new Headers(fetchInit.headers);
  const currentUser = auth.currentUser;
  if (currentUser) {
    try {
      const token = await currentUser.getIdToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    } catch {
      // Proceed without Bearer token if token refresh fails
    }
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const localController = new AbortController();
    let timedOut = false;
    const timeoutId =
      timeoutMs > 0
        ? window.setTimeout(() => {
            timedOut = true;
            localController.abort();
          }, timeoutMs)
        : undefined;
    const onCallerAbort = () => localController.abort();
    if (fetchInit.signal) {
      if (fetchInit.signal.aborted) localController.abort();
      else fetchInit.signal.addEventListener('abort', onCallerAbort, { once: true });
    }

    try {
      const response = await fetch(input, {
        ...fetchInit,
        headers,
        signal: localController.signal,
      });
      if (attempt === 0 && TRANSIENT_STATUSES.has(response.status) && !fetchInit.signal?.aborted) {
        await waitMs(1200);
        continue;
      }
      return response;
    } catch (err) {
      if (timedOut) {
        const timeoutErr = new Error(getTimeoutFallbackMessage(timeoutContext).message);
        timeoutErr.name = 'TimeoutError';
        lastError = timeoutErr;
        if (attempt === 1) throw timeoutErr;
      } else {
        lastError = err;
        if (fetchInit.signal?.aborted || attempt === 1) {
          throw err;
        }
      }
      await waitMs(900);
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      if (fetchInit.signal) fetchInit.signal.removeEventListener('abort', onCallerAbort);
    }
  }
  if (isTimeoutError(lastError)) {
    const timeoutErr = new Error(getTimeoutFallbackMessage(timeoutContext).message);
    timeoutErr.name = 'TimeoutError';
    throw timeoutErr;
  }
  throw lastError instanceof Error ? lastError : new Error('Network request failed.');
}
