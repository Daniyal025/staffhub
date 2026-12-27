import 'dart:io';

import 'package:xml/xml.dart';

/// Compares the permissions a release asks for, plugins' included, with the
/// ones it is known to need. Run from `mobile/`, after a release build:
///
///     dart run tool/check_permissions.dart path/to/merged/AndroidManifest.xml
void main(List<String> arguments) {
  if (arguments.length != 1) {
    stderr.writeln('Give the path of the merged AndroidManifest.xml');
    exitCode = 64;
    return;
  }
  final diff = diffPermissions(
    mergedManifestXml: File(arguments.single).readAsStringSync(),
    expected: File('android/expected-permissions.txt').readAsStringSync(),
  );
  for (final name in diff.added) {
    stdout.writeln('::error::New permission: $name');
  }
  for (final name in diff.missing) {
    stdout.writeln('::error::Permission no longer asked for: $name');
  }
  if (diff.added.isEmpty && diff.missing.isEmpty) {
    stdout.writeln('Permissions are as expected');
  } else {
    stdout.writeln(
      'Remove it, or explain it in android/expected-permissions.txt and '
      'update docs/play/data-safety.md',
    );
    exitCode = 1;
  }
}

/// Permissions in the build but not expected, and expected but not in it.
typedef PermissionDiff = ({List<String> added, List<String> missing});

const _android = 'http://schemas.android.com/apk/res/android';

/// [expected] has one permission a line. `#` starts a comment, and
/// `${applicationId}` stands for the app's own id.
PermissionDiff diffPermissions({
  required String mergedManifestXml,
  required String expected,
}) {
  final manifest = XmlDocument.parse(mergedManifestXml).rootElement;
  final asked = {
    for (final element in manifest.childElements)
      if (element.name.local.startsWith('uses-permission'))
        ?element.getAttribute('name', namespaceUri: _android),
  };
  final known = {
    for (final line in expected.split('\n'))
      if (line.split('#').first.trim() case final name when name.isNotEmpty)
        name.replaceAll(
          r'${applicationId}',
          manifest.getAttribute('package') ?? '',
        ),
  };
  return (
    added: asked.difference(known).toList()..sort(),
    missing: known.difference(asked).toList()..sort(),
  );
}
