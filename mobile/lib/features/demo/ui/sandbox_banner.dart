import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/clock/clock.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/organization/organization_provider.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// How long until a demo closes, never below zero.
Duration demoTimeLeft(DateTime expiresAt, DateTime now) {
  final left = expiresAt.difference(now);
  return left.isNegative ? Duration.zero : left;
}

/// The time now, again every minute.
final StreamProvider<DateTime> minuteTickerProvider =
    StreamProvider.autoDispose<DateTime>((ref) async* {
      final clock = ref.watch(clockProvider);
      yield clock.now();
      yield* Stream.periodic(const Duration(minutes: 1), (_) => clock.now());
    });

/// Words for how long a demo has left.
String demoTimeLeftText(Duration left, AppLocalizations l10n) {
  if (left == Duration.zero) return l10n.sandboxBannerClosed;
  if (left.inHours >= 1) return l10n.sandboxBannerHours(left.inHours);
  final minutes = (left.inSeconds / 60).ceil();
  return l10n.sandboxBannerMinutes(minutes);
}

/// Says this is a demo workspace and when it closes.
class SandboxBanner extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final org = ref.watch(organizationProvider).value;
    final expiresAt = org?.expiresAt;
    final now = ref.watch(minuteTickerProvider).value;
    if (org == null || !org.isSandbox || expiresAt == null || now == null) {
      return const SizedBox.shrink();
    }
    final tokens = context.tokens;
    return Semantics(
      container: true,
      liveRegion: true,
      child: ColoredBox(
        color: tokens.primarySoft,
        child: Padding(
          padding: const EdgeInsetsDirectional.symmetric(
            horizontal: 16,
            vertical: 10,
          ),
          child: Row(
            children: [
              Icon(Icons.schedule, size: 20, color: tokens.primary),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  demoTimeLeftText(
                    demoTimeLeft(expiresAt, now),
                    AppLocalizations.of(context),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
