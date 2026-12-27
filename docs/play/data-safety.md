# Play Data safety answers

What the Android app sends off the phone, and the code or table that proves it. Update this file in the same pull request as any change to it. `mobile/tool/check_permissions.dart` fails a release that asks for a new permission.

## Overview questions

| Question                                              | Answer                                                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Does the app collect or share user data?              | Yes, it collects. It shares none                                                                       |
| Is all collected data encrypted in transit?           | Yes. The app has one address for the API and one for the website, and a release fails its checks unless both are `https`            |
| Can people ask for their data to be deleted?          | Yes, in the app (Your profile → Delete my account) and at `https://app.<domain>/delete-account`         |
| How do people create an account?                      | Username and password. An administrator invites them, or they create a workspace on the website         |

The hosts that run the service (Amazon Web Services, Neon, Cloudflare, Resend) act for it. Play does not count that as sharing.

## Data types

Every type below is stored, so none is "processed ephemerally". The purpose is **App functionality** unless the table says more.

| Play data type                 | Required or optional | What it is                                                        | Purpose                                  | Proof                                                             | Deletable                                                       |
| ------------------------------ | -------------------- | ----------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------- |
| Email address                  | Required             | Typed to sign in, and to find a workspace                         | App functionality, Account management    | `mobile/lib/features/auth/data/`; table `users`                   | Yes: removed with the account                                   |
| User IDs                       | Required             | The account's id, sent inside the sign-in token                   | App functionality, Account management    | `mobile/lib/core/api/`; table `refresh_tokens`                    | The id stays on the organisation's records, with no name        |
| Health info                    | Optional             | A leave request can be of the type "Sick", with a reason in words | App functionality                        | `mobile/lib/features/leave/data/`; table `leave_requests`         | With the workspace; the person becomes "Deleted user"           |
| Other in-app messages          | Optional             | Ticket comments                                                   | App functionality                        | `mobile/lib/features/helpdesk/data/`; table `ticket_comments`     | With the workspace; the person becomes "Deleted user"           |
| Photos                         | Optional             | A picture someone chooses to attach to a ticket                   | App functionality                        | `mobile/lib/features/helpdesk/`; table `ticket_attachments`       | With the workspace                                              |
| Files and docs                 | Optional             | A document someone chooses to attach to a ticket                  | App functionality                        | The same                                                          | With the workspace                                              |
| In-app search history          | Optional             | Words searched in News, Directory and the ticket queue            | App functionality                        | The `q` parameter; it stays in the server's request log for days   | It expires with the log                                         |
| Other user-generated content   | Optional             | Tickets, ratings, leave reasons, and announcements by admins      | App functionality                        | `mobile/lib/features/*/data/`                                     | With the workspace; the person becomes "Deleted user"           |
| App interactions               | Optional             | Announcements acknowledged, and notifications read                | App functionality                        | Tables `post_acknowledgements` and `notifications`                | With the workspace                                              |

The password is sent to sign in and is stored only as a hash. Play has no data type for it.

## Not collected, and why

| Play data type                                            | Why                                                                                                                                                       |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name, phone number, address                               | The app shows them but never sends them. They are entered on the website                                                                                  |
| Location                                                  | No permission, and no location is worked out from IP addresses. The audit log keeps the IP address of an admin's change, for security                      |
| Contacts, calendar, SMS, call logs, audio                 | No permission. Tap-to-call and tap-to-email open another app                                                                                              |
| Web browsing                                              | The app shows one web page of its own: the bot check before a demo                                                                                        |
| Crash logs, diagnostics, other performance data           | No crash or analytics package is in `mobile/pubspec.lock`. Android vitals are Google's own                                                                |
| Device or other IDs                                       | None is read. The bot check (Cloudflare Turnstile) looks at the web view and the IP address to tell people from bots, and the app keeps nothing from it    |
| Financial info                                            | The app sells nothing                                                                                                                                     |

## Packages that could send data

Checked against `mobile/pubspec.lock` on 27 December 2026. Only `dio`, `cached_network_image` and `webview_flutter` use the network, and only to the service's own addresses and the bot check. There is no ads, analytics, crash or social package.

## Other declarations

- **Ads:** none. **Advertising ID:** not used, and the permission is not asked for.
- **Government app, financial features, news app:** no. The News tab shows an employer's own announcements.
- **Health apps declaration:** the app has no health features. It records leave, which can be sick leave.
- **Target audience:** 18 and over. It is a tool for work, not for children.
