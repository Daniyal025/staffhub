import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';

/// The share of pixels a golden may differ by and still pass. Icons and
/// rounded corners are smoothed a little differently on Windows, where goldens
/// are made, and on CI's Linux.
const goldenTolerance = 0.001;

/// The most a colour channel, out of 255, may differ and count as the same.
const _sameColour = 8;

/// Where two renders of the same size differ to the eye.
///
/// Windows and Linux put a line of text on a different pixel row when it falls
/// between two, so a pixel counts only when the other render has nothing like
/// it there or one row above or below.
@immutable
class GoldenDiff {
  const new _(this._differs, this._width);

  /// Compares two RGBA buffers of the same length, [width] pixels wide.
  factory between(Uint8List test, Uint8List golden, {required int width}) =>
      GoldenDiff._([
        for (var pixel = 0; pixel < test.length ~/ 4; pixel++)
          !_hasLike(test, golden, pixel, width) ||
              !_hasLike(golden, test, pixel, width),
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

  /// Whether [b] has a pixel like [a]'s [pixel] there or a row away.
  static bool _hasLike(Uint8List a, Uint8List b, int pixel, int width) {
    for (final near in [pixel, pixel - width, pixel + width]) {
      if (near < 0 || near * 4 >= b.length) continue;
      var alike = true;
      for (var channel = 0; channel < 4 && alike; channel++) {
        final by = a[pixel * 4 + channel] - b[near * 4 + channel];
        alike = by.abs() <= _sameColour;
      }
      if (alike) return true;
    }
    return false;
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
