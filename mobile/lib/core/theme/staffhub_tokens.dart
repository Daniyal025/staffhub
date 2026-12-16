import 'dart:ui' show lerpDouble;

import 'package:material_ui/material_ui.dart';

/// The design tokens from `design/tokens.json`, shared with the web portal.
///
/// A test compares these values with the JSON file, so a token change lands in
/// both clients.
@immutable
class StaffHubTokens extends ThemeExtension<StaffHubTokens> {
  const new({
    required this.canvas,
    required this.surface,
    required this.ink,
    required this.inkMuted,
    required this.line,
    required this.primary,
    required this.onPrimary,
    required this.primarySoft,
    required this.success,
    required this.warning,
    required this.danger,
    required this.focus,
    this.radiusControl = 6,
    this.radiusPanel = 10,
    this.radiusOverlay = 12,
    this.spaceUnit = 4,
    this.spacePanel = 24,
    this.gutter = 32,
    this.gutterNarrow = 16,
    this.section = 32,
  });

  static const StaffHubTokens light = StaffHubTokens(
    canvas: Color(0xFFF3F5F7),
    surface: Color(0xFFFFFFFF),
    ink: Color(0xFF17202B),
    inkMuted: Color(0xFF5A6675),
    line: Color(0xFFD8DEE5),
    primary: Color(0xFF2F3FA0),
    onPrimary: Color(0xFFFFFFFF),
    primarySoft: Color(0xFFE7E9F8),
    success: Color(0xFF1E7A4C),
    warning: Color(0xFF9A5B00),
    danger: Color(0xFFB3261E),
    focus: Color(0xFF2F3FA0),
  );

  static const StaffHubTokens dark = StaffHubTokens(
    canvas: Color(0xFF10151D),
    surface: Color(0xFF171E28),
    ink: Color(0xFFE6EAF0),
    inkMuted: Color(0xFF9AA6B4),
    line: Color(0xFF2A3442),
    primary: Color(0xFF9AA5F5),
    onPrimary: Color(0xFF10151D),
    primarySoft: Color(0xFF232B4A),
    success: Color(0xFF5CC08A),
    warning: Color(0xFFE3A43A),
    danger: Color(0xFFF08A80),
    focus: Color(0xFF9AA5F5),
  );

  final Color canvas;
  final Color surface;
  final Color ink;
  final Color inkMuted;
  final Color line;
  final Color primary;
  final Color onPrimary;
  final Color primarySoft;
  final Color success;
  final Color warning;
  final Color danger;
  final Color focus;
  final double radiusControl;
  final double radiusPanel;
  final double radiusOverlay;
  final double spaceUnit;
  final double spacePanel;
  final double gutter;
  final double gutterNarrow;
  final double section;

  @override
  StaffHubTokens copyWith({
    Color? canvas,
    Color? surface,
    Color? ink,
    Color? inkMuted,
    Color? line,
    Color? primary,
    Color? onPrimary,
    Color? primarySoft,
    Color? success,
    Color? warning,
    Color? danger,
    Color? focus,
  }) => StaffHubTokens(
    canvas: canvas ?? this.canvas,
    surface: surface ?? this.surface,
    ink: ink ?? this.ink,
    inkMuted: inkMuted ?? this.inkMuted,
    line: line ?? this.line,
    primary: primary ?? this.primary,
    onPrimary: onPrimary ?? this.onPrimary,
    primarySoft: primarySoft ?? this.primarySoft,
    success: success ?? this.success,
    warning: warning ?? this.warning,
    danger: danger ?? this.danger,
    focus: focus ?? this.focus,
    radiusControl: radiusControl,
    radiusPanel: radiusPanel,
    radiusOverlay: radiusOverlay,
    spaceUnit: spaceUnit,
    spacePanel: spacePanel,
    gutter: gutter,
    gutterNarrow: gutterNarrow,
    section: section,
  );

  @override
  StaffHubTokens lerp(StaffHubTokens? other, double t) {
    if (other == null) return this;
    Color c(Color a, Color b) => Color.lerp(a, b, t)!;
    double d(double a, double b) => lerpDouble(a, b, t)!;
    return StaffHubTokens(
      canvas: c(canvas, other.canvas),
      surface: c(surface, other.surface),
      ink: c(ink, other.ink),
      inkMuted: c(inkMuted, other.inkMuted),
      line: c(line, other.line),
      primary: c(primary, other.primary),
      onPrimary: c(onPrimary, other.onPrimary),
      primarySoft: c(primarySoft, other.primarySoft),
      success: c(success, other.success),
      warning: c(warning, other.warning),
      danger: c(danger, other.danger),
      focus: c(focus, other.focus),
      radiusControl: d(radiusControl, other.radiusControl),
      radiusPanel: d(radiusPanel, other.radiusPanel),
      radiusOverlay: d(radiusOverlay, other.radiusOverlay),
      spaceUnit: d(spaceUnit, other.spaceUnit),
      spacePanel: d(spacePanel, other.spacePanel),
      gutter: d(gutter, other.gutter),
      gutterNarrow: d(gutterNarrow, other.gutterNarrow),
      section: d(section, other.section),
    );
  }

  @override
  bool operator ==(Object other) =>
      other is StaffHubTokens &&
      other.canvas == canvas &&
      other.surface == surface &&
      other.ink == ink &&
      other.inkMuted == inkMuted &&
      other.line == line &&
      other.primary == primary &&
      other.onPrimary == onPrimary &&
      other.primarySoft == primarySoft &&
      other.success == success &&
      other.warning == warning &&
      other.danger == danger &&
      other.focus == focus &&
      other.radiusControl == radiusControl &&
      other.radiusPanel == radiusPanel &&
      other.radiusOverlay == radiusOverlay &&
      other.spaceUnit == spaceUnit &&
      other.spacePanel == spacePanel &&
      other.gutter == gutter &&
      other.gutterNarrow == gutterNarrow &&
      other.section == section;

  @override
  int get hashCode => Object.hashAll([
    canvas,
    surface,
    ink,
    inkMuted,
    line,
    primary,
    onPrimary,
    primarySoft,
    success,
    warning,
    danger,
    focus,
    radiusControl,
    radiusPanel,
    radiusOverlay,
    spaceUnit,
    spacePanel,
    gutter,
    gutterNarrow,
    section,
  ]);
}

/// Reads the StaffHub tokens of the nearest theme.
extension StaffHubTokensOf on BuildContext {
  StaffHubTokens get tokens =>
      Theme.of(this).extension<StaffHubTokens>() ?? StaffHubTokens.light;
}
