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
      'LEAVE_OVERLAP': 'You already have leave booked on some of these days.',
      'LEAVE_INSUFFICIENT_BALANCE':
          "You don't have enough days left of this leave type.",
      'TICKET_CLOSED':
          'This ticket is closed. Raise a new one if you still need help.',
      'UNSUPPORTED_FILE_TYPE':
          'Upload a PDF, Word, Excel, PowerPoint, PNG, JPEG or WebP file.',
      'LEAVE_INVALID_TRANSITION':
          'Someone has already dealt with this request.',
      'TICKET_INVALID_TRANSITION':
          'This ticket has already moved on. Pull to refresh.',
      'TICKET_ALREADY_RATED': "You've already rated this ticket.",
      'TICKET_ATTACHMENT_LIMIT':
          'This ticket has as many attachments as it can take.',
      'FILE_TOO_LARGE':
          'That file is too big. The limit is 20 MB (1 MB in a demo).',
      'PAYLOAD_TOO_LARGE':
          'That file is too big. The limit is 20 MB (1 MB in a demo).',
      'STORAGE_QUOTA_EXCEEDED':
          'Your workspace is out of storage. Ask an admin.',
      'FORBIDDEN': "You can't do that here.",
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
