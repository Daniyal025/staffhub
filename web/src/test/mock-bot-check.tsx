/** Stands in for the Turnstile widget in tests: one click yields a token. */
export function BotCheck({ onToken }: { onToken: (token: string | null) => void }) {
  return (
    <button
      type="button"
      onClick={() => {
        onToken('test-token');
      }}
    >
      Complete bot check
    </button>
  );
}
