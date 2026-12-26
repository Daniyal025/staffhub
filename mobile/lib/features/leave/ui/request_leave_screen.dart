import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/clock/clock.dart';
import 'package:staffhub_mobile/core/formatting/days.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/leave/models/leave.dart';
import 'package:staffhub_mobile/features/leave/request_form_notifier.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// The longest reason the API accepts.
const maxLeaveReasonLength = 500;

/// Asks for a range of days between [first] and [last].
typedef DateRangePicker = Future<DateTimeRange?> Function(
  BuildContext context, {
  required DateTime first,
  required DateTime last,
});

/// The date range picker; tests answer it without the calendar.
final Provider<DateRangePicker> dateRangePickerProvider =
    Provider<DateRangePicker>(
      (ref) =>
          (context, {required first, required last}) => showDateRangePicker(
            context: context,
            firstDate: first,
            lastDate: last,
          ),
    );

/// Asks for leave: a type, the dates, and an optional reason.
class RequestLeaveScreen extends ConsumerStatefulWidget {
  const new({super.key});

  @override
  ConsumerState<RequestLeaveScreen> createState() => _RequestLeaveState();
}

class _RequestLeaveState extends ConsumerState<RequestLeaveScreen> {
  final _reason = TextEditingController();

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _pickDates() async {
    final now = ref.read(clockProvider).now();
    final today = DateTime(now.year, now.month, now.day);
    final range = await ref.read(dateRangePickerProvider)(
      context,
      // The API takes a start up to 30 days back.
      first: DateTime(today.year, today.month, today.day - 30),
      last: today.add(const Duration(days: 365)),
    );
    if (range == null || !mounted) return;
    ref.read(requestFormProvider.notifier).setRange(range.start, range.end);
  }

  Future<void> _submit() async {
    final l10n = AppLocalizations.of(context);
    final sent = await ref.read(requestFormProvider.notifier).submit();
    if (sent == null || !mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    if (context.canPop()) {
      context.pop();
    } else {
      context.go(Routes.leave);
    }
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(l10n.requestLeaveSent)));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final form = ref.watch(requestFormProvider);
    final notifier = ref.read(requestFormProvider.notifier);
    final failure = form.submit.failure;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.requestLeaveTitle)),
      body: ListView(
        padding: EdgeInsets.all(context.tokens.gutterNarrow),
        children: [
          _TypeField(value: form.leaveTypeId, onChanged: notifier.setType),
          const SizedBox(height: 16),
          _DatesField(form: form, onTap: () => unawaited(_pickDates())),
          _WorkingDays(form: form, onRetry: notifier.recount),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.requestLeaveHalfDay),
            subtitle: Text(l10n.requestLeaveHalfDayHelp),
            value: form.halfDay,
            onChanged: form.isSingleDay ? notifier.setHalfDay : null,
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _reason,
            maxLength: maxLeaveReasonLength,
            maxLines: 3,
            minLines: 1,
            decoration: InputDecoration(labelText: l10n.requestLeaveReason),
            onChanged: notifier.setReason,
          ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: form.canSubmit ? () => unawaited(_submit()) : null,
            child: Text(l10n.requestLeaveSubmit),
          ),
          if (failure != null)
            Padding(
              padding: const EdgeInsetsDirectional.only(top: 12),
              child: Semantics(
                liveRegion: true,
                child: Text(
                  failureMessage(failure, l10n),
                  style: TextStyle(color: context.tokens.danger),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _TypeField extends ConsumerWidget {
  const new({required this.value, required this.onChanged});

  final String? value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final types = ref.watch(leaveTypesProvider);
    if (types case AsyncError()) {
      return Row(
        children: [
          Expanded(child: Text(l10n.requestLeaveTypesFailed)),
          TextButton(
            onPressed: () => ref.invalidate(leaveTypesProvider),
            child: Text(l10n.actionTryAgain),
          ),
        ],
      );
    }
    return DropdownButtonFormField<String>(
      initialValue: value,
      isExpanded: true,
      decoration: InputDecoration(labelText: l10n.requestLeaveType),
      items: [
        for (final type in types.value ?? const <LeaveTypeRef>[])
          DropdownMenuItem(value: type.id, child: Text(type.name)),
      ],
      onChanged: (id) {
        if (id != null) onChanged(id);
      },
    );
  }
}

class _DatesField extends StatelessWidget {
  const new({required this.form, required this.onTap});

  final RequestFormState form;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final start = form.start;
    final end = form.end;
    return InkWell(
      onTap: onTap,
      child: InputDecorator(
        decoration: InputDecoration(
          labelText: l10n.requestLeaveDates,
          suffixIcon: const Icon(Icons.date_range),
        ),
        child: Text(
          start == null || end == null
              ? l10n.requestLeaveDatesHint
              : formatDayRange(start, end, l10n),
        ),
      ),
    );
  }
}

class _WorkingDays extends StatelessWidget {
  const new({required this.form, required this.onRetry});

  final RequestFormState form;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final count = form.workingDays;
    if (count == null) return const SizedBox(height: 8);
    return Padding(
      padding: const EdgeInsetsDirectional.only(top: 8),
      child: Semantics(
        liveRegion: true,
        child: switch (count) {
          AsyncData(:final value) => Text(
            l10n.leaveWorkingDays(value, formatDays(value, l10n.localeName)),
          ),
          AsyncError() when form.rangeProblem != null => Text(
            switch (form.rangeProblem!) {
              RangeProblem.crossesYear => l10n.requestLeaveCrossesYear,
              RangeProblem.noWorkingDays => l10n.requestLeaveNoWorkingDays,
            },
            style: TextStyle(color: Theme.of(context).colorScheme.error),
          ),
          AsyncError() => Row(
            children: [
              Expanded(child: Text(l10n.requestLeaveCountFailed)),
              TextButton(onPressed: onRetry, child: Text(l10n.actionTryAgain)),
            ],
          ),
          _ => Text(l10n.requestLeaveCounting),
        },
      ),
    );
  }
}
