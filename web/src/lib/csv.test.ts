import { decodeCsv, parseCsv, toCsv } from './csv';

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

describe('decodeCsv', () => {
  const bytes = (...values: number[]) => new Uint8Array(values).buffer;

  it('reads UTF-8, with or without a BOM', () => {
    const utf8 = new TextEncoder().encode('José Müller');
    expect(decodeCsv(utf8.buffer)).toBe('José Müller');
    expect(decodeCsv(bytes(0xef, 0xbb, 0xbf, ...utf8))).toBe('José Müller');
  });

  it("reads Excel's Windows-1252 CSV, which is not valid UTF-8", () => {
    // "José Müller,€5" as Excel's "CSV (Comma delimited)" saves it on Windows.
    const latin = bytes(
      0x4a,
      0x6f,
      0x73,
      0xe9,
      0x20,
      0x4d,
      0xfc,
      0x6c,
      0x6c,
      0x65,
      0x72,
      0x2c,
      0x80,
      0x35,
    );
    expect(decodeCsv(latin)).toBe('José Müller,€5');
  });
});
