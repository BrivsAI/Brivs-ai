import type { NextFunction, Request, Response } from 'express';
import zlib from 'zlib';

export function getAppBaseUrl(): string {
  const raw = (process.env.BASE_URL || process.env.APP_URL || '').trim();
  return raw.replace(/\/+$/, '');
}

export function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  const addWithWwwVariant = (rawUrl: string) => {
    try {
      const parsed = new URL(rawUrl);
      origins.add(parsed.origin);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        const host = parsed.hostname.toLowerCase();
        if (host.startsWith('www.') && host.length > 4) {
          origins.add(`${parsed.protocol}//${host.slice(4)}${parsed.port ? `:${parsed.port}` : ''}`);
        } else if (host.includes('.') && !host.startsWith('localhost') && !/^\d+\.\d+\.\d+\.\d+$/.test(host) && !host.endsWith('.onrender.com') && !host.endsWith('.run.app')) {
          origins.add(`${parsed.protocol}//www.${host}${parsed.port ? `:${parsed.port}` : ''}`);
        }
      }
    } catch {
      // Ignore malformed origin entry
    }
  };
  const base = getAppBaseUrl();
  if (base) {
    addWithWwwVariant(base);
  }
  const extra = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const item of extra) {
    addWithWwwVariant(item);
  }
  if (process.env.NODE_ENV !== 'production') {
    origins.add('http://localhost:3000');
    origins.add('http://127.0.0.1:3000');
  }
  return origins;
}

export function isOriginAllowed(origin: string | undefined, allowedOrigins = getAllowedOrigins()): boolean {
  if (!origin) return true; // Same-origin or non-browser client (curl, mobile app)
  try {
    const normalized = new URL(origin).origin;
    if (allowedOrigins.has(normalized)) return true;
    // Allow AI Studio preview iframes in non-production environments
    if (process.env.NODE_ENV !== 'production' && /^https:\/\/ais-[a-z0-9-]+\.run\.app$/i.test(normalized)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function buildContentSecurityPolicy(isProduction: boolean): string {
  const scriptSrc = isProduction
    ? "'self'"
    : "'self' 'unsafe-inline' 'unsafe-eval'";
  return [
    "default-src 'self'",
    `script-src ${scriptSrc} https://apis.google.com https://www.gstatic.com`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    "worker-src 'self' blob:",
    "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://*.web.app https://apis.google.com https://accounts.google.com https://www.gstatic.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://api.stripe.com wss://*.firebaseio.com",
    "frame-src 'self' https://*.firebaseapp.com https://*.web.app https://accounts.google.com https://checkout.stripe.com https://billing.stripe.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://checkout.stripe.com",
  ].join('; ');
}

export function securityHeadersMiddleware(isProduction: boolean) {
  const csp = buildContentSecurityPolicy(isProduction);
  return (_req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.stripe.com")');
    res.setHeader('Content-Security-Policy', csp);
    res.removeHeader('X-Powered-By');
    if (isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  };
}

export function corsAllowlistMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (!origin) {
      next();
      return;
    }
    const allowed = getAllowedOrigins();
    const requestHost = req.headers['x-forwarded-host'] || req.headers.host;
    let sameHost = false;
    if (typeof requestHost === 'string') {
      try {
        sameHost = new URL(origin).host.toLowerCase() === requestHost.split(',')[0].trim().toLowerCase();
      } catch {
        sameHost = false;
      }
    }

    if (sameHost || isOriginAllowed(origin, allowed)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Requested-With, Stripe-Signature');
      res.setHeader('Access-Control-Max-Age', '600');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
      return;
    }

    if (req.path.startsWith('/api/')) {
      res.status(403).json({ error: 'Cross-origin request denied.' });
      return;
    }
    next();
  };
}

export function lightweightGzipMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (!acceptEncoding.includes('gzip') || req.method === 'HEAD') {
      next();
      return;
    }
    // Skip SSE / streaming AI chat endpoints
    if (req.path === '/api/ai/chat' || req.path === '/api/v1/ai/chat') {
      next();
      return;
    }
    const originalJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.headersSent) return originalJson(body);
      try {
        const raw = JSON.stringify(body);
        if (raw.length < 1024) {
          return originalJson(body);
        }
        const compressed = zlib.gzipSync(Buffer.from(raw, 'utf8'));
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(compressed.length));
        return res.send(compressed);
      } catch {
        return originalJson(body);
      }
    }) as Response['json'];
    next();
  };
}

export class ConcurrencySemaphore {
  private active = 0;
  private readonly queue: Array<() => void> = [];
  private readonly maxConcurrent: number;
  private readonly maxQueue: number;

  constructor(maxConcurrent = 4, maxQueue = 20) {
    this.maxConcurrent = maxConcurrent;
    this.maxQueue = maxQueue;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      if (this.queue.length >= this.maxQueue) {
        const err = new Error('Server is busy handling requests. Please retry in a few seconds.');
        (err as Error & { status?: number }).status = 503;
        throw err;
      }
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }

  stats() {
    return {
      active: this.active,
      queued: this.queue.length,
      maxConcurrent: this.maxConcurrent,
      maxQueue: this.maxQueue,
    };
  }
}

export class SlidingWindowIpLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxKeys: number;

  constructor(maxKeys = 5000) {
    this.maxKeys = maxKeys;
  }

  check(key: string, maxRequests: number, windowMs: number, now = Date.now()): { allowed: boolean; retryAfterSec: number } {
    const cutoff = now - windowMs;
    const prev = this.buckets.get(key) ?? [];
    const active = prev.filter((ts) => ts > cutoff);
    if (active.length >= maxRequests) {
      const oldest = active[0] ?? now;
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
      };
    }
    active.push(now);
    if (this.buckets.size >= this.maxKeys && !this.buckets.has(key)) {
      const firstKey = this.buckets.keys().next().value;
      if (firstKey) this.buckets.delete(firstKey);
    }
    this.buckets.set(key, active);
    return { allowed: true, retryAfterSec: 0 };
  }
}

export function isSafeOutboundHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function sanitizeRedirectPath(raw: unknown, fallback = '/'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  return trimmed.slice(0, 200);
}

export async function measureEventLoopLagMs(): Promise<number> {
  const start = process.hrtime.bigint();
  await new Promise<void>((resolve) => setImmediate(resolve));
  const diffNs = process.hrtime.bigint() - start;
  return Number((Number(diffNs) / 1_000_000).toFixed(2));
}
