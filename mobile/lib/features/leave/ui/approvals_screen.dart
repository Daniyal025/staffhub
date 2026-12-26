import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/formatting/days.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/state/paged_list.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/core/widgets/headered_list.dart';
import 'package:staffhub_mobile/core/widgets/person_avatar.dart';
import 'package:staffhub_mobile/features/leave/approvals_notifier.dart';
import 'package:staffhub_mobile/features/leave/models/leave.dart';
import 'package:staffhub_mobile/features/leave/ui/decision_sheet.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Leave requests waiting for this person's decision.
class ApprovalsScreen extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.approvalsTitle)),
      body: HeaderedList<PagedList<LeaveRequest>>(
        header: const SizedBox(height: 8),
        value: ref.watch(approvalsProvider),
        onRetry: () => ref.invalidate(approvalsProvider),
        isEmpty: (list) => list.items.isEmpty,
        empty: Padding(
          padding: EdgeInsets.all(context.tokens.spacePanel),
          child: Text(l10n.approvalsEmpty, textAlign: TextAlign.center),
        ),
        onRefresh: () => ref.read(approvalsProvider.notifier).refresh(),
        onNearEnd: () =>
            unawaited(ref.read(approvalsProvider.notifier).loadMore()),
        itemCount: (list) => list.items.length + 1,
        itemBuilder: (context, list, index) => index < list.items.length
            ? _ApprovalCard(list.items[index])
            : _Footer(list),
      ),
    );
  }
}

class _ApprovalCard extends ConsumerWidget {
  const new(this.request);

  final LeaveRequest request;

  Future<void> _decide(
    BuildContext context,
    WidgetRef ref,
    Decision decision,
  ) async {
    final notifier = ref.read(approvalsProvider.notifier);
    await decideWithSheet(
      context,
      name: request.user.fullName,
      decision: decision,
      send: (note) => notifier.decide(request.id, decision, note),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final text = Theme.of(context).textTheme;
    final gutter = context.tokens.gutterNarrow;
    return Card(
      margin: EdgeInsetsDirectional.fromSTEB(gutter, 0, gutter, 12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                PersonAvatar(
                  fullName: request.user.fullName,
                  avatarUrl: request.user.avatarUrl,
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(request.user.fullName, style: text.titleMedium),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(request.leaveType.name, style: text.titleSmall),
            Text(formatDayRange(request.startDate, request.endDate, l10n)),
            Text(
              l10n.leaveWorkingDays(
                request.workingDays,
                formatDays(request.workingDays, l10n.localeName),
              ),
            ),
            if (request.halfDay) Text(l10n.leaveHalfDay),
            if (request.reason case final reason?) ...[
              const SizedBox(height: 4),
              Text(reason, style: text.bodyMedium),
            ],
            if (request.canDecide) ...[
              const SizedBox(height: 12),
              OverflowBar(
                alignment: MainAxisAlignment.end,
                spacing: 8,
                overflowSpacing: 8,
                children: [
                  OutlinedButton(
                    onPressed: () =>
                        unawaited(_decide(context, ref, Decision.reject)),
                    child: Text(l10n.rejectAction),
                  ),
                  FilledButton(
                    onPressed: () =>
                        unawaited(_decide(context, ref, Decision.approve)),
                    child: Text(l10n.approveAction),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _Footer extends ConsumerWidget {
  const new(this.list);

  final PagedList<LeaveRequest> list;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final failure = list.loadMoreFailure;
    if (failure != null) {
      return ErrorPanel(
        message: failureMessage(failure, AppLocalizations.of(context)),
        onRetry: () =>
            unawaited(ref.read(approvalsProvider.notifier).loadMore()),
      );
    }
    if (!list.hasMore) return const SizedBox(height: 24);
    return const Padding(
      padding: EdgeInsets.all(16),
      child: Center(child: CircularProgressIndicator()),
    );
  }
}
