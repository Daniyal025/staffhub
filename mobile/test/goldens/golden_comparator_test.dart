import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';

import '../support/golden_comparator.dart';

void main() {
  test('a diff counts each pixel once, by its largest channel', () {
    final golden = Uint8List.fromList([
      ...[10, 10, 10, 255],
      ...[10, 10, 10, 255],
      ...[10, 10, 10, 255],
      ...[10, 10, 10, 255],
    ]);
    final test = Uint8List.fromList([
      ...[10, 10, 10, 255],
      ...[11, 12, 10, 255],
      ...[10, 60, 11, 255],
      ...[210, 210, 210, 255],
    ]);
    final diff = GoldenDiff.between(test, golden);
    expect(diff.over(0), 3);
    expect(diff.over(2), 2);
    expect(diff.over(50), 1);
    expect(diff.shareOver(2), 0.5);
  });
}
