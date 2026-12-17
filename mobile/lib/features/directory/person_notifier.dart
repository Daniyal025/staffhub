import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show FutureProviderFamily;
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/directory/data/directory_repository.dart';
import 'package:staffhub_mobile/features/directory/models/person.dart';

/// One person's profile.
final FutureProviderFamily<PersonProfile, String> personProvider =
    FutureProvider.autoDispose.family<PersonProfile, String>((ref, id) async {
      ref.watch(sessionKeyProvider);
      final result = await ref.read(directoryRepositoryProvider).person(id);
      return switch (result) {
        Ok(:final value) => value,
        Err(:final failure) => throw failure,
      };
    });
