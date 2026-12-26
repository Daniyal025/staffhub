import 'dart:convert';
import 'dart:io';

/// The API's contract fixtures, beside this app in the repository.
const contractsDir = '../api/test/fixtures/contracts';

/// Where [contract] reads a fixture's text from: the API's files. A run on a
/// device, which cannot see those files, points it at a bundled copy.
String Function(String name) contractSource = (name) =>
    File('$contractsDir/$name.json').readAsStringSync();

/// A JSON body from the API's contract fixtures, as the API sends it.
Map<String, Object?> contract(String name) =>
    jsonDecode(contractSource(name)) as Map<String, Object?>;
