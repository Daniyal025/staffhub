import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';

/// The person's appearance choice.
enum AppThemeChoice { system, light, dark }

/// Remembers the appearance choice on this device.
abstract interface class ThemePrefs {
  AppThemeChoice read();
  Future<void> write(AppThemeChoice choice);
}

class SharedPrefsThemePrefs implements ThemePrefs {
  const new(this._prefs);

  static const _key = 'staffhub.theme';
  final SharedPreferences _prefs;

  @override
  AppThemeChoice read() => AppThemeChoice.values.firstWhere(
    (choice) => choice.name == _prefs.getString(_key),
    orElse: () => AppThemeChoice.system,
  );

  @override
  Future<void> write(AppThemeChoice choice) =>
      _prefs.setString(_key, choice.name);
}

final themePrefsProvider = Provider<ThemePrefs>(
  (ref) => SharedPrefsThemePrefs(ref.watch(sharedPreferencesProvider)),
);
