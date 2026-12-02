import { toPrefixTsQuery } from '../src/lib/search';

describe('toPrefixTsQuery', () => {
  it.each([
    ['Fat', 'fat:*'],
    ["O'Brien", 'o:* & brien:*'],
    ['R&D team', 'r:* & d:* & team:*'],
    ['***', null],
    ['', null],
    ['  a:b!c  ', 'a:* & b:* & c:*'],
    ['Zoë', 'zoë:*'],
  ])('toPrefixTsQuery(%p) = %p', (input, expected) => {
    expect(toPrefixTsQuery(input)).toBe(expected);
  });

  it('keeps at most six terms', () => {
    expect(toPrefixTsQuery('a b c d e f g h')).toBe('a:* & b:* & c:* & d:* & e:* & f:*');
  });
});
