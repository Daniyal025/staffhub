import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/models/user_summary.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/helpdesk/data/helpdesk_repository.dart';

/// Who a ticket can be assigned to: active admins and the owner, by name.
final FutureProvider<List<UserSummary>> assigneesProvider =
    FutureProvider.autoDispose<List<UserSummary>>((ref) async {
      return switch (await ref.read(helpdeskRepositoryProvider).assignees()) {
        Ok(:final value) => value,
        Err(:final Failure failure) => throw failure,
      };
    });
