import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/organization/data/organization_repository.dart';
import 'package:staffhub_mobile/features/organization/models/organization.dart';

/// The signed-in person's workspace. Kept while the session lasts and
/// fetched again when the session changes.
final FutureProvider<Organization> organizationProvider =
    FutureProvider<Organization>((ref) async {
      ref.watch(sessionKeyProvider);
      final result = await ref.read(organizationRepositoryProvider).fetch();
      return switch (result) {
        Ok(:final value) => value,
        Err(:final failure) => throw failure,
      };
    });
