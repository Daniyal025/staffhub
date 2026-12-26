import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';

import '../support/golden_comparator.dart';

/// An RGBA image, one character a pixel: `#` is ink, `+` is ink a rounding
/// step away, `-` is halfway to paper, and anything else is paper.
Uint8List image(List<String> rows) => Uint8List.fromList([
  for (final row in rows)
    for (final pixel in row.split(''))
      ...switch (pixel) {
        '#' => [20, 30, 40, 255],
        '+' => [22, 29, 40, 255],
        '-' => [137, 142, 147, 255],
        _ => [255, 255, 255, 255],
      },
]);

void main() {
  test('text one pixel row lower or higher is the same picture', () {
    final golden = image(['....', '.##.', '.##.', '....', '....']);
    final lower = image(['....', '....', '.##.', '.##.', '....']);
    expect(GoldenDiff.between(lower, golden, width: 4).count, 0);
    expect(GoldenDiff.between(golden, lower, width: 4).count, 0);
  });

  test('text whose edge rows are blended is the same picture', () {
    final snapped = image(['....', '.##.', '.##.', '....', '....']);
    final blended = image(['....', '.--.', '.##.', '.--.', '....']);
    expect(GoldenDiff.between(blended, snapped, width: 4).count, 0);
    expect(GoldenDiff.between(snapped, blended, width: 4).count, 0);
  });

  test('ink that turned halfway to paper counts', () {
    final ink = image(['###', '###', '###', '###']);
    final faded = image(['---', '---', '---', '---']);
    expect(GoldenDiff.between(faded, ink, width: 3).count, 12);
  });

  test('a rounding step in colour is the same picture', () {
    final golden = image(['.##.', '.##.']);
    final rounded = image(['.+#.', '.#+.']);
    expect(GoldenDiff.between(rounded, golden, width: 4).count, 0);
  });

  test('a shift of two rows, or of one column, counts', () {
    final golden = image(['.#..', '....', '....', '....']);
    final twoLower = image(['....', '....', '.#..', '....']);
    final oneAcross = image(['..#.', '....', '....', '....']);
    expect(GoldenDiff.between(twoLower, golden, width: 4).count, 2);
    expect(GoldenDiff.between(oneAcross, golden, width: 4).count, 2);
  });

  test('a hairline that went missing, or appeared, counts', () {
    final line = image(['....', '####', '....']);
    final blank = image(['....', '....', '....']);
    expect(GoldenDiff.between(blank, line, width: 4).count, 4);
    expect(GoldenDiff.between(line, blank, width: 4).count, 4);
  });

  test('a diff says what share differs and where', () {
    final golden = image(['....', '....', '....', '....', '....']);
    final changed = image(['.#.#', '....', '....', '....', '#...']);
    final diff = GoldenDiff.between(changed, golden, width: 4);
    expect(diff.share, 3 / 20);
    expect(diff.where, 'y 0-0 x 1-3 (2px); y 4-4 x 0-0 (1px)');
  });
}
