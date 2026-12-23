import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/features/leave/request_form_notifier.dart';

import '../../support/fake_adapter.dart';
import '../../support/leave.dart';

void main() {
  late FakeAdapter adapter;
  late ProviderContainer container;

  setUp(() {
    adapter = FakeAdapter();
    container = ProviderContainer.test(
      overrides: [apiDioProvider.overrideWithValue(fakeDio(adapter))],
    )..listen(requestFormProvider, (_, _) {});
  });

  RequestFormNotifier form() => container.read(requestFormProvider.notifier);
  RequestFormState state() => container.read(requestFormProvider);

  test('a stale count never replaces a newer one', () async {
    adapter.on('GET /api/v1/leave/working-days', (options) {
      final end = options.uri.queryParameters['endDate'];
      return end == '2027-03-05'
          ? const FakeReply(
              200,
              body: {'workingDays': 3},
              delay: Duration(milliseconds: 500),
            )
          : const FakeReply(200, body: {'workingDays': 6});
    });
    form()
      ..setRange(DateTime(2027, 3, 3), DateTime(2027, 3, 5))
      ..setRange(DateTime(2027, 3, 3), DateTime(2027, 3, 10));
    await Future<void>.delayed(const Duration(milliseconds: 800));
    expect(state().workingDays, const AsyncData<num>(6));
  });

  test('choosing a multi-day range turns half day off', () {
    adapter.reply('GET /api/v1/leave/working-days', 200, {'workingDays': 1});
    form()
      ..setRange(DateTime(2027, 3, 3), DateTime(2027, 3, 3))
      ..setHalfDay(true);
    expect(state().halfDay, isTrue);
    form().setRange(DateTime(2027, 3, 3), DateTime(2027, 3, 5));
    expect(state().halfDay, isFalse);
    form().setHalfDay(true);
    expect(state().halfDay, isFalse);
  });

  test('submit twice while sending posts once', () async {
    adapter
      ..reply('GET /api/v1/leave/working-days', 200, {'workingDays': 3})
      ..on(
        'POST /api/v1/leave/requests',
        (_) => FakeReply(
          201,
          body: pendingRequest(),
          delay: const Duration(milliseconds: 100),
        ),
      );
    form()
      ..setType('09e739d0-44e6-473a-bf86-830efc65694a')
      ..setRange(DateTime(2027, 3, 3), DateTime(2027, 3, 5));
    final first = form().submit();
    final second = form().submit();
    expect(await second, isNull);
    expect(await first, isNotNull);
    expect(adapter.count('POST /api/v1/leave/requests'), 1);
  });

  test('a changed half day counts again', () async {
    adapter.on(
      'GET /api/v1/leave/working-days',
      (options) => FakeReply(
        200,
        body: {
          'workingDays': options.uri.queryParameters['halfDay'] == 'true'
              ? 0.5
              : 1,
        },
      ),
    );
    form().setRange(DateTime(2027, 3, 3), DateTime(2027, 3, 3));
    await Future<void>.delayed(const Duration(milliseconds: 50));
    form().setHalfDay(true);
    await Future<void>.delayed(const Duration(milliseconds: 50));
    expect(state().workingDays, const AsyncData<num>(0.5));
  });
}
