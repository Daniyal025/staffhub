import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';

import '../../support/pump_app.dart';

void main() {
  testWidgets('an error shows the message and Try again retries', (
    tester,
  ) async {
    var retries = 0;
    await pumpApp(
      tester,
      Scaffold(
        body: AsyncBody<List<int>>(
          value: const AsyncError(NetworkFailure(), StackTrace.empty),
          data: (items) => Text('${items.length}'),
          onRetry: () => retries++,
        ),
      ),
    );
    expect(
      find.text("Can't reach StaffHub. Check your connection and try again."),
      findsOneWidget,
    );
    await tester.tap(find.text('Try again'));
    expect(retries, 1);
  });

  testWidgets('empty data shows the empty widget', (tester) async {
    await pumpApp(
      tester,
      Scaffold(
        body: AsyncBody<List<int>>(
          value: const AsyncData([]),
          data: (items) => Text('${items.length}'),
          onRetry: () {},
          isEmpty: (items) => items.isEmpty,
          empty: const Text('Nothing here'),
        ),
      ),
    );
    expect(find.text('Nothing here'), findsOneWidget);
  });
}
