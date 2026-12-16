import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/ui/auth_l10n.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Says why the last session ended, when the API ended it.
class SessionEndedBanner extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final reason = auth is AuthSignedOut ? auth.reason : null;
    if (reason == null) return const SizedBox.shrink();
    final tokens = context.tokens;
    return Semantics(
      liveRegion: true,
      child: Container(
        margin: const EdgeInsetsDirectional.only(bottom: 24),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: tokens.primarySoft,
          borderRadius: BorderRadius.circular(tokens.radiusControl),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.info_outline, color: tokens.primary),
            const SizedBox(width: 12),
            Expanded(
              child: Text(sessionEndText(reason, AppLocalizations.of(context))),
            ),
          ],
        ),
      ),
    );
  }
}
