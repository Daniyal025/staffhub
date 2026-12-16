/// Turns off Riverpod's automatic retry. A failed load shows its message and
/// a Try again button instead, and an API refusal is never worth repeating.
Duration? noRetry(int retryCount, Object error) => null;
