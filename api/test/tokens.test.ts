import jwt from 'jsonwebtoken';
import {
  generateOpaqueToken,
  sha256Hex,
  signAccessToken,
  verifyAccessToken,
  type AccessClaims,
} from '../src/lib/tokens';

const now = new Date('2026-12-02T09:00:00Z');
const secret = 's'.repeat(32);
const claims: AccessClaims = {
  sub: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b',
  role: 'admin',
  dept: null,
};
const badRolePayload: Record<string, unknown> = {
  sub: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b',
  role: 'root',
  dept: null,
};
const nonUuidSubPayload: Record<string, unknown> = { sub: 'not-a-uuid', role: 'admin', dept: null };

function unsignedJwt(payload: object): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.`;
}

describe('access tokens', () => {
  it('round-trips claims and reports the expiry', () => {
    const { token, expiresAt } = signAccessToken(claims, { secret, ttlSeconds: 900, now });
    expect(expiresAt.toISOString()).toBe('2026-12-02T09:15:00.000Z');
    expect(verifyAccessToken(token, { secret, now })).toEqual(claims);
  });

  it('rejects an expired token with TOKEN_EXPIRED', () => {
    const { token } = signAccessToken(claims, { secret, ttlSeconds: 900, now });
    expect(() =>
      verifyAccessToken(token, { secret, now: new Date('2026-12-02T09:15:01Z') }),
    ).toThrow(expect.objectContaining({ code: 'TOKEN_EXPIRED', status: 401 }));
  });

  it.each([
    [
      'wrong secret',
      () => signAccessToken(claims, { secret: 'o'.repeat(32), ttlSeconds: 900, now }).token,
    ],
    [
      'alg none',
      () => unsignedJwt({ sub: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b', role: 'admin', dept: null }),
    ],
    ['garbage', () => 'abc.def.ghi'],
    ['bad role claim', () => jwt.sign(badRolePayload, secret)],
    ['non-uuid sub', () => jwt.sign(nonUuidSubPayload, secret)],
    ['missing sub', () => jwt.sign({ role: 'admin', dept: null }, secret)],
  ])('rejects %s with TOKEN_INVALID', (_label, make) => {
    expect(() => verifyAccessToken(make(), { secret, now })).toThrow(
      expect.objectContaining({ code: 'TOKEN_INVALID', status: 401 }),
    );
  });
});

describe('opaque tokens', () => {
  it('generates distinct url-safe 32-byte tokens', () => {
    const a = generateOpaqueToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(generateOpaqueToken());
  });

  it('hashes with sha256 hex', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});
