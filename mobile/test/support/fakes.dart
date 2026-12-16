import 'package:staffhub_mobile/core/clock/clock.dart';
import 'package:staffhub_mobile/core/storage/theme_prefs.dart';
import 'package:staffhub_mobile/core/storage/token_store.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';

class MemoryTokenStore implements TokenStore {
  new([this.token]);

  String? token;
  int reads = 0;

  @override
  Future<String?> readRefreshToken() async {
    reads++;
    return token;
  }

  @override
  Future<void> writeRefreshToken(String token) async => this.token = token;

  @override
  Future<void> clear() async => token = null;
}

class MemoryWorkspacePrefs implements WorkspacePrefs {
  new([this.workspace]);

  RememberedWorkspace? workspace;

  @override
  Future<RememberedWorkspace?> read() async => workspace;

  @override
  Future<void> write(RememberedWorkspace workspace) async =>
      this.workspace = workspace;

  @override
  Future<void> clear() async => workspace = null;
}

class MemoryDemoSessionStore implements DemoSessionStore {
  new([this.slug]);

  String? slug;

  @override
  Future<String?> readSlug() async => slug;

  @override
  Future<void> writeSlug(String slug) async => this.slug = slug;

  @override
  Future<void> clear() async => slug = null;
}

/// The session body the API sends a mobile client.
Map<String, Object?> sessionBody({
  String access = 'access-1',
  String refresh = 'refresh-1',
  String role = 'employee',
}) => {
  'user': {
    'id': '2672652e-205e-4d37-8a21-5f370c74195d',
    'email': 'employee@staffhub.test',
    'fullName': 'Sam Rivera',
    'role': role,
    'departmentId': null,
    'jobTitle': 'Service Desk Analyst',
    'avatarUrl': null,
  },
  'accessToken': access,
  'accessTokenExpiresAt': '2026-12-16T10:15:00.000Z',
  'refreshToken': refresh,
  'refreshTokenExpiresAt': '2026-12-23T10:00:00.000Z',
};

/// A clock that stays where the test puts it.
class FixedClock implements Clock {
  new(this.time);

  DateTime time;

  @override
  DateTime now() => time;
}

class MemoryThemePrefs implements ThemePrefs {
  new([this.choice = AppThemeChoice.system]);

  AppThemeChoice choice;

  @override
  AppThemeChoice read() => choice;

  @override
  Future<void> write(AppThemeChoice choice) async => this.choice = choice;
}

/// A token store whose platform storage fails, as after a backup restored
/// onto another phone.
class BrokenTokenStore implements TokenStore {
  @override
  Future<String?> readRefreshToken() async =>
      throw Exception('storage cannot be read');

  @override
  Future<void> writeRefreshToken(String token) async =>
      throw Exception('storage cannot be written');

  @override
  Future<void> clear() async => throw Exception('storage cannot be cleared');
}
