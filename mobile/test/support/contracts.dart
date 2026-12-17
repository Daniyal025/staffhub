import 'dart:convert';
import 'dart:io';

/// A JSON body from the API's contract fixtures, as the API sends it.
Map<String, Object?> contract(String name) => jsonDecode(
  File('../api/test/fixtures/contracts/$name.json').readAsStringSync(),
) as Map<String, Object?>;
