import request from 'supertest';
import { FixedClock } from '../src/lib/clock';
import type { MailMessage } from '../src/lib/mailer';
import {
  createPasswordTokenService,
  RESET_MAIL_COOLDOWN_MS,
} from '../src/modules/password-tokens/password-tokens.service';
import { buildTestApp } from './helpers/app';
import { bearerFor } from './helpers/auth';
import { createOrg, getOwnerTestDb, getTestDb, TEST_ORG_ID, truncateAll } from './helpers/db';
import { testEnv } from './helpers/env';
import { createUser, DEFAULT_PASSWORD } from './helpers/factories';
import { deliverQueuedMail, lastTo } from './helpers/mailer';

const db = getTestDb();
const owner = getOwnerTestDb();
const clock = new FixedClock('2026-12-02T09:00:00.000Z');
const { app } = buildTestApp({ clock });
const NEW_PASSWORD = 'Brand-New-Pass-1!';
const TOKEN_RE = /\/(?:reset-password|set-password)\?token=([0-9a-f-]{36}\.[A-Za-z0-9_-]{43})/;
const WORKSPACE_LINE = 'Workspace: Test Organisation — http://localhost:5173/w/test-org';

beforeEach(async () => {
  await truncateAll();
});

/** Delivers the queued mail and returns the last message to email. */
async function delivered(email: string): Promise<MailMessage> {
  const mail = lastTo(await deliverQueuedMail(clock), email);
  if (!mail) throw new Error(`no mail delivered to ${email}`);
  return mail;
}

async function tokenFrom(email: string): Promise<string> {
  const match = TOKEN_RE.exec((await delivered(email)).text);
  if (!match?.[1]) throw new Error(`no token mailed to ${email}`);
  return match[1];
}

function forgot(email: string): request.Test {
  return request(app).post('/api/v1/auth/forgot-password').send({ workspace: 'test-org', email });
}

function reset(token: string, newPassword = NEW_PASSWORD): request.Test {
  return request(app).post('/api/v1/auth/reset-password').send({ token, newPassword });
}

describe('POST /api/v1/auth/forgot-password', () => {
  it('emails a reset link to an active user', async () => {
    await createUser(db, { email: 'jane@staffhub.test' });
    await forgot('Jane@staffhub.test ').expect(202);
    const mail = await delivered('jane@staffhub.test');
    expect(mail).toMatchObject({ subject: 'Reset your StaffHub password' });
    expect(mail.text).toMatch(
      /http:\/\/localhost:5173\/reset-password\?token=[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}/,
    );
  });

  it('names the workspace and links to its sign-in page', async () => {
    await createUser(db, { email: 'jane@staffhub.test' });
    await forgot('jane@staffhub.test').expect(202);
    expect((await delivered('jane@staffhub.test')).text).toContain(WORKSPACE_LINE);
  });

  it.each(['unknown', 'inactive', 'demo', 'active'])(
    'gives an identical 202 {} response for a %s account',
    async (kind) => {
      if (kind === 'inactive') await createUser(db, { email: 'x@staffhub.test', isActive: false });
      if (kind === 'demo')
        await createUser(db, { email: 'x@staffhub.test', isDemoProtected: true });
      if (kind === 'active') await createUser(db, { email: 'x@staffhub.test' });
      const res = await forgot('x@staffhub.test');
      expect(res.status).toBe(202);
      expect(res.text).toBe('{}');
      expect(await deliverQueuedMail(clock)).toHaveLength(kind === 'active' ? 1 : 0);
    },
  );

  it('forgot-password sends at most one reset mail per account per 5 minutes and always answers 202', async () => {
    const { user } = await createUser(db, { email: 'jane@staffhub.test' });
    const { user: admin } = await createUser(db, { email: 'boss@staffhub.test', role: 'admin' });
    const answer = async () => {
      const res = await forgot(user.email);
      expect(res.status).toBe(202);
      expect(res.text).toBe('{}');
    };

    await answer();
    const first = await tokenFrom(user.email);

    // Inside the cooldown: same answer, no new token and no mail; the first link still works.
    clock.advance(RESET_MAIL_COOLDOWN_MS - 1);
    await answer();
    expect(await deliverQueuedMail(clock)).toEqual([]);
    const { rows } = await owner.query<{ count: string }>(
      `select count(*) from password_tokens where user_id = $1 and purpose = 'reset'`,
      [user.id],
    );
    expect(rows[0]?.count).toBe('1');
    await request(app).get(`/api/v1/auth/password-tokens/${first}`).expect(200);

    // An admin-initiated reset is not throttled.
    const adminReset = () =>
      request(app)
        .post(`/api/v1/admin/users/${user.id}/reset-password`)
        .set(bearerFor(admin, clock.now()))
        .expect(202);
    await adminReset();
    await adminReset();
    expect(await deliverQueuedMail(clock)).toHaveLength(2);

    // Five minutes after the newest reset token, a request goes through again.
    clock.advance(RESET_MAIL_COOLDOWN_MS - 1);
    await answer();
    expect(await deliverQueuedMail(clock)).toEqual([]);
    clock.advance(1);
    await answer();
    expect(await deliverQueuedMail(clock)).toHaveLength(1);
  });

  it('forgot-password needs a workspace', async () => {
    const res = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'jane@staffhub.test' })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it('the emailed link token starts with the org id', async () => {
    await createUser(db, { email: 'jane@staffhub.test' });
    await forgot('jane@staffhub.test').expect(202);
    expect(await tokenFrom('jane@staffhub.test')).toMatch(
      /^00000000-0000-4000-8000-000000000001\.[A-Za-z0-9_-]{43}$/,
    );
  });

  it.each(['nowhere', 'paused-org', 'limbo-org'])(
    'is silent (202, no mail) for the %s workspace',
    async (workspace) => {
      await createOrg({ slug: 'paused-org', status: 'suspended' });
      await createOrg({ slug: 'limbo-org', status: 'pending_verification' });
      await createUser(db, { email: 'jane@staffhub.test' });
      const res = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({ workspace, email: 'jane@staffhub.test' });
      expect(res.status).toBe(202);
      expect(res.text).toBe('{}');
      expect(await deliverQueuedMail(clock)).toEqual([]);
    },
  );

  it('a password token with an edited org prefix is PASSWORD_TOKEN_INVALID', async () => {
    await createUser(db, { email: 'jane@staffhub.test' });
    await forgot('jane@staffhub.test').expect(202);
    const secretPart = (await tokenFrom('jane@staffhub.test')).split('.')[1];
    const other = await createOrg({ slug: 'other-org' });
    const forged = `${other.id}.${secretPart}`;
    const res = await reset(forged).expect(400);
    expect(res.body.code).toBe('PASSWORD_TOKEN_INVALID');
    const info = await request(app).get(`/api/v1/auth/password-tokens/${forged}`).expect(400);
    expect(info.body.code).toBe('PASSWORD_TOKEN_INVALID');
  });

  it('a token with a non-RFC uuid prefix is PASSWORD_TOKEN_INVALID, not a 500', async () => {
    const forged = `aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.${'a'.repeat(43)}`;
    const info = await request(app).get(`/api/v1/auth/password-tokens/${forged}`).expect(400);
    expect(info.body.code).toBe('PASSWORD_TOKEN_INVALID');
    const res = await reset(forged).expect(400);
    expect(res.body.code).toBe('PASSWORD_TOKEN_INVALID');
  });

  it('rejects a malformed email with VALIDATION_FAILED', async () => {
    const res = await forgot('nope').expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });
});

describe('POST /api/v1/auth/reset-password', () => {
  it('sets the password, ends all sessions, and the link stops working', async () => {
    const { user } = await createUser(db, { email: 'jane@staffhub.test' });
    const login = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Client-Type', 'mobile')
      .send({ workspace: 'test-org', email: user.email, password: DEFAULT_PASSWORD })
      .expect(200);
    await forgot(user.email).expect(202);
    const token = await tokenFrom(user.email);

    await reset(token).expect(204);

    await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: 'test-org', email: user.email, password: NEW_PASSWORD })
      .expect(200);
    await request(app)
      .post('/api/v1/auth/login')
      .send({ workspace: 'test-org', email: user.email, password: DEFAULT_PASSWORD })
      .expect(401);
    const refresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client-Type', 'mobile')
      .send({ refreshToken: login.body.refreshToken })
      .expect(401);
    expect(refresh.body.code).toBe('REFRESH_INVALID');

    const reuse = await reset(token).expect(400);
    expect(reuse.body.code).toBe('PASSWORD_TOKEN_INVALID');

    const audit = await owner.query(
      `select actor_id, entity_id, host(ip) as ip from audit_log where action = 'auth.password_reset'`,
    );
    expect(audit.rows).toEqual([{ actor_id: user.id, entity_id: user.id, ip: expect.any(String) }]);
  });

  it('expires a reset link after 1 hour', async () => {
    const { user } = await createUser(db, { email: 'jane@staffhub.test' });
    await forgot(user.email);
    const token = await tokenFrom(user.email);
    clock.advance(3_600_001);
    const res = await reset(token).expect(400);
    expect(res.body.code).toBe('PASSWORD_TOKEN_INVALID');
  });

  it('a new link invalidates the previous one', async () => {
    const { user } = await createUser(db, { email: 'jane@staffhub.test' });
    await forgot(user.email);
    const first = await tokenFrom(user.email);
    clock.advance(RESET_MAIL_COOLDOWN_MS);
    await forgot(user.email);
    const second = await tokenFrom(user.email);
    expect(second).not.toBe(first);
    await reset(first).expect(400);
    await reset(second).expect(204);
  });

  it('rejects a short password with VALIDATION_FAILED', async () => {
    const res = await reset('a'.repeat(43), 'short').expect(400);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it('answers a garbage token with PASSWORD_TOKEN_INVALID', async () => {
    const res = await reset('not-a-real-token').expect(400);
    expect(res.body.code).toBe('PASSWORD_TOKEN_INVALID');
  });

  it('refuses a demo-protected account with DEMO_PROTECTED', async () => {
    const { user } = await createUser(db, { email: 'demo@staffhub.test' });
    await forgot(user.email);
    const token = await tokenFrom(user.email);
    await owner.query('update users set is_demo_protected = true where id = $1', [user.id]);
    const res = await reset(token).expect(403);
    expect(res.body.code).toBe('DEMO_PROTECTED');
  });

  it('does not accept a link for an account deactivated after issue', async () => {
    const { user } = await createUser(db, { email: 'gone@staffhub.test' });
    await forgot(user.email);
    const token = await tokenFrom(user.email);
    await owner.query('update users set is_active = false where id = $1', [user.id]);
    const res = await reset(token).expect(400);
    expect(res.body.code).toBe('PASSWORD_TOKEN_INVALID');
  });
});

describe('invite tokens', () => {
  async function inviteFor(
    email: string,
    env = testEnv,
  ): Promise<{ token: string; userId: string; mail: MailMessage }> {
    const { user } = await createUser(db, { email, fullName: 'Ada Lovelace' });
    const svc = createPasswordTokenService({ db, clock, env });
    await db
      .forOrg(TEST_ORG_ID)
      .withTransaction((tx) => svc.issue(tx, TEST_ORG_ID, user, 'invite'));
    const mail = await delivered(email);
    const token = TOKEN_RE.exec(mail.text)?.[1];
    if (!token) throw new Error(`no token mailed to ${email}`);
    return { token, userId: user.id, mail };
  }

  it('is mailed with the invite subject and set-password link, then accepted', async () => {
    const { token, userId, mail } = await inviteFor('ada@staffhub.test');
    expect(mail).toMatchObject({ subject: "You're invited to StaffHub" });
    expect(mail.text).toContain(`http://localhost:5173/set-password?token=${token}`);
    expect(mail.text).toContain(WORKSPACE_LINE);
    await reset(token).expect(204);
    const audit = await owner.query(
      `select actor_id from audit_log where action = 'auth.invite_accepted'`,
    );
    expect(audit.rows).toEqual([{ actor_id: userId }]);
  });

  it('builds the workspace link without a doubled slash when APP_WEB_URL ends in one', async () => {
    const { mail } = await inviteFor('ada@staffhub.test', {
      ...testEnv,
      APP_WEB_URL: 'https://intranet.example/',
    });
    const text = mail.text;
    expect(text).toContain('Workspace: Test Organisation — https://intranet.example/w/test-org');
    expect(text).toContain('https://intranet.example/set-password?token=');
  });

  it('a reset request does not invalidate an outstanding invite', async () => {
    const { token } = await inviteFor('ada@staffhub.test');
    await forgot('ada@staffhub.test');
    await reset(token).expect(204);
  });
});

describe('GET /api/v1/auth/password-tokens/:token', () => {
  it('returns purpose, email, full name and workspace for a valid token and 400 otherwise', async () => {
    await createUser(db, { email: 'jane@staffhub.test', fullName: 'Jane Doe' });
    await forgot('jane@staffhub.test');
    const token = await tokenFrom('jane@staffhub.test');
    const ok = await request(app).get(`/api/v1/auth/password-tokens/${token}`).expect(200);
    expect(ok.body).toEqual({
      purpose: 'reset',
      email: 'jane@staffhub.test',
      fullName: 'Jane Doe',
      workspace: { slug: 'test-org', name: 'Test Organisation' },
    });

    const bad = await request(app).get('/api/v1/auth/password-tokens/nope').expect(400);
    expect(bad.body.code).toBe('PASSWORD_TOKEN_INVALID');
    const long = await request(app)
      .get(`/api/v1/auth/password-tokens/${'a'.repeat(500)}`)
      .expect(400);
    expect(long.body.code).toBe('PASSWORD_TOKEN_INVALID');

    await reset(token).expect(204);
    await request(app).get(`/api/v1/auth/password-tokens/${token}`).expect(400);
  });
});
