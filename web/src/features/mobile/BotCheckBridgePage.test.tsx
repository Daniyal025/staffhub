import { screen, waitFor } from '@testing-library/react';
import { renderRoute } from '@/test/render';

interface Channel { postMessage: (message: string) => void }
type BridgeWindow = Window & { StaffHubBotCheck?: Channel };

describe('mobile bot-check bridge', () => {
  afterEach(() => {
    delete (window as BridgeWindow).StaffHubBotCheck;
    vi.restoreAllMocks();
  });

  it("hands the token to the app's JavaScript channel", async () => {
    const postMessage = vi.fn();
    (window as BridgeWindow).StaffHubBotCheck = { postMessage };
    renderRoute('/mobile/bot-check', { session: null });
    expect(
      await screen.findByRole('heading', { level: 1, name: "Checking you're a person" }),
    ).toBeVisible();
    await waitFor(() => {
      expect(postMessage).toHaveBeenCalledWith('local-development');
    });
    expect(postMessage).toHaveBeenCalledTimes(1);
  });

  it('a framed page posts the token to an allowed parent origin only', async () => {
    const postMessage = vi.fn();
    vi.spyOn(window, 'parent', 'get').mockReturnValue({ postMessage } as unknown as Window);
    const first = renderRoute('/mobile/bot-check?origin=http://localhost:5180', { session: null });
    await waitFor(() => {
      expect(postMessage).toHaveBeenCalledWith(
        { type: 'staffhub-bot-check', token: 'local-development' },
        'http://localhost:5180',
      );
    });
    first.unmount();
    postMessage.mockClear();

    renderRoute('/mobile/bot-check?origin=https://evil.test', { session: null });
    expect(await screen.findByText('This page only works inside the StaffHub app.')).toBeVisible();
    expect(postMessage).not.toHaveBeenCalled();
  });
});
