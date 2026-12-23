import 'dart:async';

import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/formatting/days.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/home/models/dashboard.dart';
import 'package:staffhub_mobile/features/leave/models/leave.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// The shell's tabs that Home leads to, in the bar's order.
enum HomeTab {
  leave(3, Routes.leave),
  helpdesk(4, Routes.helpdesk);

  new(this.branch, this.location);

  final int branch;
  final String location;

  /// Moves to this tab where it was left, as tapping it in the bar does.
  void open(BuildContext context) {
    if (StatefulNavigationShell.maybeOf(context) case final shell?) {
      shell.goBranch(branch);
    } else {
      context.go(location);
    }
  }
}

/// A titled block on Home.
class HomeSection extends StatelessWidget {
  const new({required this.title, required this.children, super.key});

  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsetsDirectional.only(top: 24),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(
          container: true,
          header: true,
          child: Text(title, style: Theme.of(context).textTheme.titleMedium),
        ),
        const SizedBox(height: 8),
        Card(
          margin: EdgeInsets.zero,
          child: Column(children: children),
        ),
      ],
    ),
  );
}

/// A post title that opens the post.
class PostLink extends StatelessWidget {
  const new({required this.id, required this.title, super.key});

  final String id;
  final String title;

  @override
  Widget build(BuildContext context) => ListTile(
    title: Text(title),
    trailing: const Icon(Icons.chevron_right),
    onTap: () => context.push(Routes.postPath(id)),
  );
}

Color? _hexColour(String? hex) {
  if (hex == null || !RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(hex)) return null;
  return Color(int.parse('FF${hex.substring(1)}', radix: 16));
}

/// One leave balance: the type's colour and name, and what is left.
class LeaveBalanceRow extends StatelessWidget {
  const new(this.balance, {super.key});

  final LeaveBalance balance;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final locale = Localizations.localeOf(context).toString();
    final type = balance.leaveType;
    return ListTile(
      onTap: () => HomeTab.leave.open(context),
      leading: Icon(
        Icons.circle,
        size: 12,
        color: _hexColour(type.colour) ?? context.tokens.inkMuted,
      ),
      minLeadingWidth: 12,
      title: Text(type.name),
      // Below the name, not beside it: large text needs the whole width.
      subtitle: Text(
        balance.tracksBalance && balance.available != null
            ? l10n.homeLeaveLeft(
                formatDays(balance.available!, locale),
                formatDays(balance.entitled, locale),
              )
            : l10n.homeLeaveNotTracked,
      ),
    );
  }
}

/// Open, in-progress and overdue ticket counts.
class TicketCountRows extends StatelessWidget {
  const new(this.tickets, {super.key});

  final TicketCounts tickets;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Column(
      children: [
        ListTile(
          onTap: () => HomeTab.helpdesk.open(context),
          title: Text(l10n.homeTicketsOpen),
          trailing: Text('${tickets.open}'),
        ),
        ListTile(
          onTap: () => HomeTab.helpdesk.open(context),
          title: Text(l10n.homeTicketsInProgress),
          trailing: Text('${tickets.inProgress}'),
        ),
        if (tickets.overdue > 0)
          ListTile(
            onTap: () => HomeTab.helpdesk.open(context),
            leading: Icon(
              Icons.warning_amber_rounded,
              color: context.tokens.warning,
            ),
            minLeadingWidth: 20,
            title: Text(l10n.homeTicketsOverdue(tickets.overdue)),
          ),
      ],
    );
  }
}

/// A holiday's name and date.
class HolidayRow extends StatelessWidget {
  const new(this.holiday, {super.key});

  final Holiday holiday;

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context).toString();
    return ListTile(
      title: Text(holiday.name),
      subtitle: Text(DateFormat.MMMEd(locale).format(holiday.date)),
    );
  }
}

/// Says how many leave requests wait for this person, and opens Approvals.
class PendingApprovalsNote extends StatelessWidget {
  const new(this.count, {super.key});

  final int count;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return ListTile(
      leading: const Icon(Icons.inbox_outlined),
      minLeadingWidth: 20,
      title: Text(l10n.homePendingApprovals(count)),
      trailing: const Icon(Icons.chevron_right),
      onTap: () => unawaited(context.push(Routes.approvals)),
    );
  }
}
