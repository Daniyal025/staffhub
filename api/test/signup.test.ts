import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { FixedClock } from '../src/lib/clock';
import { createLogger } from '../src/lib/logger';
import type { MailMessage } from '../src/lib/mailer';
import { createAuthService } from '../src/modules/auth/auth.service';
import { createPasswordTokenService } from '../src/modules/password-tokens/password-tokens.service';
import {
  activateOrganization,
  insertPendingOrganization,
} from '../src/platform/organizations.repository';
import { createSignupService } from '../src/platform/signup/signup.service';
import { buildTestApp } from './helpers/app';
import { getPlatformTestDb, getTestDb, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';
import { createUser } from './helpers/factories';
import { deliverQueuedMail, lastTo, TEST_NOW } from './helpers/mailer';
import { createTestStorage } from './helpers/storage';

const db = getTestDb();
const platform = getPlatformTestDb();
/** Most tests sign up many times from one address, so they get a generous per-IP allowance. */
const env = { ...testEnv, SIGNUP_IP_LIMIT_PER_DAY: 1000 };
const HOUR_MS = 3_600_000;

const BODY = {
  organizationName: "St Mary's Hospital",
  workspace: 'st-marys',
  template: 'healthcare',
  fullName: 'Amina Khan',
  email: 'amina@stmarys.test',
  password: 'Correct-Horse-1',
  turnstileToken: 'pass',
};

// The spec's §8 Healthcare departments.
const HEALTHCARE_DEPARTMENTS = [
  'Emergency',
  'Nursing',
  'Radiology',
  'Pharmacy',
  'Laboratory',
  'Administration',
  'HR',
  'IT',
];

const VERIFY_LINK =
  /http:\/\/localhost:5173\/verify-email\?token=([0-9a-f-]{36}\.[A-Za-z0-9_-]{43})/;

let clock: FixedClock;
let app: Express;

beforeEach(async () => {
  await truncateAll();
  clock = new FixedClock(TEST_NOW);
  ({ app } = buildTestApp({ env, clock }));
});

const signup = (overrides: Record<string, unknown> = {}, on: Express = app): request.Test =>
  request(on)
    .post('/api/v1/signup')
    .send({ ...BODY, ...overrides });

/** Verifies with the password chosen at sign-up unless told otherwise. */
const verify = (token: string, password: string = BODY.password): request.Test =>
  request(app).post('/api/v1/signup/verify').send({ token, password });

const resend = (overrides: Record<string, unknown> = {}): request.Test =>
  request(app)
    .post('/api/v1/signup/resend')
    .send({ workspace: BODY.workspace, email: BODY.email, turnstileToken: 'pass', ...overrides });

async function orgStatus(slug: string): Promise<string | undefined> {
  return (await orgBySlug(slug))?.status;
}

async function verifyTokenCount(email: string): Promise<{ total: number; open: number }> {
  const { rows } = await platform.query<{ total: number; open: number }>(
    `select count(*)::int as total, count(*) filter (where t.used_at is null)::int as open
       from password_tokens t join users u on u.id = t.user_id
      where u.email = $1 and t.purpose = 'verify_email'`,
    [email],
  );
  return rows[0] ?? { total: 0, open: 0 };
}

async function orgBySlug(
  slug: string,
): Promise<{ id: string; name: string; status: string; template: string } | undefined> {
  const { rows } = await platform.query<{
    id: string;
    name: string;
    status: string;
    template: string;
  }>('select id, name, status, template from organizations where slug = $1', [slug]);
  return rows[0];
}

async function countOrgs(slug: string): Promise<number> {
  const { rows } = await platform.query<{ n: number }>(
    'select count(*)::int as n from organizations where slug = $1',
    [slug],
  );
  return rows[0]?.n ?? 0;
}

function tokenIn(mail: MailMessage | undefined): string {
  const match = VERIFY_LINK.exec(mail?.text ?? '');
  if (!match?.[1]) throw new Error('no verification link in the mail');
  return match[1];
}

/** Signs up with BODY and returns the mailed verification token. */
async function signUpAndGetToken(): Promise<string> {
  await signup().expect(202);
  return tokenIn(lastTo(await deliverQueuedMail(clock), BODY.email));
}

function code(res: request.Response): string | undefined {
  return (res.body as { code?: string }).code;
}

describe('POST /api/v1/signup', () => {
  it("sign-up creates a pending workspace, its owner, the template's departments and one queued verification mail", async () => {
    const res = await signup().expect(202);
    expect(res.body).toEqual({ workspace: 'st-marys' });
    expect(res.headers['set-cookie']).toBeUndefined();

    const org = await orgBySlug('st-marys');
    expect(org).toMatchObject({
      name: "St Mary's Hospital",
      status: 'pending_verification',
      template: 'healthcare',
    });
    const orgId = org?.id ?? '';

    const { rows: departments } = await platform.query<{ name: string }>(
      'select name from departments where org_id = $1',
      [orgId],
    );
    expect(departments.map((d) => d.name).sort()).toEqual([...HEALTHCARE_DEPARTMENTS].sort());

    const { rows: users } = await platform.query(
      'select email::text, full_name, role, is_active from users where org_id = $1',
      [orgId],
    );
    expect(users).toEqual([
      { email: BODY.email, full_name: 'Amina Khan', role: 'owner', is_active: true },
    ]);

    const { rows: audit } = await platform.query<{ action: string }>(
      'select action from audit_log where org_id = $1',
      [orgId],
    );
    expect(audit.map((a) => a.action)).toEqual(['organization.created']);

    const mail = await deliverQueuedMail(clock);
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ to: BODY.email, subject: 'Confirm your StaffHub workspace' });
    expect(mail[0]?.text).toContain(`http://localhost:5173/verify-email?token=${orgId}.`);
    expect(mail[0]?.text).toContain("St Mary's Hospital");
    // The link alone does not open the workspace: the reader is told to have the password ready.
    expect(mail[0]?.text).toContain('the password you chose');
  });

  it('a healthcare workspace starts with its five leave types, Unpaid untracked and unpaid', async () => {
    await signup().expect(202);
    const org = await orgBySlug('st-marys');
    const { rows } = await platform.query<{
      name: string;
      default_days: string;
      tracks_balance: boolean;
      is_paid: boolean;
      colour: string;
    }>(
      `select name, default_days::text, tracks_balance, is_paid, colour
         from leave_types where org_id = $1 order by name`,
      [org?.id ?? ''],
    );
    expect(rows).toEqual([
      {
        name: 'Annual',
        default_days: '20.0',
        tracks_balance: true,
        is_paid: true,
        colour: '#2563EB',
      },
      {
        name: 'Casual',
        default_days: '5.0',
        tracks_balance: true,
        is_paid: true,
        colour: '#16A34A',
      },
      {
        name: 'Sick',
        default_days: '10.0',
        tracks_balance: true,
        is_paid: true,
        colour: '#DC2626',
      },
      {
        name: 'Study',
        default_days: '5.0',
        tracks_balance: true,
        is_paid: true,
        colour: '#9333EA',
      },
      {
        name: 'Unpaid',
        default_days: '0.0',
        tracks_balance: false,
        is_paid: false,
        colour: '#6B7280',
      },
    ]);
  });

  it('a healthcare workspace starts with its five helpdesk categories in template order', async () => {
    await signup().expect(202);
    const org = await orgBySlug('st-marys');
    const { rows } = await platform.query<{ name: string; position: number; is_active: boolean }>(
      `select name, position, is_active from ticket_categories where org_id = $1 order by position`,
      [org?.id ?? ''],
    );
    expect(rows).toEqual([
      { name: 'IT', position: 0, is_active: true },
      { name: 'HR', position: 1, is_active: true },
      { name: 'Facilities', position: 2, is_active: true },
      { name: 'Biomedical equipment', position: 3, is_active: true },
      { name: 'Finance', position: 4, is_active: true },
    ]);
  });

  it('the owner cannot sign in before verifying', async () => {
    await signup().expect(202);
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: BODY.workspace, email: BODY.email, password: BODY.password })
      .expect(404);
    expect(code(res)).toBe('WORKSPACE_NOT_FOUND');
  });

  it('two concurrent sign-ups for the same workspace create exactly one organisation; the other answers 409 WORKSPACE_TAKEN', async () => {
    const outcomes = await Promise.allSettled([
      signup({ email: 'first@race.test' }).then((res) => res),
      signup({ email: 'second@race.test' }).then((res) => res),
    ]);
    const responses = outcomes.map((outcome) => {
      if (outcome.status === 'rejected') throw outcome.reason;
      return outcome.value;
    });
    expect(responses.map((res) => res.status).sort()).toEqual([202, 409]);
    const loser = responses.find((res) => res.status === 409);
    expect(loser && code(loser)).toBe('WORKSPACE_TAKEN');

    expect(await countOrgs('st-marys')).toBe(1);
    const { rows } = await platform.query<{ n: number }>(
      `select count(*)::int as n from users where email in ('first@race.test', 'second@race.test')`,
    );
    expect(rows[0]?.n).toBe(1);
  });

  it('a reserved, demo- or taken name is refused', async () => {
    for (const workspace of ['admin', 'ADMIN', 'demo-acme']) {
      const res = await signup({ workspace }).expect(422);
      expect(code(res)).toBe('WORKSPACE_RESERVED');
    }
    const taken = await signup({ workspace: 'test-org' }).expect(409);
    expect(code(taken)).toBe('WORKSPACE_TAKEN');

    const { rows } = await platform.query<{ n: number }>(
      'select count(*)::int as n from organizations',
    );
    expect(rows[0]?.n).toBe(1);
    expect(await deliverQueuedMail(clock)).toEqual([]);
  });

  it('a second sign-up with the same email while one is pending answers 409 SIGNUP_PENDING', async () => {
    const token = await signUpAndGetToken();
    const res = await signup({ workspace: 'other-place', email: 'AMINA@stmarys.test' }).expect(409);
    expect(code(res)).toBe('SIGNUP_PENDING');
    // Someone else may have started that sign-up, so the copy never sends the reader to its link.
    const detail = (res.body as { detail?: string }).detail ?? '';
    expect(detail).not.toMatch(/inbox|link|click/i);
    expect(detail).toMatch(/different email|try again later/i);
    expect(await countOrgs('other-place')).toBe(0);

    // Once the first workspace is verified, the address may start another.
    await verify(token).expect(200);
    await signup({ workspace: 'other-place' }).expect(202);
  });

  it('the fourth sign-up from one IP in a day answers 429 RATE_LIMITED', async () => {
    const { app: limited } = buildTestApp({ clock });
    for (const n of [1, 2, 3]) {
      await signup(
        { workspace: `place-${String(n)}`, email: `owner${String(n)}@x.test` },
        limited,
      ).expect(202);
    }
    const res = await signup({ workspace: 'place-4', email: 'owner4@x.test' }, limited).expect(429);
    expect(code(res)).toBe('RATE_LIMITED');
    expect(await countOrgs('place-4')).toBe(0);
  });

  it('a failed bot check answers 403 BOT_CHECK_FAILED and creates nothing', async () => {
    const res = await signup({ turnstileToken: 'nope' }).expect(403);
    expect(code(res)).toBe('BOT_CHECK_FAILED');
    // The bot check runs before validation, so an invalid body with a bad token is still 403.
    const invalid = await signup({ turnstileToken: 'nope', workspace: 'x' }).expect(403);
    expect(code(invalid)).toBe('BOT_CHECK_FAILED');

    expect(await countOrgs('st-marys')).toBe(0);
    const { rows } = await platform.query<{ n: number }>(
      'select count(*)::int as n from users where email = $1',
      [BODY.email],
    );
    expect(rows[0]?.n).toBe(0);
    expect(await deliverQueuedMail(clock)).toEqual([]);
  });

  it('validates the body after the bot check', async () => {
    const res = await signup({
      organizationName: 'A',
      template: 'shop',
      password: 'short',
      email: 'nope',
    }).expect(400);
    expect(code(res)).toBe('VALIDATION_FAILED');
    const paths = (res.body as { errors: { path: string }[] }).errors.map((e) => e.path);
    expect(paths.sort()).toEqual(['email', 'organizationName', 'password', 'template']);
  });

  it('if anything after the organisation insert fails, the organisation is removed', async () => {
    const passwordTokens = createPasswordTokenService({ db, clock, env });
    const service = createSignupService({
      db,
      platform,
      clock,
      logger: createLogger(env),
      env,
      auth: createAuthService({ db, clock, env, storage: createTestStorage() }),
      passwordTokens: {
        ...passwordTokens,
        issue: () => Promise.reject(new Error('token step failed')),
      },
    });
    const { turnstileToken: _unused, ...input } = BODY;
    await expect(
      service.signup({ ...input, template: 'healthcare' }, { ip: null }),
    ).rejects.toThrow('token step failed');

    expect(await countOrgs('st-marys')).toBe(0);
    const { rows } = await platform.query<{ n: number }>(
      'select count(*)::int as n from users where email = $1',
      [BODY.email],
    );
    expect(rows[0]?.n).toBe(0);
    // The slug is free again, and the address is not held as pending.
    await signup().expect(202);
  });
});

describe('POST /api/v1/signup/verify', () => {
  it('verifying activates the workspace and signs the owner in', async () => {
    const token = await signUpAndGetToken();
    const orgId = (await orgBySlug('st-marys'))?.id;

    const res = await verify(token).expect(200);
    const body = res.body as {
      user: { email: string; role: string };
      accessToken: string;
      accessTokenExpiresAt: string;
      refreshToken?: string;
    };
    expect(body.user).toMatchObject({ email: BODY.email, role: 'owner' });
    expect(body.refreshToken).toBeUndefined();
    const claims = jwt.decode(body.accessToken) as { org: string; role: string };
    expect(claims).toMatchObject({ org: orgId, role: 'owner' });

    const cookies = (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
    const cookie = cookies.find((c) => c.startsWith('staffhub_rt=')) ?? '';
    expect(cookie).toMatch(new RegExp(`^staffhub_rt=${orgId ?? ''}\\.[A-Za-z0-9_-]{43};`));
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);

    expect((await orgBySlug('st-marys'))?.status).toBe('active');
    const org = await request(app)
      .get('/api/v1/organization')
      .set('Authorization', `Bearer ${body.accessToken}`)
      .expect(200);
    expect(org.body).toMatchObject({ slug: 'st-marys', name: "St Mary's Hospital" });

    const { rows: audit } = await platform.query<{ action: string; entity_id: string }>(
      `select action, entity_id from audit_log where org_id = $1 and action = 'organization.verified'`,
      [orgId],
    );
    expect(audit).toEqual([{ action: 'organization.verified', entity_id: orgId }]);

    // The owner can now sign in with the password chosen at sign-up.
    await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: BODY.workspace, email: BODY.email, password: BODY.password })
      .expect(200);
  });

  it('a second click answers 400 VERIFICATION_TOKEN_INVALID', async () => {
    const token = await signUpAndGetToken();
    await verify(token).expect(200);
    const res = await verify(token).expect(400);
    expect(code(res)).toBe('VERIFICATION_TOKEN_INVALID');
  });

  it('a workspace already active with an unused verification token still verifies', async () => {
    const token = await signUpAndGetToken();
    const orgId = (await orgBySlug('st-marys'))?.id ?? '';
    // As if a crash came between activation and sign-in.
    expect(await activateOrganization(platform, orgId)).toBe(true);
    expect(await activateOrganization(platform, orgId)).toBe(false);

    const res = await verify(token).expect(200);
    expect(
      (jwt.decode((res.body as { accessToken: string }).accessToken) as { org: string }).org,
    ).toBe(orgId);
    expect(code(await verify(token).expect(400))).toBe('VERIFICATION_TOKEN_INVALID');
  });

  it('an expired, edited, reset-purpose or unknown token answers 400 VERIFICATION_TOKEN_INVALID', async () => {
    const token = await signUpAndGetToken();

    const last = token.at(-1) === 'A' ? 'B' : 'A';
    const edited = `${token.slice(0, -1)}${last}`;
    const unknownOrg = `${randomUUID()}.${'a'.repeat(43)}`;

    // A reset token for a user of another, active workspace.
    const { user } = await createUser(db, { email: 'jane@staffhub.test' });
    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ workspace: 'test-org', email: user.email })
      .expect(202);
    const resetMail = lastTo(await deliverQueuedMail(clock), user.email);
    const resetToken = /reset-password\?token=([0-9a-f-]{36}\.[A-Za-z0-9_-]{43})/.exec(
      resetMail?.text ?? '',
    )?.[1];
    expect(resetToken).toBeDefined();

    for (const bad of [edited, unknownOrg, resetToken ?? '', 'not-a-token', `${token}x`]) {
      const res = await verify(bad).expect(400);
      expect(code(res)).toBe('VERIFICATION_TOKEN_INVALID');
    }

    clock.advance(24 * HOUR_MS);
    const expired = await verify(token).expect(400);
    expect(code(expired)).toBe('VERIFICATION_TOKEN_INVALID');
    expect((await orgBySlug('st-marys'))?.status).toBe('pending_verification');
  });

  it('the right link with the wrong password answers 400, opens nothing and leaves the link usable', async () => {
    // A stranger who signed up with someone else's address chose the password; the link alone
    // must not open that workspace for whoever reads the mail.
    const token = await signUpAndGetToken();

    for (const wrong of ['Wrong-Horse-1', BODY.password.toLowerCase(), `${BODY.password} `]) {
      const res = await verify(token, wrong).expect(400);
      expect(code(res)).toBe('VERIFICATION_TOKEN_INVALID');
      expect(res.headers['set-cookie']).toBeUndefined();
    }
    expect(await orgStatus('st-marys')).toBe('pending_verification');
    expect(await verifyTokenCount(BODY.email)).toEqual({ total: 1, open: 1 });
    const { rows: audit } = await platform.query<{ action: string }>(
      `select action from audit_log where action = 'organization.verified'`,
    );
    expect(audit).toEqual([]);

    // The person who chose the password still verifies with the same link.
    await verify(token).expect(200);
    expect(await orgStatus('st-marys')).toBe('active');
  });

  it('verify requires the password in the body', async () => {
    const token = await signUpAndGetToken();
    for (const body of [{ token }, { token, password: '' }, { token, password: 'x'.repeat(129) }]) {
      const res = await request(app).post('/api/v1/signup/verify').send(body).expect(400);
      expect(code(res)).toBe('VALIDATION_FAILED');
    }
    expect(await orgStatus('st-marys')).toBe('pending_verification');
    await verify(token).expect(200);
  });

  it('a verify_email token is refused by GET /auth/password-tokens/{token}', async () => {
    const token = await signUpAndGetToken();
    const inspect = await request(app)
      .get(`/api/v1/auth/password-tokens/${encodeURIComponent(token)}`)
      .expect(400);
    expect(code(inspect)).toBe('PASSWORD_TOKEN_INVALID');
    const complete = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token, newPassword: 'Another-Pass-99' })
      .expect(400);
    expect(code(complete)).toBe('PASSWORD_TOKEN_INVALID');

    // Neither call spent the link.
    await verify(token).expect(200);
  });
});

describe('POST /api/v1/signup/resend', () => {
  it('resend queues a new link at most once per 5 minutes, invalidates the old link, and always answers 202', async () => {
    const first = await signUpAndGetToken();

    clock.advance(4 * 60_000);
    const early = await resend().expect(202);
    expect(early.body).toEqual({});
    expect(await deliverQueuedMail(clock)).toEqual([]);

    clock.advance(2 * 60_000);
    await resend({ email: 'Amina@StMarys.test', workspace: 'ST-MARYS' }).expect(202);
    const mail = await deliverQueuedMail(clock);
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ to: BODY.email, subject: 'Confirm your StaffHub workspace' });
    const second = tokenIn(mail[0]);
    expect(second).not.toBe(first);

    // Unknown workspaces and addresses, and active workspaces, answer 202 and queue nothing.
    clock.advance(10 * 60_000);
    const { user } = await createUser(db, { email: 'jane@staffhub.test' });
    await resend({ workspace: 'no-such-place' }).expect(202);
    await resend({ email: 'stranger@stmarys.test' }).expect(202);
    await resend({ workspace: 'test-org', email: user.email }).expect(202);
    expect(await deliverQueuedMail(clock)).toEqual([]);

    expect(code(await verify(first).expect(400))).toBe('VERIFICATION_TOKEN_INVALID');
    await verify(second).expect(200);

    // A verified workspace gets no more links.
    clock.advance(10 * 60_000);
    await resend().expect(202);
    expect(await deliverQueuedMail(clock)).toEqual([]);
  });

  it('a pending workspace gets at most 5 verification mails in total, the first included', async () => {
    const tokens = [await signUpAndGetToken()];
    for (let n = 2; n <= 5; n++) {
      clock.advance(6 * 60_000);
      await resend().expect(202);
      tokens.push(tokenIn(lastTo(await deliverQueuedMail(clock), BODY.email)));
    }
    expect(new Set(tokens).size).toBe(5);
    expect(await verifyTokenCount(BODY.email)).toEqual({ total: 5, open: 1 });

    // The sixth answers exactly like the others and queues nothing, now or later.
    for (const minutes of [6, 60, 24 * 60]) {
      clock.advance(minutes * 60_000);
      const res = await resend().expect(202);
      expect(res.body).toEqual({});
      expect(await deliverQueuedMail(clock)).toEqual([]);
    }
    expect(await verifyTokenCount(BODY.email)).toEqual({ total: 5, open: 1 });
  });

  it('the newest link still verifies once the resend cap is reached', async () => {
    await signUpAndGetToken();
    let newest = '';
    for (let n = 2; n <= 6; n++) {
      clock.advance(6 * 60_000);
      await resend().expect(202);
      const mail = lastTo(await deliverQueuedMail(clock), BODY.email);
      if (mail) newest = tokenIn(mail);
    }
    await verify(newest).expect(200);
  });

  it('resend checks the Turnstile token before anything else and answers 403 BOT_CHECK_FAILED', async () => {
    await signUpAndGetToken();
    clock.advance(6 * 60_000);
    for (const overrides of [
      { turnstileToken: 'nope' },
      { turnstileToken: undefined },
      { turnstileToken: '' },
      // Before validation: an invalid body with a bad token is still 403.
      { turnstileToken: 'nope', email: 'not-an-email' },
    ]) {
      const res = await resend(overrides).expect(403);
      expect(code(res)).toBe('BOT_CHECK_FAILED');
    }
    expect(await deliverQueuedMail(clock)).toEqual([]);
    expect(await verifyTokenCount(BODY.email)).toEqual({ total: 1, open: 1 });

    // With a passing token the same request queues a link.
    await resend().expect(202);
    expect(await deliverQueuedMail(clock)).toHaveLength(1);
  });
});

describe('sign-up hardening', () => {
  it('a new sign-up replaces a pending workspace whose links have all expired', async () => {
    await signup().expect(202);
    const stale = await orgBySlug(BODY.workspace);
    clock.advance(25 * HOUR_MS);

    // The same owner may start again, and a stranger may take the name.
    await signup({ workspace: 'st-marys-2' }).expect(202);
    expect(await orgBySlug(BODY.workspace)).toBeUndefined();
    await signup({ email: 'someone@else.test' }).expect(202);
    const fresh = await orgBySlug(BODY.workspace);
    expect(fresh?.id).not.toBe(stale?.id);
    expect(fresh?.status).toBe('pending_verification');
  });

  it('a pending workspace with a live link still blocks', async () => {
    await signup().expect(202);
    clock.advance(23 * HOUR_MS);
    expect(code(await signup({ email: 'someone@else.test' }).expect(409))).toBe('WORKSPACE_TAKEN');
    expect(code(await signup({ workspace: 'elsewhere' }).expect(409))).toBe('SIGNUP_PENDING');
    expect(await countOrgs(BODY.workspace)).toBe(1);
  });

  it('a pending workspace still being created (no link issued yet) is never treated as stale', async () => {
    // What a racing sign-up sees between claiming the name and committing the owner and link.
    await insertPendingOrganization(platform, {
      slug: BODY.workspace,
      name: 'Half built',
      template: 'company',
    });
    clock.advance(25 * HOUR_MS);
    expect(code(await signup().expect(409))).toBe('WORKSPACE_TAKEN');
    expect((await orgBySlug(BODY.workspace))?.name).toBe('Half built');
  });

  it('names containing links are rejected', async () => {
    for (const name of ['Acme https://x.io', 'www.acme', 'acme.com Ltd']) {
      for (const field of ['organizationName', 'fullName']) {
        const res = await signup({ [field]: name }).expect(400);
        expect(code(res)).toBe('VALIDATION_FAILED');
        expect((res.body as { errors: { path: string }[] }).errors.map((e) => e.path)).toEqual([
          field,
        ]);
      }
    }
    await signup({ organizationName: "St. Mary's Hospital", fullName: 'Dr. J. Khan' }).expect(202);
  });

  it('failed sign-ups do not count against the per-IP limit', async () => {
    const { app: limited } = buildTestApp({ clock });
    for (const n of [1, 2, 3]) {
      const res = await signup({ workspace: 'test-org', email: `t${String(n)}@x.test` }, limited);
      expect(res.status).toBe(409);
    }
    await signup({}, limited).expect(202);
  });

  it('signup verify is rate limited per IP', async () => {
    const { app: limited } = buildTestApp({
      env: { ...env, LOGIN_IP_RATE_LIMIT_PER_MINUTE: 2 },
      clock,
    });
    const attempt = () =>
      request(limited)
        .post('/api/v1/signup/verify')
        .send({ token: `${randomUUID()}.${'a'.repeat(43)}`, password: 'whatever-1' });
    await attempt().expect(400);
    await attempt().expect(400);
    expect(code(await attempt().expect(429))).toBe('RATE_LIMITED');
  });
});
