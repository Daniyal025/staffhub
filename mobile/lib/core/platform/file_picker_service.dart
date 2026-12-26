import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// The file types a ticket accepts, as the API lists them.
const ticketFileExtensions = [
  'pdf',
  'docx',
  'xlsx',
  'pptx',
  'png',
  'jpg',
  'jpeg',
  'webp',
];

/// A file the person chose: a [path] on a device, or [bytes] on the web.
@immutable
class PickedFile {
  const new({
    required this.name,
    required this.sizeBytes,
    this.path,
    this.bytes,
  }) : assert(path != null || bytes != null, 'a path or the bytes');

  final String name;
  final int sizeBytes;
  final String? path;
  final Uint8List? bytes;
}

/// Asks the person for one file.
abstract interface class FilePickerService {
  /// The chosen file, or null when they backed out.
  Future<PickedFile?> pick();
}

class PlatformFilePicker implements FilePickerService {
  const new();

  @override
  Future<PickedFile?> pick() async {
    final file = await FilePicker.pickFile(
      type: FileType.custom,
      allowedExtensions: ticketFileExtensions,
    );
    if (file == null) return null;
    // A file on disk is sent from its path; anything else (the web, an
    // Android content link) is read into memory first.
    final path = kIsWeb ? null : file.path;
    final bytes = path == null ? await file.readAsBytes() : null;
    return PickedFile(
      name: file.name,
      sizeBytes: file.lengthSync() ?? await file.length() ?? bytes?.length ?? 0,
      path: path,
      bytes: bytes,
    );
  }
}

final Provider<FilePickerService> filePickerServiceProvider =
    Provider<FilePickerService>((ref) => const PlatformFilePicker());
