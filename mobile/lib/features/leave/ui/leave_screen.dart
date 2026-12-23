import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/formatting/days.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/state/paged_list.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/core/widgets/headered_list.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';
import 'package:staffhub_mobile/features/leave/approvals_notifier.dart';
import 'package:staffhub_mobile/features/leave/leave_notifier.dart';
import 'package:staffhub_mobile/features/leave/models/leave.dart';
import 'package:staffhub_mobile/features/leave/ui/leave_status_chip.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// This person's leave: balances, and their requests.
class LeaveScreen extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final status = ref.watch(leaveFilterProvider);
    final provider = myLeaveRequestsProvider(status);
    return HeaderedList<PagedList<LeaveRequest>>(
      header: const _Header(),
      value: ref.watch(provider),
      onRetry: () => ref.invalidate(provider),
      isEmpty: (requests) => requests.items.isEmpty,
      empty: Padding(
        padding: EdgeInsets.all(context.tokens.spacePanel),
        child: Text(
          status == null ? l10n.leaveEmpty : l10n.leaveEmptyFiltered,
          textAlign: TextAlign.center,
        ),
      ),
      onRefresh: () async {
        ref.invalidate(leaveBalancesProvider);
        await ref.read(provider.notifier).refresh();
      },
      onNearEnd: () => unawaited(ref.read(provider.notifier).loadMore()),
      itemCount: (requests) => requests.items.length + 1,
      itemBuilder: (context, requests, index) => index < requests.items.length
          ? LeaveRequestTile(requests.items[index])
          : _Footer(requests: requests, status: status),
    );
  }
}

class _Header extends ConsumerWidget {
  const new();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final gutter = context.tokens.gutterNarrow;
    final status = ref.watch(leaveFilterProvider);
    return Padding(
      padding: EdgeInsetsDirectional.fromSTEB(gutter, gutter, gutter, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _Heading(l10n.leaveBalanceTitle),
          const SizedBox(height: 8),
          const _Balances(),
          const SizedBox(height: 16),
          FilledButton.icon(
            onPressed: () => unawaited(context.push(Routes.requestLeave)),
            icon: const Icon(Icons.add),
            label: Text(l10n.leaveRequestAction),
          ),
          const _ApprovalsEntry(),
          const SizedBox(height: 24),
          _Heading(l10n.leaveYourRequests),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final choice in <LeaveStatus?>[null, ...LeaveStatus.values])
                ChoiceChip(
                  label: Text(
                    choice == null
                        ? l10n.leaveFilterAll
                        : leaveStatusLabel(choice, l10n),
                  ),
                  selected: choice == status,
                  onSelected: (_) =>
                      ref.read(leaveFilterProvider.notifier).status = choice,
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Approvals, for those who decide leave: admins and owners always, and
/// anyone with requests waiting for them (a line manager).
class _ApprovalsEntry extends ConsumerWidget {
  const new();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final auth = ref.watch(authControllerProvider);
    final role = auth is AuthSignedIn ? auth.session.user.role : null;
    final waiting = ref.watch(pendingApprovalsProvider);
    final decides = role == UserRole.admin || role == UserRole.owner;
    if (!decides && waiting == 0) return const SizedBox.shrink();
    return Card(
      margin: const EdgeInsetsDirectional.only(top: 16),
      child: ListTile(
        leading: const Icon(Icons.fact_check_outlined),
        title: Text(
          l10n.approvalsEntry,
          semanticsLabel: waiting > 0 ? l10n.approvalsWaiting(waiting) : null,
        ),
        trailing: waiting > 0
            ? ExcludeSemantics(child: Badge(label: Text('$waiting')))
            : const Icon(Icons.chevron_right),
        onTap: () => unawaited(context.push(Routes.approvals)),
      ),
    );
  }
}

class _Heading extends StatelessWidget {
  const new(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Semantics(
    container: true,
    header: true,
    child: Text(text, style: Theme.of(context).textTheme.titleMedium),
  );
}

class _Balances extends ConsumerWidget {
  const new();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    return switch (ref.watch(leaveBalancesProvider)) {
      AsyncData(:final value) => Column(
        children: [for (final balance in value) LeaveBalanceCard(balance)],
      ),
      AsyncError() => Row(
        children: [
          Expanded(child: Text(l10n.leaveBalanceFailed)),
          TextButton(
            onPressed: () => ref.invalidate(leaveBalancesProvider),
            child: Text(l10n.actionTryAgain),
          ),
        ],
      ),
      _ => const Padding(padding: EdgeInsets.all(16), child: LoadingPanel()),
    };
  }
}

/// One leave type's balance: what is left, taken and pending.
class LeaveBalanceCard extends StatelessWidget {
  const new(this.balance, {super.key});

  final LeaveBalance balance;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final locale = l10n.localeName;
    final text = Theme.of(context).textTheme;
    final available = balance.available;
    return Card(
      margin: const EdgeInsetsDirectional.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(balance.leaveType.name, style: text.titleSmall),
            const SizedBox(height: 4),
            Text(
              balance.tracksBalance && available != null
                  ? l10n.leaveDaysLeft(available, formatDays(available, locale))
                  : l10n.leaveNotTracked,
              style: text.titleLarge,
            ),
            const SizedBox(height: 4),
            Text(
              l10n.leaveTakenPending(
                formatDays(balance.approved, locale),
                formatDays(balance.pending, locale),
              ),
              style: text.bodySmall?.copyWith(color: context.tokens.inkMuted),
            ),
          ],
        ),
      ),
    );
  }
}

/// One of this person's requests in a list.
class LeaveRequestTile extends StatelessWidget {
  const new(this.request, {super.key});

  final LeaveRequest request;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return ListTile(
      onTap: () => context.push(Routes.leaveRequestPath(request.id)),
      title: Text(request.leaveType.name),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(formatDayRange(request.startDate, request.endDate, l10n)),
          Text(
            l10n.leaveWorkingDays(
              request.workingDays,
              formatDays(request.workingDays, l10n.localeName),
            ),
          ),
          const SizedBox(height: 4),
          LeaveStatusChip(request.status),
        ],
      ),
    );
  }
}

class _Footer extends ConsumerWidget {
  const new({required this.requests, required this.status});

  final PagedList<LeaveRequest> requests;
  final LeaveStatus? status;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final failure = requests.loadMoreFailure;
    if (failure != null) {
      return ErrorPanel(
        message: failureMessage(failure, AppLocalizations.of(context)),
        onRetry: () => unawaited(
          ref.read(myLeaveRequestsProvider(status).notifier).loadMore(),
        ),
      );
    }
    if (!requests.hasMore) return const SizedBox(height: 24);
    return const Padding(
      padding: EdgeInsets.all(16),
      child: Center(child: CircularProgressIndicator()),
    );
  }
}
