import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';

/// Builds the app theme from the design tokens for one brightness.
ThemeData buildTheme(StaffHubTokens tokens, Brightness brightness) {
  final scheme = ColorScheme(
    brightness: brightness,
    primary: tokens.primary,
    onPrimary: tokens.onPrimary,
    primaryContainer: tokens.primarySoft,
    onPrimaryContainer: tokens.ink,
    secondary: tokens.primary,
    onSecondary: tokens.onPrimary,
    secondaryContainer: tokens.primarySoft,
    onSecondaryContainer: tokens.ink,
    error: tokens.danger,
    onError: tokens.surface,
    surface: tokens.surface,
    onSurface: tokens.ink,
    onSurfaceVariant: tokens.inkMuted,
    surfaceContainerLowest: tokens.surface,
    surfaceContainerLow: tokens.surface,
    surfaceContainer: tokens.canvas,
    surfaceContainerHigh: tokens.canvas,
    surfaceContainerHighest: tokens.line,
    outline: tokens.line,
    outlineVariant: tokens.line,
  );
  final control = RoundedRectangleBorder(
    borderRadius: BorderRadius.circular(tokens.radiusControl),
  );
  final panel = RoundedRectangleBorder(
    borderRadius: BorderRadius.circular(tokens.radiusPanel),
    side: BorderSide(color: tokens.line),
  );
  return ThemeData(
    colorScheme: scheme,
    scaffoldBackgroundColor: tokens.canvas,
    extensions: [tokens],
    appBarTheme: AppBarTheme(
      backgroundColor: tokens.surface,
      foregroundColor: tokens.ink,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
    ),
    cardTheme: CardThemeData(
      color: tokens.surface,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: panel,
    ),
    dividerTheme: DividerThemeData(color: tokens.line, space: 1),
    // The scheme's outline is the line token, the same as an off track, so
    // an enabled off switch takes the muted ink for its thumb and outline.
    switchTheme: SwitchThemeData(
      thumbColor: _offEnabled(tokens.inkMuted),
      trackOutlineColor: _offEnabled(tokens.inkMuted),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        shape: control,
        minimumSize: const Size(64, 48),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        shape: control,
        minimumSize: const Size(64, 48),
        side: BorderSide(color: tokens.line),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        shape: control,
        minimumSize: const Size(48, 48),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: tokens.surface,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(tokens.radiusControl),
        borderSide: BorderSide(color: tokens.line),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(tokens.radiusControl),
        borderSide: BorderSide(color: tokens.line),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(tokens.radiusControl),
        borderSide: BorderSide(color: tokens.focus, width: 2),
      ),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: tokens.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(tokens.radiusOverlay),
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: tokens.surface,
      indicatorColor: tokens.primarySoft,
    ),
    navigationRailTheme: NavigationRailThemeData(
      backgroundColor: tokens.surface,
      indicatorColor: tokens.primarySoft,
    ),
  );
}

/// [color] for an enabled control that is off; the defaults otherwise.
WidgetStateProperty<Color?> _offEnabled(Color color) =>
    WidgetStateProperty.resolveWith(
      (states) =>
          states.contains(WidgetState.selected) ||
              states.contains(WidgetState.disabled)
          ? null
          : color,
    );
