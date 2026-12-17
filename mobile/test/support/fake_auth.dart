import 'package:staffhub_mobile/core/api/session_end_reason.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';
import 'package:staffhub_mobile/features/auth/models/session.dart';

const sam = PublicUser(
  id: '2672652e-205e-4d37-8a21-5f370c74195d',
  email: 'employee@staffhub.test',
  fullName: 'Sam Rivera',
  role: UserRole.employee,
  jobTitle: 'Service Desk Analyst',
);

const samSession = Session(user: sam, workspaceSlug: 'acme');

/// An auth controller whose state the test sets.
class FakeAuthController extends AuthController {
  new(this.initial);

  final AuthState initial;
  int restores = 0;
  int signOuts = 0;
  SessionEndReason? endedWith;

  @override
  AuthState build() => initial;

  // A method, not a setter, so tests read as actions.
  // ignore: use_setters_to_change_properties
  void set(AuthState next) => state = next;

  @override
  Future<void> restore() async => restores++;

  @override
  Future<void> signOut() async {
    signOuts++;
    state = const AuthSignedOut();
  }

  @override
  void sessionEnded(SessionEndReason reason) {
    endedWith = reason;
    state = AuthSignedOut(reason: reason);
  }
}
