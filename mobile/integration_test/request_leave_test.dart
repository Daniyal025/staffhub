import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

import '../test/acceptance/device_fixtures.dart';
import '../test/acceptance/request_leave_flow.dart';
import '../test/support/contracts.dart';

/// The acceptance story on a real device or emulator:
/// `flutter test integration_test/request_leave_test.dart -d emulator-5554`.
void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  // A device cannot read the API's fixture files: use the bundled copy.
  contractSource = (name) =>
      deviceFixtures[name] ??
      (throw StateError('No device copy of $name: add it to the copy.'));

  testWidgets('an employee signs in and requests leave', requestLeaveFlow);
}
