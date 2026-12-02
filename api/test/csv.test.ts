import { toCsv } from '../src/lib/csv';

describe('toCsv', () => {
  it('quotes and neutralises formulas', () => {
    expect(toCsv([['=HYPERLINK("http://x")', 'a,b', 'say "hi"', '-5', 'plain']])).toBe(
      `"'=HYPERLINK(""http://x"")","a,b","say ""hi""",'-5,plain\r\n`,
    );
  });

  it('neutralises every formula trigger and quotes line breaks', () => {
    expect(toCsv([['+1', '@x', '\tx', '\rx', 'a\nb']])).toBe(`'+1,'@x,'\tx,"'\rx","a\nb"\r\n`);
  });

  it('ends every row with CRLF and handles no rows', () => {
    expect(toCsv([['a'], ['b']])).toBe('a\r\nb\r\n');
    expect(toCsv([])).toBe('');
  });
});
