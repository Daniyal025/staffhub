import 'dart:convert';
import 'dart:io';

import 'package:flutter/painting.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';

Color _hex(String value) =>
    Color(int.parse('FF${value.substring(1)}', radix: 16));

void main() {
  final json = jsonDecode(
    File('../design/tokens.json').readAsStringSync(),
  ) as Map<String, Object?>;
  final colors = json['color']! as Map<String, Object?>;

  Map<String, Color> colorsOf(StaffHubTokens t) => {
    'canvas': t.canvas,
    'surface': t.surface,
    'ink': t.ink,
    'ink-muted': t.inkMuted,
    'line': t.line,
    'primary': t.primary,
    'on-primary': t.onPrimary,
    'primary-soft': t.primarySoft,
    'success': t.success,
    'warning': t.warning,
    'danger': t.danger,
    'focus': t.focus,
  };

  test('light and dark tokens equal design/tokens.json', () {
    for (final (mode, tokens) in [
      ('light', StaffHubTokens.light),
      ('dark', StaffHubTokens.dark),
    ]) {
      final expected = colors[mode]! as Map<String, Object?>;
      final actual = colorsOf(tokens);
      expect(actual.keys.toSet(), expected.keys.toSet(), reason: mode);
      for (final MapEntry(:key, :value) in expected.entries) {
        expect(actual[key], _hex(value! as String), reason: '$mode $key');
      }
      final radius = json['radius']! as Map<String, Object?>;
      expect(tokens.radiusControl, radius['control']);
      expect(tokens.radiusPanel, radius['panel']);
      expect(tokens.radiusOverlay, radius['overlay']);
      final space = json['space']! as Map<String, Object?>;
      expect(tokens.spaceUnit, space['unit']);
      expect(tokens.spacePanel, space['panel']);
      expect(tokens.gutter, space['gutter']);
      expect(tokens.gutterNarrow, space['gutterNarrow']);
      expect(tokens.section, space['section']);
    }
  });
}
