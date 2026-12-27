import 'package:flutter_test/flutter_test.dart';

import '../../tool/check_permissions.dart';

const _manifest = '''
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.rosterly.app">
    <!-- <uses-permission android:name="android.permission.CAMERA" /> -->
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission-sdk-23 android:name="android.permission.VIBRATE" />
    <uses-permission
        android:name="com.rosterly.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION" />
</manifest>''';

const _expected = r'''
# The API.
android.permission.INTERNET
android.permission.VIBRATE
${applicationId}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION
''';

void main() {
  test('the expected permissions match, whatever the application id is', () {
    final diff = diffPermissions(
      mergedManifestXml: _manifest,
      expected: _expected,
    );
    expect(diff.added, isEmpty);
    expect(diff.missing, isEmpty);
  });

  test('a permission a plugin adds is reported, and so is one that '
      'disappears', () {
    final diff = diffPermissions(
      mergedManifestXml: _manifest.replaceFirst(
        'permission.INTERNET"',
        'permission.READ_CONTACTS"',
      ),
      expected: _expected,
    );
    expect(diff.added, ['android.permission.READ_CONTACTS']);
    expect(diff.missing, ['android.permission.INTERNET']);
  });
}
