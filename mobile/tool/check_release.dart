import 'dart:convert';
import 'dart:io';

/// What a store release needs that a test build does not. Run from `mobile/`:
///
///     dart run tool/check_release.dart --tag v1.0.0
///     dart run tool/check_release.dart --dry-run
///
/// A dry run reports the same problems as warnings and succeeds.
void main(List<String> arguments) {
  final dryRun = arguments.contains('--dry-run');
  final tagAt = arguments.indexOf('--tag');
  final tag = tagAt >= 0 ? arguments.elementAtOrNull(tagAt + 1) : null;
  if (!dryRun && tag == null) {
    stderr.writeln('Give --tag vX.Y.Z or --dry-run');
    exitCode = 64;
    return;
  }

  final version = RegExp(
    r'^version:\s*(\S+)',
    multiLine: true,
  ).firstMatch(File('pubspec.yaml').readAsStringSync())!.group(1)!;
  final config = jsonDecode(
    File('config/release.json').readAsStringSync(),
  ) as Map<String, Object?>;
  final problems = releaseProblems(
    config: config,
    pubspecVersion: version,
    tag: tag,
  );
  for (final problem in problems) {
    stdout.writeln('::${dryRun ? 'warning' : 'error'}::$problem');
  }
  if (problems.isEmpty) stdout.writeln('Version $version is ready to release');
  if (problems.isNotEmpty && !dryRun) exitCode = 1;
}

final _applicationId = RegExp(
  r'^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$',
);

/// Hosts that only exist in examples, tests and on this computer.
final _placeholderHost = RegExp(
  r'(^|\.)(example(\.(com|org|net))?|test|invalid|localhost)$|^[\d.]+$|:',
);

/// Everything that must be fixed before [config] can go to the store, or an
/// empty list. A [tag] must name the version; a dry run has none.
List<String> releaseProblems({
  required Map<String, Object?> config,
  required String pubspecVersion,
  required String? tag,
}) {
  final problems = <String>[];

  String? setting(String name) {
    final value = config[name];
    if (value is String && value.trim().isNotEmpty) return value.trim();
    problems.add('$name is missing');
    return null;
  }

  if (setting('PRODUCT_NAME') == 'StaffHub') {
    problems.add('PRODUCT_NAME is still "StaffHub"');
  }

  final id = setting('APPLICATION_ID');
  if (id != null) {
    if (id.toLowerCase().contains('staffhub')) {
      problems.add('APPLICATION_ID still contains "staffhub"');
    } else if (!_applicationId.hasMatch(id) || id.startsWith('com.example.')) {
      problems.add('APPLICATION_ID "$id" is not one Play accepts');
    }
  }

  for (final name in ['API_URL', 'PORTAL_URL']) {
    final value = setting(name);
    if (value == null) continue;
    final uri = Uri.tryParse(value);
    if (uri == null || uri.scheme != 'https' || uri.host.isEmpty) {
      problems.add('$name is not https');
    } else if (_placeholderHost.hasMatch(uri.host)) {
      problems.add('$name is a placeholder');
    } else if (uri.toString() != uri.origin) {
      problems.add('$name must be an origin, without a path');
    }
  }

  final [version, ...build] = pubspecVersion.split('+');
  if (build.isEmpty) problems.add('version $version has no build number');
  if (tag != null && tag != 'v$version') {
    problems.add('tag $tag does not match version $version');
  }
  return problems;
}
