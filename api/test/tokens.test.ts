import jwt from 'jsonwebtoken';
import {
  generateOpaqueToken,
  generateOrgToken,
  parseOrgToken,
  sha256Hex,
  signAccessToken,
  verifyAccessToken,
  type AccessClaims,
} from '../src/lib/tokens';

const now = new Date('2026-12-02T09:00:00Z');
const secret = 's'.repeat(32);
const claims: AccessClaims = {
  sub: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b',
  org: '00000000-0000-4000-8000-000000000001',
  role: 'admin',
  dept: null,
};
const badRolePayload: Record<string, unknown> = {
  sub: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b',
  org: claims.org,
  role: 'root',
  dept: null,
};
const missingOrgPayload = { sub: claims.sub, role: 'admin', dept: null };
const nonUuidSubPayload: Record<string, unknown> = {
  sub: 'not-a-uuid',
  org: claims.org,
  role: 'admin',
  dept: null,
};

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
    ['alg none', () => unsignedJwt({ ...claims })],
    ['garbage', () => 'abc.def.ghi'],
    ['bad role claim', () => jwt.sign(badRolePayload, secret)],
    ['non-uuid sub', () => jwt.sign(nonUuidSubPayload, secret)],
    ['missing sub', () => jwt.sign({ org: claims.org, role: 'admin', dept: null }, secret)],
    ['missing org', () => jwt.sign(missingOrgPayload, secret)],
  ])('rejects %s with TOKEN_INVALID', (_label, make) => {
    expect(() => verifyAccessToken(make(), { secret, now })).toThrow(
      expect.objectContaining({ code: 'TOKEN_INVALID', status: 401 }),
    );
  });
});

describe('org claim', () => {
  it('verifyAccessToken rejects a correctly signed token whose org is not a uuid', () => {
    const token = jwt.sign({ ...claims, org: 'not-a-uuid' }, secret);
    expect(() => verifyAccessToken(token, { secret, now })).toThrow(
      expect.objectContaining({ code: 'TOKEN_INVALID' }),
    );
  });

  it('accepts the owner role', () => {
    const owner = { ...claims, role: 'owner' as const };
    const { token } = signAccessToken(owner, { secret, ttlSeconds: 900, now });
    expect(verifyAccessToken(token, { secret, now })).toEqual(owner);
  });
});

describe('org-prefixed tokens', () => {
  const org = '00000000-0000-4000-8000-000000000001';
  const lettered = 'abcdef12-abcd-4bcd-8bcd-abcdefabcdef';
  const secretPart = 'a'.repeat(43);

  it('generateOrgToken embeds the org and parses back', () => {
    const token = generateOrgToken(org);
    expect(token).toMatch(/^00000000-0000-4000-8000-000000000001\.[A-Za-z0-9_-]{43}$/);
    expect(parseOrgToken(token)).toEqual({ orgId: org });
  });

  it.each([
    ['a missing dot', `${org}${secretPart}`],
    ['a non-uuid prefix', `not-a-uuid.${secretPart}`],
    ['an uppercase uuid', `${lettered.toUpperCase()}.${secretPart}`],
    ['a short secret', `${org}.${'a'.repeat(42)}`],
    ['a non-RFC uuid (variant)', `aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.${secretPart}`],
    ['a non-RFC uuid (version)', `00000000-0000-0000-0000-000000000002.${secretPart}`],
    ['trailing characters', `${org}.${secretPart}x`],
  ])('parseOrgToken rejects %s', (_label, token) => {
    expect(parseOrgToken(token)).toBeNull();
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
