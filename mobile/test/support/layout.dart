import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

/// A short landscape phone with text at twice its size: the screen that
/// leaves a fixed header no room.
void useCrampedLandscape(WidgetTester tester) {
  tester.view
    ..physicalSize = const Size(640, 360)
    ..devicePixelRatio = 1;
  tester.platformDispatcher.textScaleFactorTestValue = 2;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
}

/// The screen's main vertical list.
Finder mainList() => find
    .byWidgetPredicate(
      (widget) =>
          widget is Scrollable && widget.axisDirection == AxisDirection.down,
    )
    .last;

/// Scrolls the main list until [target] is on screen.
Future<void> scrollTo(WidgetTester tester, Finder target) async {
  await tester.scrollUntilVisible(target, 60, scrollable: mainList());
  await tester.pumpAndSettle();
  expect(target, findsOneWidget);
}
