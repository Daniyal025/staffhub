import 'package:staffhub_mobile/core/platform/launcher.dart';

class FakeLauncher implements Launcher {
  final List<Uri> opened = [];

  @override
  Future<bool> open(Uri uri) async {
    opened.add(uri);
    return true;
  }
}
