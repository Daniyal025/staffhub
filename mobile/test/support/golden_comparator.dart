import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';

/// The share of pixels a golden may differ by and still pass: anti-aliasing
/// differs a little between Windows, where goldens are made, and CI's Linux.
const goldenTolerance = 0.005;

/// How far apart two renders of the same size are, by the largest difference
/// in any one colour channel of each pixel.
@immutable
class GoldenDiff {
  const new _(this._sizes);

  /// Compares two RGBA buffers of the same length.
  factory between(Uint8List test, Uint8List golden) {
    final sizes = List.filled(256, 0);
    for (var i = 0; i < test.length; i += 4) {
      var largest = 0;
      for (var channel = i; channel < i + 4; channel++) {
        largest = max(largest, (test[channel] - golden[channel]).abs());
      }
      sizes[largest]++;
    }
    return GoldenDiff._(sizes);
  }

  /// How many pixels differ by each amount, 0 to 255.
  final List<int> _sizes;

  int get _total => _sizes.fold(0, (sum, count) => sum + count);

  /// How many pixels differ by more than [levels].
  int over(int levels) =>
      _sizes.skip(levels + 1).fold(0, (sum, count) => sum + count);

  /// The share of pixels that differ by more than [levels].
  double shareOver(int levels) => over(levels) / _total;

  @override
  String toString() => [
    for (final levels in const [0, 2, 8, 16, 32, 64, 128])
      '${over(levels)}px by more than $levels',
  ].join(', ');
}

Future<Uint8List> _rgba(Uint8List png) async {
  final codec = await ui.instantiateImageCodec(png);
  final image = (await codec.getNextFrame()).image;
  codec.dispose();
  final bytes = await image.toByteData();
  image.dispose();
  return bytes!.buffer.asUint8List();
}

/// A [LocalFileComparator] that passes up to [goldenTolerance] of changed
/// pixels.
class TolerantGoldenComparator extends LocalFileComparator {
  new(super.testFile);

  @override
  Future<bool> compare(Uint8List imageBytes, Uri golden) async {
    final goldenBytes = Uint8List.fromList(await getGoldenBytes(golden));
    final result = await GoldenFileComparator.compareLists(
      imageBytes,
      goldenBytes,
    );
    if (result.passed || result.diffPercent <= goldenTolerance) {
      result.dispose();
      return true;
    }
    final error = await generateFailureOutput(result, golden, basedir);
    result.dispose();
    final test = await _rgba(imageBytes);
    final master = await _rgba(goldenBytes);
    final sizes = test.length == master.length
        ? '\nOut of 255: ${GoldenDiff.between(test, master)}.'
        : '';
    throw FlutterError('$error$sizes');
  }
}
