import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';

/// The share of pixels a golden may differ by and still pass: anti-aliasing
/// differs a little between Windows, where goldens are made, and CI's Linux.
const goldenTolerance = 0.005;

/// Runs before every test file. No fonts are loaded, so text renders in the
/// test font, which looks the same on every OS.
Future<void> testExecutable(FutureOr<void> Function() testMain) async {
  if (goldenFileComparator case final LocalFileComparator local) {
    goldenFileComparator = TolerantGoldenComparator(local.basedir.resolve('_'));
  }
  await testMain();
}

/// A [LocalFileComparator] that passes up to [goldenTolerance] of changed
/// pixels.
class TolerantGoldenComparator extends LocalFileComparator {
  new(super.testFile);

  @override
  Future<bool> compare(Uint8List imageBytes, Uri golden) async {
    final result = await GoldenFileComparator.compareLists(
      imageBytes,
      await getGoldenBytes(golden),
    );
    if (result.passed || result.diffPercent <= goldenTolerance) {
      result.dispose();
      return true;
    }
    final error = await generateFailureOutput(result, golden, basedir);
    result.dispose();
    throw FlutterError(error);
  }
}
