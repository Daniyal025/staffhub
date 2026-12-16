import 'package:flutter_riverpod/flutter_riverpod.dart';

/// The source of "now". Read time only through this, so tests can fix it.
abstract interface class Clock {
  DateTime now();
}

/// The real clock.
class SystemClock implements Clock {
  const new();

  @override
  DateTime now() => DateTime.now();
}

final clockProvider = Provider<Clock>((ref) => const SystemClock());
