/// Why a signed-in session ended, so sign-in can say so.
enum SessionEndReason {
  expired,
  demoClosed,
  suspended,
  pendingDeletion,
  disabled,
  deleted;

  /// The reason an API problem code ends a session for, or null when the
  /// code does not end it (a server error, a validation error).
  ///
  /// This is the one rule for refusals: the stored token is cleared and the
  /// person signed out only for these codes.
  static SessionEndReason? fromCode(String code) => switch (code) {
    'REFRESH_INVALID' || 'REFRESH_EXPIRED' || 'REFRESH_REUSED' => expired,
    'WORKSPACE_NOT_FOUND' => expired,
    'WORKSPACE_EXPIRED' => demoClosed,
    'WORKSPACE_SUSPENDED' => suspended,
    'WORKSPACE_PENDING_DELETION' => pendingDeletion,
    'ACCOUNT_DISABLED' => disabled,
    _ => null,
  };
}
