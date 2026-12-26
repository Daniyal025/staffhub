import 'dart:typed_data';

import 'package:staffhub_mobile/core/platform/file_picker_service.dart';

/// A small PNG as the picker hands it over on the web: bytes, no path.
final screenshotPng = PickedFile(
  name: 'screenshot.png',
  sizeBytes: 2516582,
  bytes: Uint8List.fromList(const [0x89, 0x50, 0x4e, 0x47]),
);

/// A file picker that answers with [next].
class FakeFilePicker implements FilePickerService {
  PickedFile? next;
  int picks = 0;

  @override
  Future<PickedFile?> pick() async {
    picks++;
    return next;
  }
}
