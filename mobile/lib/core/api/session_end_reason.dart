/// Why a signed-in session ended, so sign-in can say so.
enum SessionEndReason {
  expired,
  demoClosed,
  suspended,
  disabled,
  deleted;

  /// The reason an API problem code ends a session for, if it does.
  static SessionEndReason? fromCode(String code) => switch (code) {
    'WORKSPACE_EXPIRED' => demoClosed,
    'WORKSPACE_SUSPENDED' => suspended,
    'ACCOUNT_DISABLED' => disabled,
    _ => null,
  };
}
