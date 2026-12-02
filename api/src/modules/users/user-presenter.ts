import type { Clock } from '../../lib/clock';
import type { FileStorage } from '../../lib/storage';
import type { PublicUser, UserRow } from './users.types';

const AVATAR_URL_TTL_SECONDS = 86_400;

/** The minimal user shape for lists and pages: no email, role or other private fields. */
export interface UserSummary {
  id: string;
  fullName: string;
  jobTitle: string;
  avatarUrl: string | null;
}

/** The fields presentUserSummary reads; any query that selects them can feed it. */
export type UserSummarySource = Pick<UserRow, 'id' | 'fullName' | 'jobTitle' | 'avatarKey'>;

function avatarUrlFor(
  avatarKey: string | null,
  deps: { storage: FileStorage; clock: Clock },
): string | null {
  return avatarKey
    ? deps.storage.signedUrl(avatarKey, {
        ttlSeconds: AVATAR_URL_TTL_SECONDS,
        now: deps.clock.now(),
      })
    : null;
}

/** Turns anything with the summary fields into a UserSummary with a signed avatar URL. */
export function presentUserSummary(
  deps: { storage: FileStorage; clock: Clock },
  user: UserSummarySource,
): UserSummary {
  return {
    id: user.id,
    fullName: user.fullName,
    jobTitle: user.jobTitle,
    avatarUrl: avatarUrlFor(user.avatarKey, deps),
  };
}

/** Builds the one function that turns a users row into the shape API responses use. */
export function createUserPresenter(deps: {
  storage: FileStorage;
  clock: Clock;
}): (row: UserRow) => PublicUser {
  return (row) => ({
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    role: row.role,
    departmentId: row.departmentId,
    jobTitle: row.jobTitle,
    avatarUrl: avatarUrlFor(row.avatarKey, deps),
  });
}
