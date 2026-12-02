import type { Clock } from '../../lib/clock';
import type { FileStorage } from '../../lib/storage';
import type { PublicUser, UserRow } from './users.types';

const AVATAR_URL_TTL_SECONDS = 86_400;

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
    avatarUrl: row.avatarKey
      ? deps.storage.signedUrl(row.avatarKey, {
          ttlSeconds: AVATAR_URL_TTL_SECONDS,
          now: deps.clock.now(),
        })
      : null,
  });
}
