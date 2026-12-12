import { ApiError } from './errors';
import { messageFor } from './messages';

describe('messageFor', () => {
  it('maps known codes, falls back to detail, then to the generic message', () => {
    expect(messageFor(new ApiError({ status: 401, code: 'INVALID_CREDENTIALS' }))).toBe(
      "That email and password don't match an account in this workspace.",
    );
    expect(
      messageFor(
        new ApiError({ status: 413, code: 'FILE_TOO_LARGE', detail: 'Files can be at most 20 MB' }),
      ),
    ).toBe('Files can be at most 20 MB');
    expect(
      messageFor(new ApiError({ status: 409, code: 'SOMETHING_NEW', detail: 'Exact detail' })),
    ).toBe('Exact detail');
    expect(messageFor(new Error('x'))).toBe('Something went wrong. Try again.');
  });

  it('a network failure says to check the connection', () => {
    expect(messageFor(new ApiError({ status: 0, code: 'NETWORK' }))).toBe(
      "Can't reach StaffHub. Check your connection and try again.",
    );
  });
});
