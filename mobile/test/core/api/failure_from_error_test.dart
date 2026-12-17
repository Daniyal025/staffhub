import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';

import '../../support/fake_adapter.dart';

void main() {
  late FakeAdapter adapter;
  late Dio dio;

  setUp(() {
    adapter = FakeAdapter();
    dio = fakeDio(adapter);
  });

  Future<Failure> failureOf(Future<Object?> Function() call) async {
    final result = await guard(call);
    return switch (result) {
      Ok() => fail('expected a failure'),
      Err(:final failure) => failure,
    };
  }

  test('a problem body becomes an ApiFailure with its code', () async {
    adapter.reply('GET /x', 401, {
      'type': 'about:blank',
      'title': 'Unauthorized',
      'status': 401,
      'code': 'TOKEN_EXPIRED',
    });
    expect(
      await failureOf(() => dio.get<Object?>('/x')),
      const ApiFailure(status: 401, code: 'TOKEN_EXPIRED'),
    );
  });

  test('field errors are kept', () async {
    adapter.reply('POST /x', 400, {
      ...problem(400, 'VALIDATION_FAILED'),
      'errors': [
        {'path': 'email', 'message': 'Invalid email'},
      ],
    });
    final failure = await failureOf(() => dio.post<Object?>('/x'));
    expect((failure as ApiFailure).fieldErrors, const [
      FieldError(path: 'email', message: 'Invalid email'),
    ]);
  });

  test('timeouts and connection errors are network failures', () {
    for (final type in [
      DioExceptionType.connectionTimeout,
      DioExceptionType.connectionError,
      DioExceptionType.receiveTimeout,
    ]) {
      final error = DioException(
        requestOptions: RequestOptions(path: '/x'),
        type: type,
      );
      expect(failureFromError(error), const NetworkFailure(), reason: '$type');
    }
  });

  test('an HTML error page is an unexpected failure', () async {
    adapter.reply('GET /x', 502, '<html>Bad gateway</html>');
    expect(
      await failureOf(() => dio.get<Object?>('/x')),
      isA<UnexpectedFailure>(),
    );
  });

  test('guard returns Ok for a value and Err for a connection error', () async {
    expect(await guard(() async => 1), const Ok<int, Failure>(1));
    final result = await guard<int>(
      () => throw DioException(
        requestOptions: RequestOptions(path: '/x'),
        type: DioExceptionType.connectionError,
      ),
    );
    expect(result, const Err<int, Failure>(NetworkFailure()));
  });
}
