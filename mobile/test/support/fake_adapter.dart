import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';

/// One scripted answer.
class FakeReply {
  const new(this.status, {this.body, this.delay, this.contentType});

  final int status;
  final Object? body;
  final Duration? delay;
  final String? contentType;
}

/// A request the adapter saw.
class SeenRequest {
  const new(this.method, this.uri, this.headers, this.data);

  final String method;
  final Uri uri;
  final Map<String, dynamic> headers;
  final Object? data;

  String get key => '$method ${uri.path}';
}

typedef FakeHandler = FakeReply Function(RequestOptions options);

/// Answers dio requests from a script keyed by `METHOD /path`.
class FakeAdapter implements HttpClientAdapter {
  final Map<String, FakeHandler> _handlers = {};
  final List<SeenRequest> requests = [];

  /// Scripts `key` (for example `GET /api/v1/posts`) to answer with [handler].
  void on(String key, FakeHandler handler) => _handlers[key] = handler;

  /// Scripts a fixed answer.
  void reply(String key, int status, [Object? body]) =>
      on(key, (_) => FakeReply(status, body: body));

  int count(String key) => requests.where((r) => r.key == key).length;

  List<SeenRequest> seen(String key) =>
      requests.where((r) => r.key == key).toList();

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final seen = SeenRequest(
      options.method,
      options.uri,
      Map.of(options.headers),
      options.data,
    );
    requests.add(seen);
    final handler = _handlers[seen.key];
    if (handler == null) {
      throw StateError('No fake answer for ${seen.key}');
    }
    final reply = handler(options);
    if (reply.delay != null) await Future<void>.delayed(reply.delay!);
    final body = reply.body;
    final text = body == null
        ? ''
        : body is String
        ? body
        : jsonEncode(body);
    final type =
        reply.contentType ??
        (body is String
            ? 'text/html'
            : reply.status >= 400
            ? 'application/problem+json'
            : 'application/json');
    return ResponseBody.fromString(
      text,
      reply.status,
      headers: {
        Headers.contentTypeHeader: [type],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

/// A dio with [adapter], pointed at the local API.
Dio fakeDio(FakeAdapter adapter) => Dio(
  BaseOptions(
    baseUrl: 'http://localhost:4000',
    headers: {'X-Client-Type': 'mobile'},
  ),
)..httpClientAdapter = adapter;

/// A problem+json body.
Map<String, Object?> problem(int status, String code, {String? detail}) => {
  'type': 'about:blank',
  'title': 'Error',
  'status': status,
  'code': code,
  'detail': ?detail,
};
