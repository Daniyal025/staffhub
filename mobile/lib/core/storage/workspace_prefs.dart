import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Overridden in `main()` with the loaded instance.
final sharedPreferencesProvider = Provider<SharedPreferences>(
  (ref) =>
      throw UnimplementedError('sharedPreferencesProvider is set in main()'),
);

/// The workspace the person last signed in to.
@immutable
class RememberedWorkspace {
  const new({required this.slug, required this.name});

  final String slug;
  final String name;

  @override
  bool operator ==(Object other) =>
      other is RememberedWorkspace && other.slug == slug && other.name == name;

  @override
  int get hashCode => Object.hash(slug, name);
}

/// Remembers the last workspace, so the next launch opens its sign-in.
abstract interface class WorkspacePrefs {
  Future<RememberedWorkspace?> read();
  Future<void> write(RememberedWorkspace workspace);
  Future<void> clear();
}

class SharedPrefsWorkspacePrefs implements WorkspacePrefs {
  const new(this._prefs);

  static const _slug = 'staffhub.workspace.slug';
  static const _name = 'staffhub.workspace.name';
  final SharedPreferences _prefs;

  @override
  Future<RememberedWorkspace?> read() async {
    final slug = _prefs.getString(_slug);
    final name = _prefs.getString(_name);
    if (slug == null || name == null) return null;
    return RememberedWorkspace(slug: slug, name: name);
  }

  @override
  Future<void> write(RememberedWorkspace workspace) async {
    await _prefs.setString(_slug, workspace.slug);
    await _prefs.setString(_name, workspace.name);
  }

  @override
  Future<void> clear() async {
    await _prefs.remove(_slug);
    await _prefs.remove(_name);
  }
}

final workspacePrefsProvider = Provider<WorkspacePrefs>(
  (ref) => SharedPrefsWorkspacePrefs(ref.watch(sharedPreferencesProvider)),
);

/// The slug of a signed-in demo. Demos close within a day, so they are kept
/// apart from the remembered workspace.
abstract interface class DemoSessionStore {
  Future<String?> readSlug();
  Future<void> writeSlug(String slug);
  Future<void> clear();
}

class SharedPrefsDemoSessionStore implements DemoSessionStore {
  const new(this._prefs);

  static const _key = 'staffhub.demo.slug';
  final SharedPreferences _prefs;

  @override
  Future<String?> readSlug() async => _prefs.getString(_key);

  @override
  Future<void> writeSlug(String slug) => _prefs.setString(_key, slug);

  @override
  Future<void> clear() => _prefs.remove(_key);
}

final demoSessionStoreProvider = Provider<DemoSessionStore>(
  (ref) => SharedPrefsDemoSessionStore(ref.watch(sharedPreferencesProvider)),
);
