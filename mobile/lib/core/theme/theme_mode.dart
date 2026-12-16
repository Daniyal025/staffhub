import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/storage/theme_prefs.dart';

/// The app's light, dark or system appearance.
class ThemeModeNotifier extends Notifier<AppThemeChoice> {
  @override
  AppThemeChoice build() => ref.watch(themePrefsProvider).read();

  /// Stores [choice] first, then shows it.
  Future<void> choose(AppThemeChoice choice) async {
    await ref.read(themePrefsProvider).write(choice);
    state = choice;
  }
}

final NotifierProvider<ThemeModeNotifier, AppThemeChoice> themeChoiceProvider =
    NotifierProvider<ThemeModeNotifier, AppThemeChoice>(ThemeModeNotifier.new);

/// The [ThemeMode] for the person's choice.
final Provider<ThemeMode> themeModeProvider = Provider<ThemeMode>(
  (ref) => switch (ref.watch(themeChoiceProvider)) {
    AppThemeChoice.system => ThemeMode.system,
    AppThemeChoice.light => ThemeMode.light,
    AppThemeChoice.dark => ThemeMode.dark,
  },
);
