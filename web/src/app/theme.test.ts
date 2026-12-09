import { mockMatchMedia } from '@/test/match-media';
import { applyTheme, getThemeChoice } from './theme';

describe('theme', () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  it('system follows prefers-color-scheme and the choice is remembered', () => {
    mockMatchMedia(true);
    applyTheme('system');
    expect(document.documentElement.dataset.theme).toBe('dark');
    applyTheme('light');
    expect(localStorage.getItem('staffhub.theme')).toBe('light');
    expect(getThemeChoice()).toBe('light');
  });

  it('defaults to system, and ignores a stored value it does not know', () => {
    expect(getThemeChoice()).toBe('system');
    localStorage.setItem('staffhub.theme', 'purple');
    expect(getThemeChoice()).toBe('system');
  });

  it('dark is applied as dark whatever the system prefers', () => {
    mockMatchMedia(false);
    applyTheme('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
