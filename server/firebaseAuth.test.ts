import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeBase64UrlJson, validateFirebaseClaims } from './firebaseAuth.ts';

test('validateFirebaseClaims accepts valid claims and rejects tampered claims', () => {
  const now = 1_700_000_000;
  const valid = validateFirebaseClaims(
    {
      sub: 'user_123',
      aud: 'otsprod',
      iss: 'https://securetoken.google.com/otsprod',
      exp: now + 3600,
      iat: now - 10,
      email: 'member@example.com',
      email_verified: true,
    },
    'otsprod',
    now
  );
  assert.equal(valid.valid, true);

  assert.equal(
    validateFirebaseClaims(
      {
        sub: 'user_123',
        aud: 'wrong-project',
        iss: 'https://securetoken.google.com/otsprod',
        exp: now + 3600,
        iat: now - 10,
      },
      'otsprod',
      now
    ).valid,
    false
  );

  assert.equal(
    validateFirebaseClaims(
      {
        sub: 'user_123',
        aud: 'otsprod',
        iss: 'https://securetoken.google.com/otsprod',
        exp: now - 10,
        iat: now - 100,
      },
      'otsprod',
      now
    ).valid,
    false
  );

  assert.equal(
    validateFirebaseClaims(
      {
        sub: '../bad/uid',
        aud: 'otsprod',
        iss: 'https://securetoken.google.com/otsprod',
        exp: now + 3600,
        iat: now - 10,
      },
      'otsprod',
      now
    ).valid,
    false
  );
});

test('decodeBase64UrlJson decodes URL-safe base64 payloads', () => {
  const sample = { alg: 'RS256', kid: 'abc-123' };
  const encoded = Buffer.from(JSON.stringify(sample))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  assert.deepEqual(decodeBase64UrlJson(encoded), sample);
});
