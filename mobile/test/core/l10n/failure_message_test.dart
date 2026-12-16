import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/result/failure.dart';

import '../../support/pump_app.dart';

void main() {
  test('each known code reads as the web portal words it', () async {
    final l10n = await english();
    const expected = {
      'INVALID_CREDENTIALS':
          "That email and password don't match an account in this workspace.",
      'ACCOUNT_DISABLED':
          'This account has been deactivated. Ask an admin in your workspace.',
      'WORKSPACE_NOT_FOUND': "There's no workspace with that name.",
      'WORKSPACE_SUSPENDED': 'This workspace has been suspended.',
      'WORKSPACE_EXPIRED': 'This demo has closed.',
      'WORKSPACE_PENDING_DELETION':
          'This workspace is scheduled for deletion. Only the owner can sign '
          'in, to cancel it.',
      'RATE_LIMITED': 'Too many attempts. Wait a minute and try again.',
      'BOT_CHECK_FAILED': "The bot check didn't pass. Complete it again.",
      'SANDBOX_CAPACITY':
          'Too many demos are running right now. Try again in a few minutes.',
      'PASSWORD_INCORRECT': "That password isn't right.",
      'OWNER_MUST_TRANSFER':
          'Transfer ownership to another admin before deleting your account.',
      'SOMETHING_NEW': 'Something went wrong. Try again.',
    };
    for (final MapEntry(:key, :value) in expected.entries) {
      expect(
        failureMessage(ApiFailure(status: 400, code: key), l10n),
        value,
        reason: key,
      );
    }
    expect(
      failureMessage(const NetworkFailure(), l10n),
      "Can't reach StaffHub. Check your connection and try again.",
    );
    expect(
      failureMessage(UnexpectedFailure(Exception('x')), l10n),
      'Something went wrong. Try again.',
    );
  });
}
