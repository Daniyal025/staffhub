import type { Role } from '../../lib/tokens';

/** A users row as stored, in camelCase. Never send this to a client. */
export interface UserRow {
  id: string;
  orgId: string;
  email: string;
  passwordHash: string;
  fullName: string;
  jobTitle: string;
  phone: string | null;
  extension: string | null;
  location: string | null;
  avatarKey: string | null;
  departmentId: string | null;
  managerId: string | null;
  role: Role;
  isActive: boolean;
  hiredOn: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** When the person deleted their own account; the row stays, anonymised. */
  deletedAt: Date | null;
}

/** The user shape every API response uses. */
export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  departmentId: string | null;
  jobTitle: string;
  avatarUrl: string | null;
}
