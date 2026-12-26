import 'dart:async';

import 'package:flutter_test/flutter_test.dart';

import 'support/golden_comparator.dart';

/// Runs before every test file. No fonts are loaded, so text renders in the
/// test font, which looks the same on every OS.
Future<void> testExecutable(FutureOr<void> Function() testMain) async {
  if (goldenFileComparator case final LocalFileComparator local) {
    goldenFileComparator = TolerantGoldenComparator(local.basedir.resolve('_'));
  }
  await testMain();
}
