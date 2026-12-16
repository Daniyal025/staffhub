import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/platform/contact_uris.dart';
import 'package:staffhub_mobile/core/platform/launcher.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/core/widgets/person_avatar.dart';
import 'package:staffhub_mobile/features/directory/models/person.dart';
import 'package:staffhub_mobile/features/directory/person_notifier.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// One person's directory profile.
class PersonScreen extends ConsumerWidget {
  const new({required this.userId, super.key});

  final String userId;

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    appBar: AppBar(),
    body: AsyncBody<PersonProfile>(
      value: ref.watch(personProvider(userId)),
      onRetry: () => ref.invalidate(personProvider(userId)),
      data: _Profile.new,
    ),
  );
}

class _Profile extends ConsumerWidget {
  const new(this.profile);

  final PersonProfile profile;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final person = profile.person;
    final launcher = ref.watch(launcherProvider);
    final text = Theme.of(context).textTheme;
    final phone = person.phone;
    final phoneUri = phone == null ? null : telUri(phone);
    return ListView(
      padding: EdgeInsets.symmetric(vertical: context.tokens.gutterNarrow),
      children: [
        Center(
          child: PersonAvatar(
            fullName: person.fullName,
            avatarUrl: person.avatarUrl,
            size: 88,
          ),
        ),
        const SizedBox(height: 12),
        Semantics(
          container: true,
          header: true,
          child: Text(
            person.fullName,
            style: text.headlineSmall,
            textAlign: TextAlign.center,
          ),
        ),
        if (person.role.isNotEmpty)
          Text(person.role, textAlign: TextAlign.center),
        const SizedBox(height: 16),
        _ContactRow(
          icon: Icons.mail_outline,
          label: l10n.personEmail,
          value: person.email,
          onTap: () => unawaited(launcher.open(mailtoUri(person.email))),
        ),
        if (phone != null)
          _ContactRow(
            icon: Icons.phone_outlined,
            label: l10n.personPhone,
            value: phone,
            onTap: phoneUri == null
                ? null
                : () => unawaited(launcher.open(phoneUri)),
          ),
        if (person.extension case final extension?)
          _ContactRow(
            icon: Icons.dialpad,
            label: l10n.personExtension,
            value: extension,
          ),
        if (person.location case final location?)
          _ContactRow(
            icon: Icons.place_outlined,
            label: l10n.personLocation,
            value: location,
          ),
        if (profile.manager case final manager?) ...[
          _SectionTitle(l10n.personManager),
          _PersonLink(manager),
        ],
        if (profile.directReports.isNotEmpty) ...[
          _SectionTitle(l10n.personDirectReports),
          for (final report in profile.directReports) _PersonLink(report),
        ],
      ],
    );
  }
}

class _ContactRow extends StatelessWidget {
  const new({
    required this.icon,
    required this.label,
    required this.value,
    this.onTap,
  });

  final IconData icon;
  final String label;
  final String value;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => ListTile(
    leading: Icon(icon),
    title: Text(label),
    subtitle: Text(value),
    onTap: onTap,
  );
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

class _PersonLink extends StatelessWidget {
  const new(this.person);

  final PersonRef person;

  @override
  Widget build(BuildContext context) => ListTile(
    leading: PersonAvatar(
      fullName: person.fullName,
      avatarUrl: person.avatarUrl,
    ),
    title: Text(person.fullName),
    subtitle: person.jobTitle == null ? null : Text(person.jobTitle!),
    trailing: const Icon(Icons.chevron_right),
    onTap: () => context.push(Routes.personPath(person.id)),
  );
}
