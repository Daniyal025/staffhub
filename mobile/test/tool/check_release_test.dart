import 'package:flutter_test/flutter_test.dart';

import '../../tool/check_release.dart';

const Map<String, Object?> _placeholders = {
  'PRODUCT_NAME': 'StaffHub',
  'APPLICATION_ID': 'com.staffhub.mobile',
  'API_URL': 'https://app.example.com',
  'PORTAL_URL': 'https://app.example.com',
};
const Map<String, Object?> _chosen = {
  'PRODUCT_NAME': 'Rosterly',
  'APPLICATION_ID': 'com.rosterly.app',
  'API_URL': 'https://app.rosterly.com',
  'PORTAL_URL': 'https://app.rosterly.com',
};

List<String> _problems(Map<String, Object?> changes, {String? tag}) =>
    releaseProblems(
      config: {..._chosen, ...changes},
      pubspecVersion: '1.0.0+1',
      tag: tag,
    );

void main() {
  test('a release needs a chosen name, a chosen id, https addresses and a '
      'matching tag', () {
    expect(
      releaseProblems(
        config: _placeholders,
        pubspecVersion: '1.0.0+1',
        tag: 'v1.0.1',
      ),
      [
        'PRODUCT_NAME is still "StaffHub"',
        'APPLICATION_ID still contains "staffhub"',
        'API_URL is a placeholder',
        'PORTAL_URL is a placeholder',
        'tag v1.0.1 does not match version 1.0.0',
      ],
    );
    expect(_problems({}, tag: 'v1.0.0'), isEmpty);
  });

  test('a dry run has no tag to match', () {
    expect(_problems({}), isEmpty);
  });

  test('a missing or empty setting is named', () {
    expect(_problems({'PRODUCT_NAME': ' ', 'API_URL': null}), [
      'PRODUCT_NAME is missing',
      'API_URL is missing',
    ]);
  });

  test('an address must be https, public and without a path', () {
    expect(_problems({'API_URL': 'http://app.rosterly.com'}), [
      'API_URL is not https',
    ]);
    expect(_problems({'API_URL': 'https://localhost:4000'}), [
      'API_URL is a placeholder',
    ]);
    expect(_problems({'PORTAL_URL': 'https://app.rosterly.com/w'}), [
      'PORTAL_URL must be an origin, without a path',
    ]);
  });

  test('an application id the Play store refuses is caught', () {
    for (final id in [
      'com.example.app',
      'rosterly',
      'com.1app',
      'com.my-app',
    ]) {
      expect(_problems({'APPLICATION_ID': id}), [
        'APPLICATION_ID "$id" is not one Play accepts',
      ], reason: id);
    }
  });

  test('a version needs a build number', () {
    expect(
      releaseProblems(config: _chosen, pubspecVersion: '1.0.0', tag: null),
      ['version 1.0.0 has no build number'],
    );
  });
}
