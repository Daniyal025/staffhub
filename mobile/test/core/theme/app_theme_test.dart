import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/theme/app_theme.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';

void main() {
  for (final (tokens, brightness) in [
    (StaffHubTokens.light, Brightness.light),
    (StaffHubTokens.dark, Brightness.dark),
  ]) {
    test('an off switch shows its thumb against its track '
        '(${brightness.name})', () {
      final theme = buildTheme(tokens, brightness);
      const off = <WidgetState>{};
      // What Switch paints when the theme leaves a colour unset.
      final thumb =
          theme.switchTheme.thumbColor?.resolve(off) ??
          theme.colorScheme.outline;
      final track =
          theme.switchTheme.trackColor?.resolve(off) ??
          theme.colorScheme.surfaceContainerHighest;
      expect(thumb, isNot(track));
    });
  }
}
