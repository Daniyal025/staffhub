import { mockMatchMedia } from '@/test/match-media';
import { applyTheme, getThemeChoice, watchSystemTheme } from './theme';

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

  it('"Match system" follows a change of the OS colour scheme without a reload', () => {
    let listener: (() => void) | undefined;
    let dark = false;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        get matches() {
          return dark;
        },
        media: query,
        addEventListener: (_: string, fn: () => void) => {
          listener = fn;
        },
        removeEventListener: () => undefined,
      }),
    });
    applyTheme('system');
    const stop = watchSystemTheme();
    expect(document.documentElement.dataset.theme).toBe('light');
    dark = true;
    listener?.();
    expect(document.documentElement.dataset.theme).toBe('dark');
    applyTheme('light');
    listener?.();
    expect(document.documentElement.dataset.theme).toBe('light');
    stop();
  });
});
