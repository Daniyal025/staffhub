import { allowedParentOrigin } from './bot-check-bridge';

describe('allowedParentOrigin', () => {
  it('allows the page’s own origin', () => {
    expect(allowedParentOrigin('https://app.x.dev', 'https://app.x.dev', false)).toBe(
      'https://app.x.dev',
    );
  });

  it('allows a localhost origin only in development', () => {
    expect(allowedParentOrigin('http://localhost:5180', 'http://localhost:5173', true)).toBe(
      'http://localhost:5180',
    );
    expect(allowedParentOrigin('http://localhost:5180', 'http://localhost:5173', false)).toBeNull();
  });

  it('refuses any other origin and a missing one', () => {
    expect(allowedParentOrigin('https://evil.test', 'https://app.x.dev', true)).toBeNull();
    expect(allowedParentOrigin(null, 'https://app.x.dev', true)).toBeNull();
  });
});
