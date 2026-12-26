import {
  generateTotpSecret,
  otpauthUri,
  totpAt,
  verifyTotp,
  TOTP_STEP_SECONDS,
} from '../src/lib/totp';

// RFC 6238 appendix B: the SHA-1 seed is the ASCII string "12345678901234567890".
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

const stepOf = (seconds: number): number => Math.floor(seconds / TOTP_STEP_SECONDS);
const at = (seconds: number): Date => new Date(seconds * 1000);

describe('totp', () => {
  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
  ])('matches the RFC 6238 SHA-1 vector at T=%i', (seconds, code) => {
    expect(totpAt(RFC_SECRET, stepOf(seconds), 8)).toBe(code);
    expect(totpAt(RFC_SECRET, stepOf(seconds))).toBe(code.slice(-6));
  });

  it('accepts the previous, current and next step and rejects two steps away', () => {
    const now = 1234567890;
    const step = stepOf(now);
    for (const offset of [-1, 0, 1]) {
      expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step + offset), at(now), null)).toBe(
        step + offset,
      );
    }
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step - 2), at(now), null)).toBeNull();
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step + 2), at(now), null)).toBeNull();
  });

  it('rejects a step at or before the last one used', () => {
    const now = 1234567890;
    const step = stepOf(now);
    const code = totpAt(RFC_SECRET, step);
    expect(verifyTotp(RFC_SECRET, code, at(now), step)).toBeNull();
    expect(verifyTotp(RFC_SECRET, code, at(now), step + 1)).toBeNull();
    expect(verifyTotp(RFC_SECRET, code, at(now), step - 1)).toBe(step);
  });

  it.each(['12345', 'abcdef', '', '1234567', ' 123456'])(
    'rejects the malformed code %p',
    (code) => {
      expect(verifyTotp(RFC_SECRET, code, at(1234567890), null)).toBeNull();
    },
  );

  it('generates a 32-character base32 secret that round-trips through verify', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(generateTotpSecret()).not.toBe(secret);
    const now = 1_800_000_000;
    expect(verifyTotp(secret, totpAt(secret, stepOf(now)), at(now), null)).toBe(stepOf(now));
  });

  it('builds an otpauth URI for authenticator apps', () => {
    const uri = otpauthUri(RFC_SECRET, 'ops@example.com', 'StaffHub');
    expect(uri).toBe(
      `otpauth://totp/StaffHub:ops%40example.com?secret=${RFC_SECRET}&issuer=StaffHub&algorithm=SHA1&digits=6&period=30`,
    );
  });
});
