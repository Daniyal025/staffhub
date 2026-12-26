import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/platform/launcher.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/storage/theme_prefs.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/theme/theme_mode.dart';
import 'package:staffhub_mobile/core/widgets/person_avatar.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';
import 'package:staffhub_mobile/features/demo/data/persona_repository.dart';
import 'package:staffhub_mobile/features/profile/profile_notifier.dart';
import 'package:staffhub_mobile/features/profile/ui/delete_account_dialog.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Who you are, how the app looks, and your account actions.
class ProfileScreen extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final auth = ref.watch(authControllerProvider);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.profileTitle)),
      body: switch (auth) {
        AuthSignedIn(:final session) => ListView(
          padding: EdgeInsets.symmetric(vertical: context.tokens.gutterNarrow),
          children: [
            _Identity(session.user),
            const _Appearance(),
            if (session.isDemo) _PersonaSwitch(session.user.role),
            const _AccountActions(),
          ],
        ),
        _ => const SizedBox.shrink(),
      },
    );
  }
}

String roleLabel(UserRole role, AppLocalizations l10n) => switch (role) {
  UserRole.owner => l10n.roleOwner,
  UserRole.admin => l10n.roleAdmin,
  UserRole.employee => l10n.roleEmployee,
};

class _Identity extends StatelessWidget {
  const new(this.user);

  final PublicUser user;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final text = Theme.of(context).textTheme;
    return Column(
      children: [
        PersonAvatar(
          fullName: user.fullName,
          avatarUrl: user.avatarUrl,
          size: 88,
        ),
        const SizedBox(height: 12),
        Semantics(
          container: true,
          header: true,
          child: Text(user.fullName, style: text.headlineSmall),
        ),
        Text(user.email),
        if (user.jobTitle case final jobTitle?) Text(jobTitle),
        const SizedBox(height: 8),
        DecoratedBox(
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.secondaryContainer,
            borderRadius: BorderRadius.circular(8),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
            child: Text(
              roleLabel(user.role, l10n),
              style: TextStyle(
                color: Theme.of(context).colorScheme.onSecondaryContainer,
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _SectionTitle extends StatelessWidget {
  const new(this.title);

  final String title;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsetsDirectional.fromSTEB(16, 24, 16, 4),
    child: Semantics(
      container: true,
      header: true,
      child: Text(title, style: Theme.of(context).textTheme.titleMedium),
    ),
  );
}

class _Appearance extends ConsumerWidget {
  const new();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _SectionTitle(l10n.profileAppearance),
        RadioGroup<AppThemeChoice>(
          groupValue: ref.watch(themeChoiceProvider),
          onChanged: (choice) {
            if (choice == null) return;
            unawaited(ref.read(themeChoiceProvider.notifier).choose(choice));
          },
          child: Column(
            children: [
              RadioListTile(
                value: AppThemeChoice.system,
                title: Text(l10n.themeSystem),
              ),
              RadioListTile(
                value: AppThemeChoice.light,
                title: Text(l10n.themeLight),
              ),
              RadioListTile(
                value: AppThemeChoice.dark,
                title: Text(l10n.themeDark),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

void _showFailure(BuildContext context, Failure? failure) {
  if (failure == null || !context.mounted) return;
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      content: Text(failureMessage(failure, AppLocalizations.of(context))),
    ),
  );
}

class _PersonaSwitch extends ConsumerWidget {
  const new(this.role);

  final UserRole role;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final busy = ref.watch(profileNotifierProvider).submitting;
    final target = role == UserRole.employee
        ? DemoPersona.admin
        : DemoPersona.employee;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _SectionTitle(l10n.profileDemo),
        ListTile(
          leading: const Icon(Icons.swap_horiz),
          title: Text(
            target == DemoPersona.employee
                ? l10n.personaSwitchToEmployee
                : l10n.personaSwitchToAdmin,
          ),
          enabled: !busy,
          onTap: () async {
            final failure = await ref
                .read(profileNotifierProvider.notifier)
                .switchPersona(target);
            if (context.mounted) _showFailure(context, failure);
          },
        ),
      ],
    );
  }
}

class _AccountActions extends ConsumerWidget {
  const new();

  Future<void> _signOutEverywhere(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(l10n.signOutEverywhereTitle),
        content: Text(l10n.signOutEverywhereBody),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(l10n.actionCancel),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(l10n.signOutEverywhereConfirm),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    final failure = await ref
        .read(profileNotifierProvider.notifier)
        .signOutEverywhere();
    if (context.mounted) _showFailure(context, failure);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final busy = ref.watch(profileNotifierProvider).submitting;
    final danger = Theme.of(context).colorScheme.error;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _SectionTitle(l10n.profileAccount),
        ListTile(
          leading: const Icon(Icons.logout),
          title: Text(l10n.actionSignOut),
          enabled: !busy,
          onTap: () =>
              unawaited(ref.read(authControllerProvider.notifier).signOut()),
        ),
        ListTile(
          leading: const Icon(Icons.devices_other),
          title: Text(l10n.signOutEverywhere),
          enabled: !busy,
          onTap: () => unawaited(_signOutEverywhere(context, ref)),
        ),
        ListTile(
          leading: const Icon(Icons.privacy_tip_outlined),
          title: Text(l10n.actionPrivacy),
          onTap: () => unawaited(
            ref
                .read(launcherProvider)
                .open(
                  ref.read(appConfigProvider).portalUrl.resolve('/privacy'),
                ),
          ),
        ),
        ListTile(
          leading: Icon(Icons.delete_forever_outlined, color: danger),
          title: Text(
            l10n.deleteAccountAction,
            style: TextStyle(color: danger),
          ),
          enabled: !busy,
          onTap: () => showDialog<void>(
            context: context,
            builder: (_) => const DeleteAccountDialog(),
          ),
        ),
      ],
    );
  }
}
