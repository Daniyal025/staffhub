import { safeNext } from './validation';

it('follows only same-workspace paths after sign-in', () => {
  expect(safeNext('/w/acme/leave?year=2026', 'acme')).toBe('/w/acme/leave?year=2026');
  expect(safeNext('/w/beta/home', 'acme')).toBeNull();
  expect(safeNext('https://evil.test/w/acme/', 'acme')).toBeNull();
  expect(safeNext('/w/acme//evil.test', 'acme')).toBeNull();
  expect(safeNext('/w/acme/\\evil', 'acme')).toBeNull();
  expect(safeNext(null, 'acme')).toBeNull();
});
