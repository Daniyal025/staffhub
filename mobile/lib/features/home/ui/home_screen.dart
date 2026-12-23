import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/clock/clock.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/home/home_notifier.dart';
import 'package:staffhub_mobile/features/home/ui/home_sections.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// The part of the day a local hour falls in.
enum DayPart {
  morning,
  afternoon,
  evening;

  static DayPart of(int hour) => switch (hour) {
    >= 5 && <= 11 => morning,
    >= 12 && <= 17 => afternoon,
    _ => evening,
  };
}

/// The signed-in person's overview.
class HomeScreen extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => AsyncBody<HomeView>(
    value: ref.watch(homeNotifierProvider),
    onRetry: () => ref.invalidate(homeNotifierProvider),
    data: (view) => RefreshIndicator(
      onRefresh: () => ref.read(homeNotifierProvider.notifier).refresh(),
      child: _HomeList(view),
    ),
  );
}

class _HomeList extends ConsumerWidget {
  const new(this.view);

  final HomeView view;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final dashboard = view.dashboard;
    final auth = ref.watch(authControllerProvider);
    final firstName = auth is AuthSignedIn ? auth.session.user.firstName : '';
    final hour = ref.watch(clockProvider).now().toLocal().hour;
    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: EdgeInsets.all(context.tokens.gutterNarrow),
      children: [
        Text(switch (DayPart.of(hour)) {
          DayPart.morning => l10n.homeGreetingMorning(firstName),
          DayPart.afternoon => l10n.homeGreetingAfternoon(firstName),
          DayPart.evening => l10n.homeGreetingEvening(firstName),
        }, style: Theme.of(context).textTheme.headlineSmall),
        // What waits on this person comes first.
        if (dashboard.pendingApprovals > 0)
          HomeSection(
            title: l10n.homeApprovals,
            children: [PendingApprovalsNote(dashboard.pendingApprovals)],
          ),
        if (view.announcementsFailure != null)
          HomeSection(
            title: l10n.homeToAcknowledge,
            children: [
              _SectionFailure(
                message: l10n.homeAnnouncementsFailed,
                onRetry: () => unawaited(
                  ref.read(homeNotifierProvider.notifier).retryAnnouncements(),
                ),
              ),
            ],
          ),
        if (view.toAcknowledge.isNotEmpty)
          HomeSection(
            title: l10n.homeToAcknowledge,
            children: [
              for (final post in view.toAcknowledge)
                PostLink(id: post.id, title: post.title),
            ],
          ),
        if (dashboard.pinnedPosts.isNotEmpty)
          HomeSection(
            title: l10n.homePinned,
            children: [
              for (final post in dashboard.pinnedPosts)
                PostLink(id: post.id, title: post.title),
            ],
          ),
        if (dashboard.leaveBalances.isNotEmpty)
          HomeSection(
            title: l10n.homeLeave,
            children: [
              for (final balance in dashboard.leaveBalances)
                LeaveBalanceRow(balance),
            ],
          ),
        if (!dashboard.tickets.isEmpty)
          HomeSection(
            title: l10n.homeTickets,
            children: [TicketCountRows(dashboard.tickets)],
          ),
        if (dashboard.upcomingHolidays.isNotEmpty)
          HomeSection(
            title: l10n.homeHolidays,
            children: [
              for (final holiday in dashboard.upcomingHolidays)
                HolidayRow(holiday),
            ],
          ),
      ],
    );
  }
}

/// A section that could not load, with a Try again for it alone.
class _SectionFailure extends StatelessWidget {
  const new({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      Expanded(child: Text(message)),
      TextButton(
        onPressed: onRetry,
        child: Text(AppLocalizations.of(context).actionTryAgain),
      ),
    ],
  );
}
