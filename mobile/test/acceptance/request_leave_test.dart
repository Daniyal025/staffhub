import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart' show Size;

import 'request_leave_flow.dart';

void main() {
  testWidgets('an employee signs in and requests leave', (tester) async {
    tester.view
      // The emulator's screen: 1080 x 1920 at 420 dpi.
      ..physicalSize = const Size(411, 731)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await requestLeaveFlow(tester);
  });
}
