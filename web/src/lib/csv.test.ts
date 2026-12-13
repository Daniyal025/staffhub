import { parseCsv, toCsv } from './csv';

describe('parseCsv', () => {
  it('parses quoted commas, quoted newlines, doubled quotes, CRLF, a BOM and skips blank lines', () => {
    const text =
      '﻿Name,Email,Note\r\n' +
      '"Rivera, Sam",sam@acme.test,"line one\nline two"\r\n' +
      '\r\n' +
      'Ann,ann@acme.test,"She said ""hi"""\n' +
      ' , , \n' +
      'Bo,bo@acme.test,\n';
    expect(parseCsv(text)).toEqual([
      ['Name', 'Email', 'Note'],
      ['Rivera, Sam', 'sam@acme.test', 'line one\nline two'],
      ['Ann', 'ann@acme.test', 'She said "hi"'],
      ['Bo', 'bo@acme.test', ''],
    ]);
  });

  it('toCsv quotes only the cells that need it and ends lines with CRLF', () => {
    expect(
      toCsv([
        ['Name', 'Note'],
        ['Rivera, Sam', 'a "b"'],
      ]),
    ).toBe('Name,Note\r\n"Rivera, Sam","a ""b"""\r\n');
  });
});
