import { offsetOf, pageQuery } from '../src/lib/pagination';

describe('pagination', () => {
  it('defaults and bounds page parameters', () => {
    expect(pageQuery.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(pageQuery.safeParse({ pageSize: '101' }).success).toBe(false);
    expect(pageQuery.safeParse({ page: '0' }).success).toBe(false);
    expect(offsetOf({ page: 3, pageSize: 20 })).toBe(40);
  });
});
