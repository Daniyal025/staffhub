import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Shows the loading, error, empty and data states of [value].
class AsyncBody<T> extends StatelessWidget {
  const new({
    required this.value,
    required this.data,
    required this.onRetry,
    this.isEmpty,
    this.empty,
    super.key,
  });

  final AsyncValue<T> value;
  final Widget Function(T value) data;
  final VoidCallback onRetry;
  final bool Function(T value)? isEmpty;
  final Widget? empty;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return switch (value) {
      AsyncData(:final value) =>
        (isEmpty?.call(value) ?? false) && empty != null ? empty! : data(value),
      AsyncError(:final error) => ErrorPanel(
        message: failureMessage(
          error is Failure ? error : UnexpectedFailure(error),
          l10n,
        ),
        onRetry: onRetry,
      ),
      _ => const LoadingPanel(),
    };
  }
}

/// A centred progress indicator.
class LoadingPanel extends StatelessWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context) => Center(
    child: Semantics(
      label: AppLocalizations.of(context).stateLoading,
      child: const CircularProgressIndicator(),
    ),
  );
}

/// A message with a Try again button.
class ErrorPanel extends StatelessWidget {
  const new({required this.message, required this.onRetry, super.key});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: EdgeInsets.all(context.tokens.spacePanel),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.cloud_off_outlined, color: context.tokens.inkMuted),
          const SizedBox(height: 12),
          Text(message, textAlign: TextAlign.center),
          const SizedBox(height: 12),
          OutlinedButton(
            onPressed: onRetry,
            child: Text(AppLocalizations.of(context).actionTryAgain),
          ),
        ],
      ),
    ),
  );
}
