import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/json.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';
import 'package:staffhub_mobile/features/directory/models/department.dart';
import 'package:staffhub_mobile/features/directory/models/person.dart';
import 'package:staffhub_mobile/features/home/models/dashboard.dart';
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
};

void main() {
  group('every read fixture decodes into its Dart model', () {
    for (final MapEntry(key: name, value: decode) in decoders.entries) {
      test(name, () => expect(() => decode(contract(name)), returnsNormally));
    }
  });
}
