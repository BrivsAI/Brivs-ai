import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface FirebaseJwtHeader {
  alg?: string;
  kid?: string;
}

export interface FirebaseJwtClaims {
  aud?: string;
  iss?: string;
  sub?: string;
  exp?: number;
  iat?: number;
  email?: string;
  email_verified?: boolean;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
}

export interface UserEntitlementDoc {
  plan?: string;
  subscriptionStatus?: string;
  pendingRequestId?: string;
  pendingRequestStatus?: string;
  pendingCreatedAtMs?: number;
  messagesUsed?: number;
  analysesUsed?: number;
}

interface FirebasePublicConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedConfig: FirebasePublicConfig | null = null;
let certCache: { certs: Record<string, string>; expiresAt: number } | null = null;

export function getFirebasePublicConfig(): FirebasePublicConfig | null {
  if (cachedConfig) return cachedConfig;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<FirebasePublicConfig>;
    if (!raw.projectId || raw.projectId === 'remixed-project-id') return null;
    cachedConfig = {
      projectId: raw.projectId,
      firestoreDatabaseId: raw.firestoreDatabaseId,
    };
    return cachedConfig;
  } catch {
    return null;
  }
}

export function decodeBase64UrlJson<T>(segment: string): T {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const jsonStr = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(jsonStr) as T;
}

export function validateFirebaseClaims(
  claims: FirebaseJwtClaims,
  projectId: string,
  nowSec = Math.floor(Date.now() / 1000)
): { valid: boolean; reason?: string } {
  if (!claims.sub || typeof claims.sub !== 'string' || !/^[a-zA-Z0-9_\-]+$/.test(claims.sub)) {
    return { valid: false, reason: 'Invalid subject UID' };
  }
  if (claims.aud !== projectId) {
    return { valid: false, reason: 'Audience mismatch' };
  }
  if (claims.iss !== `https://securetoken.google.com/${projectId}`) {
    return { valid: false, reason: 'Issuer mismatch' };
  }
  if (typeof claims.exp !== 'number' || claims.exp <= nowSec) {
    return { valid: false, reason: 'Token expired' };
  }
  if (typeof claims.iat !== 'number' || claims.iat > nowSec + 300) {
    return { valid: false, reason: 'Token issued in the future' };
  }
  return { valid: true };
}

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }

  const res = await fetch(GOOGLE_CERTS_URL, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) {
    throw new Error('Unable to fetch Firebase verification certificates.');
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  certCache = {
    certs,
    expiresAt: now + Math.max(60, maxAgeSec) * 1000,
  };
  return certs;
}

export async function verifyFirebaseBearerToken(
  authHeader: string | undefined
): Promise<VerifiedFirebaseUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  const config = getFirebasePublicConfig();
  if (!config) return null;

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed authentication token.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson<FirebaseJwtHeader>(headerB64);
  const claims = decodeBase64UrlJson<FirebaseJwtClaims>(payloadB64);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported authentication token algorithm.');
  }

  const claimCheck = validateFirebaseClaims(claims, config.projectId);
  if (!claimCheck.valid) {
    throw new Error(claimCheck.reason || 'Invalid authentication token.');
  }

  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown token signing key.');
  }

  const normalizedSig = signatureB64.replace(/-/g, '+').replace(/_/g, '/');
  const paddedSig = normalizedSig + '='.repeat((4 - (normalizedSig.length % 4)) % 4);
  const sigBuf = Buffer.from(paddedSig, 'base64');

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  if (!verifier.verify(certPem, sigBuf)) {
    throw new Error('Invalid authentication token signature.');
  }

  return {
    uid: claims.sub!,
    email: typeof claims.email === 'string' ? claims.email : '',
    emailVerified: claims.email_verified === true,
    idToken: token,
  };
}

interface FirestoreRestFields {
  plan?: { stringValue?: string };
  subscriptionStatus?: { stringValue?: string };
  pendingRequestId?: { stringValue?: string };
  messagesUsed?: { integerValue?: string };
  analysesUsed?: { integerValue?: string };
}

interface FirestorePaymentFields {
  status?: { stringValue?: string };
  createdAt?: { timestampValue?: string };
}

export async function fetchUserEntitlement(
  verifiedUser: VerifiedFirebaseUser
): Promise<UserEntitlementDoc | null> {
  const config = getFirebasePublicConfig();
  if (!config) return null;

  const dbId = config.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    config.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/users/${encodeURIComponent(verifiedUser.uid)}`;

  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${verifiedUser.idToken}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { fields?: FirestoreRestFields };
    const f = data.fields;
    if (!f) return null;

    const subscriptionStatus = f.subscriptionStatus?.stringValue;
    const pendingRequestId = f.pendingRequestId?.stringValue;
    let pendingRequestStatus: string | undefined;
    let pendingCreatedAtMs: number | undefined;

    if (
      subscriptionStatus === 'pending' &&
      pendingRequestId &&
      /^[a-zA-Z0-9_\-]+$/.test(pendingRequestId)
    ) {
      const payUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        config.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/paymentRequests/${encodeURIComponent(
        pendingRequestId
      )}`;
      try {
        const payRes = await fetch(payUrl, {
          headers: { Authorization: `Bearer ${verifiedUser.idToken}` },
          signal: AbortSignal.timeout(6000),
        });
        if (payRes.ok) {
          const payData = (await payRes.json()) as { fields?: FirestorePaymentFields };
          pendingRequestStatus = payData.fields?.status?.stringValue;
          const ts = payData.fields?.createdAt?.timestampValue;
          if (ts) {
            const parsed = Date.parse(ts);
            if (Number.isFinite(parsed)) {
              pendingCreatedAtMs = parsed;
            }
          }
        }
      } catch {
        // Fallback safely to Free tier if pending doc cannot be read
      }
    }

    return {
      plan: f.plan?.stringValue,
      subscriptionStatus,
      pendingRequestId,
      pendingRequestStatus,
      pendingCreatedAtMs,
      messagesUsed: f.messagesUsed?.integerValue ? Number(f.messagesUsed.integerValue) : 0,
      analysesUsed: f.analysesUsed?.integerValue ? Number(f.analysesUsed.integerValue) : 0,
    };
  } catch {
    return null;
  }
}

export async function incrementFirestoreUsage(
  verifiedUser: VerifiedFirebaseUser,
  kind: 'message' | 'analysis'
): Promise<void> {
  if (!verifiedUser.emailVerified) return;
  const config = getFirebasePublicConfig();
  if (!config) return;

  const dbId = config.firestoreDatabaseId || '(default)';
  const docPath = `projects/${config.projectId}/databases/${dbId}/documents/users/${verifiedUser.uid}`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    config.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents:commit`;

  const fieldPath = kind === 'message' ? 'messagesUsed' : 'analysesUsed';

  try {
    await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${verifiedUser.idToken}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({
        writes: [
          {
            transform: {
              document: docPath,
              fieldTransforms: [
                { fieldPath, increment: { integerValue: '1' } },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          },
        ],
      }),
    });
  } catch {
    // Best-effort sync; server memory limiter also tracks usage per UID
  }
}
