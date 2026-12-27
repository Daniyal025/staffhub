import { useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { BotCheck } from '@/components/bot-check';
import { allowedParentOrigin, type BridgeMessage } from './bot-check-bridge';
import { productName } from '@/lib/product';

interface BridgeWindow extends Window {
  /** The JavaScript channel the mobile app's WebView adds. */
  StaffHubBotCheck?: { postMessage: (message: string) => void };
}

type Deliver = (token: string) => void;

function deliveryFor(origin: string | null): Deliver | null {
  const win = window as BridgeWindow;
  const channel = win.StaffHubBotCheck;
  if (channel) return (token) => { channel.postMessage(token); };
  if (window.parent === window) return null;
  const target = allowedParentOrigin(origin, window.location.origin, import.meta.env.DEV);
  if (!target) return null;
  return (token) => {
    const message: BridgeMessage = { type: 'staffhub-bot-check', token };
    window.parent.postMessage(message, target);
  };
}

/**
 * The bot check the mobile app shows before it creates a demo. It runs on the portal's origin, which
 * Turnstile accepts, and hands the token to the app's WebView channel or to the app's web build.
 */
export function BotCheckBridgePage() {
  const [params] = useSearchParams();
  const deliver = deliveryFor(params.get('origin'));
  const sent = useRef(false);
  const onToken = useCallback(
    (token: string | null) => {
      if (!token || !deliver || sent.current) return;
      sent.current = true;
      deliver(token);
    },
    [deliver],
  );

  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-4">
      <div className="flex w-full max-w-sm flex-col gap-4 rounded-panel border border-line bg-surface p-panel">
        <h1 className="text-xl font-semibold text-ink">Checking you&apos;re a person</h1>
        {deliver ? (
          <BotCheck onToken={onToken} />
        ) : (
          <p role="alert" className="text-ink-muted">
            This page only works inside the {productName} app.
          </p>
        )}
      </div>
    </main>
  );
}
