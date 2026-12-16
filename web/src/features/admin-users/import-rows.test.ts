import { toImportRows } from './import-rows';

const departments = [
  { id: 'd-it', name: 'IT' },
  { id: 'd-nursing', name: 'Nursing' },
];

describe('toImportRows', () => {
  it('maps headers in any order and ignores unknown columns', () => {
    const { rows, errors } = toImportRows(
      [
        ['email', 'Phone', 'DEPARTMENT', 'name', 'Role', 'Job title', 'Hired on'],
        ['sam@acme.test', '555', 'nursing', 'Sam Rivera', 'Admin', 'Charge nurse', '2026-01-05'],
        ['ann@acme.test', '', '', 'Ann Lee', '', '', ''],
      ],
      departments,
    );
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      {
        line: 2,
        problems: [],
        input: {
          email: 'sam@acme.test',
          fullName: 'Sam Rivera',
          jobTitle: 'Charge nurse',
          departmentId: 'd-nursing',
          role: 'admin',
          hiredOn: '2026-01-05',
        },
      },
      {
        line: 3,
        problems: [],
        input: { email: 'ann@acme.test', fullName: 'Ann Lee', role: 'employee' },
      },
    ]);
  });

  it('marks a missing email, a bad email, an unknown department, a bad role, a bad date and a duplicate email in the file', () => {
    const { rows } = toImportRows(
      [
        ['Name', 'Email', 'Department', 'Role', 'Hired on'],
        ['No Mail', '', '', '', ''],
        ['Bad Mail', 'not-an-email', '', '', ''],
        ['Rad', 'rad@acme.test', 'Radiology', '', ''],
        ['Boss', 'boss@acme.test', '', 'owner', ''],
        ['Late', 'late@acme.test', '', '', '2026-02-31'],
        ['Twin', 'RAD@acme.test', '', '', ''],
        ['', 'noname@acme.test', '', '', ''],
      ],
      departments,
    );
    expect(rows.map((r) => r.problems)).toEqual([
      ['Add an email address.'],
      ['"not-an-email" isn\'t an email address.'],
      ['No department called "Radiology".'],
      ['Role must be employee or admin.'],
      ['Hired on must be a date like 2026-01-31.'],
      ['rad@acme.test is already on line 4.'],
      ['Add a name.'],
    ]);
    expect(rows.every((r) => r.input === undefined)).toBe(true);
  });

  it('refuses a file with no Name or Email column', () => {
    expect(
      toImportRows(
        [
          ['Name', 'Phone'],
          ['Sam', '1'],
        ],
        departments,
      ),
    ).toEqual({
      rows: [],
      errors: ['The file needs Name and Email columns.'],
    });
    expect(toImportRows([], departments).errors).toEqual([
      'The file needs Name and Email columns.',
    ]);
  });

  it('refuses more than 100 rows', () => {
    const table = [['Name', 'Email']];
    for (let i = 0; i < 101; i += 1) table.push([`P ${i}`, `p${i}@acme.test`]);
    expect(toImportRows(table, departments)).toEqual({
      rows: [],
      errors: ['Import up to 100 people at a time.'],
    });
  });

  it('a file with headers only has no rows to import', () => {
    expect(toImportRows([['Name', 'Email']], departments)).toEqual({
      rows: [],
      errors: ['The file has no people in it.'],
    });
  });
});
