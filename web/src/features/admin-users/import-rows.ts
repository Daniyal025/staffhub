import { isValid, parseISO } from 'date-fns';
import { z } from 'zod';
import type { CreateAdminUserRequest } from './api';

export const MAX_IMPORT_ROWS = 100;

/** The columns of the users export, which the import also reads (the template uses them). */
export const IMPORT_HEADERS = ['Name', 'Email', 'Job title', 'Department', 'Role', 'Hired on'];

export interface ImportRow {
  /** The line in the file, counting the header as line 1. */
  line: number;
  /** What will be sent; absent while the row has problems. */
  input?: CreateAdminUserRequest;
  problems: string[];
}

const email = z.email();
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const validDate = (value: string): boolean =>
  ISO_DATE.test(value) &&
  isValid(parseISO(value)) &&
  parseISO(value).getDate() === Number(value.slice(8));

/**
 * Turns a parsed CSV into rows to invite. Headers match case-insensitively in any order; Name and
 * Email are required, Job title, Department, Role and Hired on are optional, and anything else is
 * ignored. Every problem is named against its line, so the person can fix the file.
 */
export function toImportRows(
  table: string[][],
  departments: { id: string; name: string }[],
): { rows: ImportRow[]; errors: string[] } {
  const [header, ...body] = table;
  const columns = (header ?? []).map((name) => name.trim().toLowerCase());
  const at = (name: string) => columns.indexOf(name.toLowerCase());
  const nameAt = at('Name');
  const emailAt = at('Email');
  if (nameAt < 0 || emailAt < 0) {
    return { rows: [], errors: ['The file needs Name and Email columns.'] };
  }
  if (body.length === 0) return { rows: [], errors: ['The file has no people in it.'] };
  if (body.length > MAX_IMPORT_ROWS) {
    return { rows: [], errors: [`Import up to ${String(MAX_IMPORT_ROWS)} people at a time.`] };
  }

  const titleAt = at('Job title');
  const departmentAt = at('Department');
  const roleAt = at('Role');
  const hiredAt = at('Hired on');
  const byName = new Map(departments.map((d) => [d.name.trim().toLowerCase(), d.id]));
  const firstLine = new Map<string, number>();

  const rows = body.map((cells, index): ImportRow => {
    const line = index + 2;
    const value = (column: number) => (column < 0 ? '' : (cells[column] ?? '').trim());
    const problems: string[] = [];

    const fullName = value(nameAt);
    if (!fullName) problems.push('Add a name.');

    const address = value(emailAt);
    if (!address) {
      problems.push('Add an email address.');
    } else if (!email.safeParse(address).success) {
      problems.push(`"${address}" isn't an email address.`);
    } else {
      const key = address.toLowerCase();
      const seen = firstLine.get(key);
      if (seen) problems.push(`${key} is already on line ${String(seen)}.`);
      else firstLine.set(key, line);
    }

    const departmentName = value(departmentAt);
    const departmentId = departmentName ? byName.get(departmentName.toLowerCase()) : undefined;
    if (departmentName && !departmentId) {
      problems.push(`No department called "${departmentName}".`);
    }

    const roleText = value(roleAt).toLowerCase();
    const role = roleText === '' ? 'employee' : roleText;
    if (role !== 'employee' && role !== 'admin') problems.push('Role must be employee or admin.');

    const hiredOn = value(hiredAt);
    if (hiredOn && !validDate(hiredOn)) problems.push('Hired on must be a date like 2026-01-31.');

    const jobTitle = value(titleAt);
    if (problems.length > 0) return { line, problems };
    return {
      line,
      problems,
      input: {
        email: address,
        fullName,
        ...(jobTitle && { jobTitle }),
        ...(departmentId && { departmentId }),
        role: role as 'employee' | 'admin',
        ...(hiredOn && { hiredOn }),
      },
    };
  });
  return { rows, errors: [] };
}
