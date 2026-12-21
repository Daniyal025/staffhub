/// Small readers for decoding API bodies.
typedef Json = Map<String, Object?>;

/// The map at [key].
Json jsonMap(Json json, String key) => json[key]! as Json;

/// The list of maps at [key], each decoded with [decode].
List<T> jsonList<T>(Json json, String key, T Function(Json item) decode) => [
  for (final item in json[key]! as List<Object?>) decode(item! as Json),
];

/// An ISO 8601 time at [key], or null.
DateTime? jsonTime(Json json, String key) => switch (json[key]) {
  final String at => DateTime.parse(at),
  _ => null,
};

/// [value], or null when it is null or empty: the API sends `''` for an
/// unset text field.
String? nonEmpty(String? value) =>
    value == null || value.isEmpty ? null : value;

/// A calendar date (`2026-12-25`) at [key], as a local date.
DateTime jsonDate(Json json, String key) {
  final parts = (json[key]! as String).split('-').map(int.parse).toList();
  return DateTime(parts[0], parts[1], parts[2]);
}
