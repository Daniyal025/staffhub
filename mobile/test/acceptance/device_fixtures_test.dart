import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

import '../support/contracts.dart';
import 'device_fixtures.dart';

/// The fixtures the request-leave story reads, which a device run carries in
/// `device_fixtures.dart` because it cannot read the API's files.
const deviceFixtureNames = [
  'organization',
  'dashboard',
  'posts-feed',
  'leave-balances',
  'leave-types',
  'leave-requests',
];

const _copy = 'test/acceptance/device_fixtures.dart';
const _test = 'test/acceptance/device_fixtures_test.dart';

String _render() {
  final out = StringBuffer()
    ..writeln('// The API contract fixtures the request-leave story reads, for')
    ..writeln("// runs on a device. Don't edit: regenerate with")
    ..writeln('//   UPDATE_DEVICE_FIXTURES=1 flutter test $_test')
    ..writeln(r'// Raw strings keep any $ or backslash in the JSON as it is.')
    ..writeln('// ignore_for_file: unnecessary_raw_strings')
    ..writeln()
    ..writeln('const deviceFixtures = <String, String>{');
  for (final name in deviceFixtureNames) {
    final json = jsonEncode(jsonDecode(contractSource(name)));
    out.writeln("  '$name': r'''$json''',");
  }
  out.writeln('};');
  return out.toString();
}

void main() {
  test("the device copy of the fixtures matches the API's", () {
    if (Platform.environment['UPDATE_DEVICE_FIXTURES'] == '1') {
      File(_copy).writeAsStringSync(_render());
      return;
    }
    expect(deviceFixtures.keys, deviceFixtureNames);
    for (final name in deviceFixtureNames) {
      expect(
        jsonDecode(deviceFixtures[name]!),
        contract(name),
        reason:
            '$name changed: run UPDATE_DEVICE_FIXTURES=1 flutter test $_test',
      );
    }
  });
}
