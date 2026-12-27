# Runbook: production

What runs where, how to change it, and what to do when it breaks. Replace `<domain>`, `<app>` and the other names in angle brackets with your own.

| Part                                                        | Host                                       | Address                 |
| ----------------------------------------------------------- | ------------------------------------------ | ----------------------- |
| Web portal, phone demo, and the proxy in front of the API   | Cloudflare Worker with static assets       | `https://app.<domain>`  |
| API and its background jobs                                 | AWS, one `t3.micro` server, `us-east-1`    | `https://api-host.<domain>`, through a Cloudflare Tunnel |
| Database                                                    | Neon, Postgres 18, `aws-us-east-1`         | private                 |
| Uploaded files                                              | Cloudflare R2, one private bucket          | read through the API    |
| Outgoing mail                                               | Resend, over SMTP                          |                         |

People only ever use `https://app.<domain>`. The API refuses calls that did not come through the Worker, except `/health`.

## 1. Accounts and settings

Do these in order: each needs something from the one before. Turn on two-factor sign-in everywhere.

1. **Domain.** Register it, and note the renewal price.
2. **Cloudflare**
   - Add the domain, and point its name servers at Cloudflare.
   - R2: create one bucket. Leave public access off. Create an API token with _Object Read & Write_ on that bucket only.
   - Turnstile: create a widget for the hostname `app.<domain>`. Note the site key and the secret key.
   - API token for deploys: the _Edit Cloudflare Workers_ template, limited to this account and this domain.
   - SSL/TLS: mode _Full (strict)_, and _Always Use HTTPS_ on.
   - Billing: set a spending notification.
3. **Neon**
   - Create a project with Postgres 18 in `aws-us-east-1`.
   - Copy the **direct** connection string, not the pooled one. The app pools its own connections, and it sets a session value that a transaction pooler would mix up between workspaces.
   - Choose two random passwords for the roles `staffhub_app` and `staffhub_platform`. The deploy creates the roles.
4. **Resend**
   - Verify the domain with the SPF and DKIM records it gives you. Add DMARC: `_dmarc` TXT `v=DMARC1; p=none; rua=mailto:<your address>`.
   - Turn open tracking and click tracking off. Click tracking would rewrite sign-in links.
   - Create an API key with _Sending access_ for this domain only.
5. **Cloudflare Tunnel**: _Zero Trust → Networks → Tunnels_
   - Create a tunnel named `staffhub-api`, of type _Cloudflared_. Copy only the token out of the command it shows: the long text at the end.
   - Give it one public hostname: `api-host.<domain>`, service `http://api:4000`.
   - Leave _Bot Fight Mode_ off for the domain. It would challenge the Worker and the smoke checks.
6. **AWS**
   - Use the region **`us-east-1`** for everything: the database is there.
   - Note the day the account was opened, and look at _Billing → Credits_ for the balance and its last day. **A free plan closes the account after 6 months, or when the credits run out.** Put a reminder two weeks before that to choose _Upgrade plan_. Credits that are left still count, until 12 months after the account was opened.
   - Turn on two-factor sign-in for the root user.
   - _CloudFormation → Create stack → Upload a template file_: `deploy/aws/stack.yaml`. Name it `staffhub`, give your address for the budget alerts, and accept that it creates IAM roles. If it fails because a provider for `token.actions.githubusercontent.com` exists, delete the stack and create it again with that provider's ARN.
   - Its _Outputs_ tab has three values for GitHub.
   - _Systems Manager → Parameter Store_: create each setting in section 2.
   - It costs about $12 a month before credits: about $7.60 for the server, $3.65 for its internet address and $0.80 for its disk. Check the current prices before you start.
7. **GitHub**: repository _Settings → Environments → production_
   - Add yourself as a required reviewer, and allow only the `main` branch.
   - Add the variables and secrets in section 2.

## 2. Every setting

Make each secret on its own. Never reuse one, and keep a copy in a password manager:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Database URLs end in `?sslmode=verify-full`. The API refuses to start in production without it. Percent-encode special characters in a password.

### API settings, in AWS Parameter Store

Name each one `/staffhub/api/<NAME>`, for example `/staffhub/api/PRODUCT_NAME`. Choose _Standard_ and _SecureString_, with the default key. A change takes effect at the next release or restart (section 6).

| Variable                       | Value                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------ |
| `PRODUCT_NAME`                 | the public name                                                                                  |
| `DATABASE_URL`                 | `postgres://staffhub_app:<password>@<neon-host>/<database>?sslmode=verify-full`                    |
| `PLATFORM_DATABASE_URL`        | the same with `staffhub_platform` and its password                                               |
| `JWT_ACCESS_SECRET`            | secret                                                                                           |
| `OPERATOR_JWT_SECRET`          | secret                                                                                           |
| `FILES_SIGNING_SECRET`         | secret                                                                                           |
| `EDGE_PROXY_SECRET`            | secret, the same as in GitHub                                                                    |
| `TURNSTILE_SECRET_KEY`         | from Turnstile                                                                                   |
| `APP_WEB_URL`                  | `https://app.<domain>`                                                                           |
| `PUBLIC_API_URL`               | `https://app.<domain>`                                                                           |
| `CORS_ORIGINS`                 | empty: the portal and the phone demo share the API's origin, and the Android app sends no origin |
| `MAIL_FROM`                    | `<Name> <no-reply@<domain>>`                                                                     |
| `MAIL_SMTP_URL`                | `smtps://resend:<api-key>@smtp.resend.com:465`                                                   |
| `MAIL_IDEMPOTENCY_HEADER`      | `Resend-Idempotency-Key`                                                                         |
| `MAIL_DAILY_CAP_GLOBAL`        | `95`: 31 such days stay under 3,000 a month                                                      |
| `MAIL_DAILY_CAP_PER_WORKSPACE` | `40`                                                                                             |
| `MAIL_DAILY_RESERVE_PER_WORKSPACE` | `10`, so a workspace that invites many people can still reset passwords |
| `MAIL_DAILY_RESERVE`           | `30`, kept for sign-up and password mail                                                         |
| `STORAGE_DRIVER`               | `s3`                                                                                             |
| `S3_ENDPOINT`                  | `https://<account-id>.r2.cloudflarestorage.com`                                                  |
| `S3_REGION`                    | `auto`                                                                                           |
| `S3_BUCKET`                    | the bucket's name                                                                                |
| `S3_ACCESS_KEY_ID`             | from the R2 token                                                                                |
| `S3_SECRET_ACCESS_KEY`         | from the R2 token                                                                                |
| `SANDBOX_MAX_LIVE`             | `200`. One demo workspace takes about 345 KB, so 200 take about 70 MB                            |
| `TUNNEL_TOKEN`                 | from the Cloudflare Tunnel. Only the tunnel gets it, not the API                                 |

The image sets `NODE_ENV`. Leave `PORT` out: the tunnel expects 4000. Every other variable keeps its default from `api/.env.example`.

**The owner's database URL is never put in Parameter Store.** A release refuses to run if it finds it. With it, anyone who broke into the API could turn off the wall between workspaces.

### GitHub environment `production`

| Kind     | Name                     | Value                                                                 |
| -------- | ------------------------ | --------------------------------------------------------------------- |
| Variable | `APP_DOMAIN`             | `app.<domain>`, with no `https://`                                    |
| Variable | `API_ORIGIN`             | `https://api-host.<domain>`                                           |
| Variable | `AWS_REGION`             | the stack output `Region`                                             |
| Variable | `AWS_DEPLOY_ROLE`        | the stack output `DeployRoleArn`                                      |
| Variable | `API_IMAGE`              | the stack output `ImageRepositoryUri`                                 |
| Variable | `CLOUDFLARE_ACCOUNT_ID`  | from the Cloudflare dashboard                                         |
| Variable | `PRODUCT_NAME`           | the public name                                                       |
| Variable | `CONTACT_EMAIL`          | the public contact address, shown on the privacy page                 |
| Variable | `TURNSTILE_SITE_KEY`     | from Turnstile; it is public                                          |
| Secret   | `MIGRATION_DATABASE_URL` | the owner's direct Neon URL. **Only this environment holds it**       |
| Secret   | `DATABASE_URL`           | the same as the API's: the deploy sets the roles' passwords from these |
| Secret   | `PLATFORM_DATABASE_URL`  | the same as the API's                                                 |
| Secret   | `CLOUDFLARE_API_TOKEN`   | the deploy token                                                      |
| Secret   | `EDGE_PROXY_SECRET`      | the same as the API's                                                 |

Only jobs in this environment can read its secrets, and each job waits for your approval. There is no AWS key: AWS trusts this environment directly, and lets it do two things only, push an image and run the release script.

## 3. Deploying

_Actions → Deploy → Run workflow_, on `main`, then approve it. One run at a time.

| Step that failed                 | What it leaves behind                                                                     | What to do                                                                                 |
| -------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Checks, settings, any build, or signing in to AWS | Nothing has changed                                                                       | Fix it and run again                                                                       |
| Update the database              | Migrations before the failing one are applied. Each is its own transaction. The old API runs on | Fix the migration in a new pull request, and deploy again                                  |
| Push the API image               | The new database with the old API, which must work together                               | Run again                                                                                  |
| Release the API image            | The old API, running again. The new one did not answer                                    | The step shows its last lines. A refused setting is named there. Fix it and run again      |
| Deploy the edge Worker           | The new API with the old portal                                                           | Run again                                                                                  |
| Smoke checks                     | Everything is deployed and something is wrong                                             | The failing line names it. Roll back if people are affected                                |

The API is away for about 10 seconds during a release. The server stops the old one first, because two at once would each send mail.

**Every migration must work with the release before it**, because the old API runs against the new database for a few minutes, and after a rollback for longer. To remove a column, first ship a release that no longer uses it.

## 4. Rolling back

The API and the Worker roll back on their own. The database does not: migrations are never reversed.

- **API:** in _ECR → staffhub-api_, copy the URI of an earlier image, by digest. In _Systems Manager → Run Command_, choose the document `staffhub-release` (under _Owned by me_), paste the URI as _Image_, and pick the server `staffhub-api`. Settings do not roll back with it.
- **Portal and phone demo:** in the Cloudflare dashboard, _Workers → staffhub-web → Deployments → Rollback_, or `npx wrangler rollback` in `web/`.

Then run the smoke checks from any computer:

```bash
node scripts/smoke.mjs https://app.<domain> --api-origin https://api-host.<domain>
```

## 5. Restoring the database

Neon's free plan keeps 6 hours of history. Nothing else backs the database up.

1. Stop writes. On the server (section 7): `sudo docker stop api`.
2. In Neon, _Restore_, and choose a time just before the mistake. Neon keeps the state it replaces as a branch.
3. Start again: `sudo docker start api`, then run the smoke checks.

Files are not part of a restore. A file deleted since that time stays deleted, and one uploaded since stays in the bucket with nothing pointing to it.

## 6. Changing a secret

"Change it on AWS" means: edit the parameter in Parameter Store, then run the document `staffhub-release` as in section 4, with _Image_ left at `current`. If the API refuses the new settings, the one before comes back with the old ones.

| Secret                                  | How                                                                                                                                                                 | What people notice                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `EDGE_PROXY_SECRET`                     | Sign in with `npx wrangler login` first. Set it in GitHub, then change it on AWS, then at once run `npx wrangler secret put EDGE_PROXY_SECRET` in `web/`. No deploy is needed                                                                                                                 | Every call fails with 403 between the last two steps, about a minute |
| `JWT_ACCESS_SECRET`                     | Change it on AWS                                                                                                                                                 | Nothing: apps renew their session on the next call                           |
| `OPERATOR_JWT_SECRET`                   | Change it on AWS                                                                                                                                                 | The operator signs in again                                                  |
| `FILES_SIGNING_SECRET`                  | Change it on AWS                                                                                                                                                 | Images on open pages break until the page reloads                            |
| `staffhub_app` or `staffhub_platform` password | Change the URL in GitHub, and start a deploy. When its database step is done, change both URLs on AWS at once                                                                                                            | Some calls fail between the database step and the change on AWS                 |
| The Neon owner's password               | Reset it in Neon, then update `MIGRATION_DATABASE_URL` in GitHub                                                                                                      | Nothing                                                                      |
| R2, Resend and Turnstile keys           | Create the new key, change it on AWS, run the smoke checks, then delete the old key                                                                                 | Nothing                                                                      |
| Cloudflare deploy token                 | Create the new one, set it in GitHub, then revoke the old one | Nothing |
| `TUNNEL_TOKEN`                          | Refresh the token in Cloudflare, then change it on AWS | Calls fail for a few seconds |

If a secret leaked, revoke it first and accept the errors.

## 7. Creating an operator

Do this yourself, on the server. _EC2 → Instances → staffhub-api → Connect → Session Manager_ opens a terminal in the browser. It prints a password and an authenticator secret **once**:

```bash
sudo docker exec api node dist/cli/create-operator.js --email <your address>
```

Then sign in at `https://app.<domain>/operator`.

## 8. The Android upload key

Every update on Play must be signed with the same upload key. Make it once, in your own terminal. It asks for a password, so nothing secret is on the command line. Use letters and digits only:

```bash
keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
```

- Keep two copies offline, with the password in a password manager. Never put the file in the repository.
- Accept **Play App Signing** when Play offers it. Google then holds the key that phones check, and can replace a lost upload key.
- In GitHub, create the environment `mobile-release`. Allow only tags that match `v*`, add yourself as a required reviewer, and add four secrets: `UPLOAD_KEYSTORE_BASE64` (the file, from `base64 -w0 upload.jks`), `UPLOAD_KEYSTORE_PASSWORD`, `UPLOAD_KEY_ALIAS` (`upload`) and `UPLOAD_KEY_PASSWORD`.

To release: raise the version and the build number in `mobile/pubspec.yaml`, merge, then push a tag such as `v1.0.1` on `main`. Never reuse a build number that Play has seen. Download the `.aab` file from the GitHub release and upload it to Play. Keep the `symbols` file: crash reports can't be read without it.

## 9. Limits to watch

Look once a week.

| What            | Limit                                          | What happens at the limit                    |
| --------------- | ---------------------------------------------- | -------------------------------------------- |
| Neon storage    | 1 GB                                           | The database stops accepting writes          |
| Neon compute    | the plan's monthly hours                       | The database stops until next month          |
| Mail            | 95 a day, set by `MAIL_DAILY_CAP_GLOBAL`       | Mail waits for the next UTC day              |
| R2 storage      | the plan's free amount                         | It costs money; the billing alert tells you  |
| Worker requests | 100,000 a day, counting API and file calls only | The API is unreachable until 00:00 UTC       |
| API memory      | 640 MB                                         | The API restarts                             |
| AWS credits     | the balance and last day in _Billing → Credits_ | On a free plan the account closes. On a paid plan the card is charged |
| AWS budget      | $15 a month before credits                     | Mail at 80%, and when the month is heading over it. Nothing is stopped |

**No uptime monitor may call `/health` more often than once an hour.** It asks the database, so each call wakes it, and a frequent monitor would use up the month's compute hours. To watch the site more often, request `https://app.<domain>/robots.txt`, which touches neither the API nor the database.

**The server's log:** on the server (section 7), `sudo docker logs --tail 100 api`, or `tunnel` in place of `api`.

**Security updates:** every two months, update the CloudFormation stack with the template unchanged. It replaces the server with one on the newest Amazon Linux. Then start a deploy at once: the site's API is away until it ends, about 10 minutes. Nothing is stored on the server.

## 10. Moving to another host

No code changes. The repository knows the hosts only in the deploy workflow, `deploy/aws/`, `scripts/release-api.sh`, `web/wrangler.jsonc`, `web/public/_headers`, this file and the privacy page.

- **API:** any host that runs a container and allows outgoing SMTP. Set the same variables, then point `API_ORIGIN` at it. Replace the push and release steps in the workflow. Run **one** instance: rate limits and background jobs live in the process.
- **Database:** any Postgres 16 or newer whose owner may create roles. Stop writes, `pg_dump` as the owner, create the roles with `npm run db:roles -w api`, restore, then change the three URLs.
- **Files:** any S3-compatible store. Copy the bucket, then change the `S3_*` variables.
- **Mail:** any SMTP server. Change `MAIL_SMTP_URL`, `MAIL_IDEMPOTENCY_HEADER` and the caps, and update SPF and DKIM.
- **Portal:** any host that serves `web/dist` with the headers in `web/public/_headers`, and forwards `/api`, `/files` and `/health` to the API with the two headers that `web/edge/worker.ts` sets.

Then update the list of companies on the privacy page.
