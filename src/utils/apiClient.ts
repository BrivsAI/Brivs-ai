import { auth } from '../firebase';

const TRANSIENT_STATUSES = new Set([502, 503, 504]);

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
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
    try {
      const response = await fetch(input, {
        ...init,
        headers,
      });
      if (attempt === 0 && TRANSIENT_STATUSES.has(response.status) && !init.signal?.aborted) {
        await waitMs(1200);
        continue;
      }
      return response;
    } catch (err) {
      lastError = err;
      if (init.signal?.aborted || attempt === 1) {
        throw err;
      }
      await waitMs(900);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Network request failed.');
}
