import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/home/models/dashboard.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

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

/// A whole or part number of days, as people write it.
String formatDays(num days, String locale) =>
    NumberFormat('#,##0.#', locale).format(days);

Color? _hexColour(String? hex) {
  if (hex == null || !RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(hex)) return null;
  return Color(int.parse('FF${hex.substring(1)}', radix: 16));
}

/// One leave balance: the type's colour and name, and what is left.
class LeaveBalanceRow extends StatelessWidget {
  const new(this.balance, {super.key});

  final LeaveBalanceSummary balance;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final locale = Localizations.localeOf(context).toString();
    final type = balance.leaveType;
    return ListTile(
      leading: Icon(
        Icons.circle,
        size: 12,
        color: _hexColour(type.colour) ?? context.tokens.inkMuted,
      ),
      minLeadingWidth: 12,
      title: Text(type.name),
      // Below the name, not beside it: large text needs the whole width.
      subtitle: Text(
        type.tracksBalance
            ? l10n.homeLeaveLeft(
                formatDays(balance.available, locale),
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
          title: Text(l10n.homeTicketsOpen),
          trailing: Text('${tickets.open}'),
        ),
        ListTile(
          title: Text(l10n.homeTicketsInProgress),
          trailing: Text('${tickets.inProgress}'),
        ),
        if (tickets.overdue > 0)
          ListTile(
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

/// Says leave requests are waiting, and that approving is web-only for now.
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
      subtitle: Text(l10n.homePendingApprovalsSoon),
    );
  }
}
