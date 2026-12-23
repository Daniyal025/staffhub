import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';

/// Whether the signed-in person runs the workspace: an admin or the owner.
/// It only decides what the app offers; the API decides what is allowed.
final Provider<bool> isAdminProvider = Provider.autoDispose<bool>((ref) {
  final auth = ref.watch(authControllerProvider);
  final role = auth is AuthSignedIn ? auth.session.user.role : null;
  return role == UserRole.admin || role == UserRole.owner;
});
