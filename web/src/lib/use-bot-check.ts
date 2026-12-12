import { useCallback, useState } from 'react';

export const BOT_CHECK_REQUIRED = 'Complete the bot check.';

/** Holds the current bot-check token and remounts the widget once a token has been spent. */
export function useBotCheck() {
  const [token, setToken] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [missing, setMissing] = useState(false);
  const onToken = useCallback((value: string | null) => {
    setToken(value);
    if (value) setMissing(false);
  }, []);
  /** The token for a submit, or null (and the "complete it" message) when there is none. */
  const take = useCallback((): string | null => {
    if (!token) {
      setMissing(true);
      return null;
    }
    return token;
  }, [token]);
  /** After a submit the token is spent: ask for a fresh check. */
  const spend = useCallback(() => {
    setToken(null);
    setRound((r) => r + 1);
  }, []);
  return { key: round, onToken, take, spend, error: missing ? BOT_CHECK_REQUIRED : undefined };
}
