import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/json.dart';
import 'package:staffhub_mobile/core/models/user_summary.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';
import 'package:staffhub_mobile/features/directory/models/department.dart';
import 'package:staffhub_mobile/features/directory/models/person.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';
import 'package:staffhub_mobile/features/home/models/dashboard.dart';
import 'package:staffhub_mobile/features/leave/models/leave.dart';
import 'package:staffhub_mobile/features/notifications/models/app_notification.dart';
import 'package:staffhub_mobile/features/organization/models/organization.dart';
import 'package:staffhub_mobile/features/posts/models/post.dart';

import '../support/contracts.dart';

/// Every API answer the app reads, from the API's own contract fixtures.
/// When the API changes a field, this is where the app finds out.
final Map<String, Object? Function(Json json)> decoders = {
  'auth-me': (json) => PublicUser.fromJson(json['user']! as Json),
  'organization': Organization.fromJson,
  'posts-feed': (json) => Paged.fromJson(json, PostSummary.fromJson),
  'post-detail': PostDetail.fromJson,
  'directory': (json) => Paged.fromJson(json, DirectoryPerson.fromJson),
  'directory-profile': PersonProfile.fromJson,
  'departments': (json) => jsonList(json, 'items', Department.fromJson),
  'notifications': (json) => Paged.fromJson(json, AppNotification.fromJson),
  'notifications-unread-count': (json) => json['count']! as int,
  'dashboard': Dashboard.fromJson,
  'leave-balances': (json) => jsonList(json, 'items', LeaveBalance.fromJson),
  'leave-requests': (json) => Paged.fromJson(json, LeaveRequest.fromJson),
  'leave-request': LeaveRequest.fromJson,
  'leave-approvals': (json) => Paged.fromJson(json, LeaveRequest.fromJson),
  'leave-types': (json) => jsonList(json, 'items', LeaveTypeRef.fromJson),
  'helpdesk-tickets': (json) => Paged.fromJson(json, Ticket.fromJson),
  'helpdesk-ticket': Ticket.fromJson,
  'helpdesk-comments': (json) =>
      jsonList(json, 'items', TicketComment.fromJson),
  'helpdesk-events': (json) => jsonList(json, 'items', TicketEvent.fromJson),
  'helpdesk-attachments': (json) =>
      jsonList(json, 'items', TicketAttachment.fromJson),
  'helpdesk-categories': (json) =>
      jsonList(json, 'items', TicketCategory.fromJson),
  'admin-helpdesk-queue': (json) => Paged.fromJson(json, Ticket.fromJson),
  'admin-users': (json) => jsonList(json, 'items', UserSummary.fromJson),
};

/// Every fixture the app reads an answer shape from. A new read adds its
/// fixture here, and then needs a decoder above.
const readFixtures = [
  'auth-me',
  'organization',
  'posts-feed',
  'post-detail',
  'directory',
  'directory-profile',
  'departments',
  'notifications',
  'notifications-unread-count',
  'dashboard',
  'leave-balances',
  'leave-requests',
  'leave-request',
  'leave-approvals',
  'leave-types',
  'helpdesk-tickets',
  'helpdesk-ticket',
  'helpdesk-comments',
  'helpdesk-events',
  'helpdesk-attachments',
  'helpdesk-categories',
  'admin-helpdesk-queue',
  'admin-users',
];

void main() {
  test('every fixture the app reads has a decoder', () {
    expect(readFixtures.where((name) => !decoders.containsKey(name)), isEmpty);
  });

  group('every read fixture decodes into its Dart model', () {
    for (final MapEntry(key: name, value: decode) in decoders.entries) {
      test(name, () => expect(() => decode(contract(name)), returnsNormally));
    }
  });
}
