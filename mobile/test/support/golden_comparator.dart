import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';

/// The share of pixels a golden may differ by and still pass. Icons and
/// rounded corners are smoothed a little differently on Windows, where goldens
/// are made, and on CI's Linux.
const goldenTolerance = 0.001;

/// How far a colour channel, out of 255, may be out and count as the same.
const _sameColour = 8;

/// Where two renders of the same size differ to the eye.
///
/// When a line of text falls between two pixel rows, Windows and Linux snap or
/// blend its edges differently. So a pixel counts only when its colour is
/// outside the range the other render shows there and one row either side.
@immutable
class GoldenDiff {
  const new _(this._differs, this._width);

  /// Compares two RGBA buffers of the same length, [width] pixels wide.
  factory between(Uint8List test, Uint8List golden, {required int width}) =>
      GoldenDiff._([
        for (var pixel = 0; pixel < test.length ~/ 4; pixel++)
          !_fits(test, golden, pixel, width) ||
              !_fits(golden, test, pixel, width),
      ], width);

  final List<bool> _differs;
  final int _width;

  /// How many pixels differ.
  int get count => _differs.where((differs) => differs).length;

  /// The share of pixels that differ, from 0 to 1.
  double get share => count / _differs.length;

  /// Each run of rows that differs, with the columns it spans and its pixels.
  String get where {
    final runs = <String>[];
    final columns = <int>[];
    var top = 0;
    final height = _differs.length ~/ _width;
    for (var y = 0; y <= height; y++) {
      final row = [
        for (var x = 0; y < height && x < _width; x++)
          if (_differs[y * _width + x]) x,
      ];
      if (row.isNotEmpty) {
        if (columns.isEmpty) top = y;
        columns.addAll(row);
      } else if (columns.isNotEmpty) {
        runs.add(
          'y $top-${y - 1} x ${columns.reduce(min)}-${columns.reduce(max)} '
          '(${columns.length}px)',
        );
        columns.clear();
      }
    }
    return runs.join('; ');
  }

  /// Whether [a]'s [pixel] fits what [b] shows there and a row either side:
  /// each channel within the range those rows span.
  static bool _fits(Uint8List a, Uint8List b, int pixel, int width) {
    for (var channel = 0; channel < 4; channel++) {
      var low = 255;
      var high = 0;
      for (final near in [pixel, pixel - width, pixel + width]) {
        if (near < 0 || near * 4 >= b.length) continue;
        low = min(low, b[near * 4 + channel]);
        high = max(high, b[near * 4 + channel]);
      }
      final value = a[pixel * 4 + channel];
      if (value < low - _sameColour || value > high + _sameColour) return false;
    }
    return true;
  }
}

/// A [LocalFileComparator] that passes when no more than [goldenTolerance] of
/// the pixels differ, as [GoldenDiff] sees it.
class TolerantGoldenComparator extends LocalFileComparator {
  new(super.testFile);

  @override
  Future<bool> compare(Uint8List imageBytes, Uri golden) async {
    final goldenBytes = Uint8List.fromList(await getGoldenBytes(golden));
    final test = await _decode(imageBytes);
    final master = await _decode(goldenBytes);
    var seen = '';
    if (test.width == master.width && test.rgba.length == master.rgba.length) {
      final diff = GoldenDiff.between(
        test.rgba,
        master.rgba,
        width: test.width,
      );
      if (diff.share <= goldenTolerance) return true;
      seen =
          '\nTo the eye, ${diff.count}px '
          '(${(diff.share * 100).toStringAsFixed(2)}%) differ: ${diff.where}.';
    }
    final result = await GoldenFileComparator.compareLists(
      imageBytes,
      goldenBytes,
    );
    final error = await generateFailureOutput(result, golden, basedir);
    result.dispose();
    throw FlutterError('$error$seen');
  }
}

Future<({Uint8List rgba, int width})> _decode(Uint8List png) async {
  final codec = await ui.instantiateImageCodec(png);
  final image = (await codec.getNextFrame()).image;
  codec.dispose();
  final width = image.width;
  final bytes = await image.toByteData();
  image.dispose();
  return (rgba: bytes!.buffer.asUint8List(), width: width);
}
