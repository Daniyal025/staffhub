import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// How close to the end of a list the next page starts loading.
const loadMoreWithin = 400.0;

/// A list whose [header] scrolls with it, so a short screen or large text
/// never leaves the list without room. Shows the loading, error and empty
/// states of [value] under the header.
class HeaderedList<T> extends StatelessWidget {
  const new({
    required this.header,
    required this.value,
    required this.onRetry,
    required this.itemCount,
    required this.itemBuilder,
    this.isEmpty,
    this.empty,
    this.onRefresh,
    this.onNearEnd,
    super.key,
  });

  final Widget header;
  final AsyncValue<T> value;
  final VoidCallback onRetry;
  final int Function(T value) itemCount;
  final Widget Function(BuildContext context, T value, int index) itemBuilder;
  final bool Function(T value)? isEmpty;
  final Widget? empty;
  final Future<void> Function()? onRefresh;
  final VoidCallback? onNearEnd;

  @override
  Widget build(BuildContext context) {
    final list = CustomScrollView(
      physics: const AlwaysScrollableScrollPhysics(),
      slivers: [
        SliverToBoxAdapter(child: header),
        _body(context),
      ],
    );
    final paged = onNearEnd == null
        ? list
        : NotificationListener<ScrollNotification>(
            onNotification: (note) {
              if (value.hasValue && note.metrics.extentAfter < loadMoreWithin) {
                onNearEnd!();
              }
              return false;
            },
            child: list,
          );
    final refresh = onRefresh;
    return refresh == null || !value.hasValue
        ? paged
        : RefreshIndicator(onRefresh: refresh, child: paged);
  }

  Widget _body(BuildContext context) => switch (value) {
    AsyncData(:final value) when (isEmpty?.call(value) ?? false) => _Fill(
      empty ?? const SizedBox.shrink(),
    ),
    AsyncData(:final value) => SliverList.builder(
      itemCount: itemCount(value),
      itemBuilder: (context, index) => itemBuilder(context, value, index),
    ),
    AsyncError(:final error) => _Fill(
      ErrorPanel(
        message: failureMessage(
          error is Failure ? error : UnexpectedFailure(error),
          AppLocalizations.of(context),
        ),
        onRetry: onRetry,
      ),
    ),
    _ => const _Fill(
      Padding(padding: EdgeInsets.all(24), child: LoadingPanel()),
    ),
  };
}

class _Fill extends StatelessWidget {
  const new(this.child);

  final Widget child;

  @override
  Widget build(BuildContext context) =>
      SliverFillRemaining(hasScrollBody: false, child: child);
}
