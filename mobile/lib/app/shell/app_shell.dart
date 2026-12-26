import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/core/config/product.dart';
import 'package:staffhub_mobile/core/widgets/media_url.dart';
import 'package:staffhub_mobile/core/widgets/person_avatar.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/demo/ui/sandbox_banner.dart';
import 'package:staffhub_mobile/features/notifications/data/unread_count.dart';
import 'package:staffhub_mobile/features/organization/organization_provider.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Widths from this up get a navigation rail instead of a bottom bar.
const railBreakpoint = 600.0;

/// The signed-in frame: app bar, demo banner, and the Home / News /
/// Directory tabs.
class AppShell extends ConsumerStatefulWidget {
  const new({required this.navigationShell, super.key});

  final StatefulNavigationShell navigationShell;

  @override
  ConsumerState<AppShell> createState() => _AppShellState();
}

class _AppShellState extends ConsumerState<AppShell> {
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    _lifecycle = AppLifecycleListener(
      onResume: () {
        ref.invalidate(unreadCountProvider);
        // One failed load would otherwise hide the logo all session.
        if (ref.read(organizationProvider).hasError) {
          ref.invalidate(organizationProvider);
        }
      },
    );
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  void _select(int index) => widget.navigationShell.goBranch(
    index,
    initialLocation: index == widget.navigationShell.currentIndex,
  );

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final shell = widget.navigationShell;
    final destinations = [
      (Icons.home_outlined, Icons.home, l10n.navHome),
      (Icons.newspaper_outlined, Icons.newspaper, l10n.navNews),
      (Icons.people_outline, Icons.people, l10n.navDirectory),
      (Icons.event_available_outlined, Icons.event_available, l10n.navLeave),
      (Icons.support_agent_outlined, Icons.support_agent, l10n.navHelpdesk),
    ];
    final body = Column(
      children: [
        const SandboxBanner(),
        Expanded(child: shell),
      ],
    );
    final wide = MediaQuery.sizeOf(context).width >= railBreakpoint;
    return Scaffold(
      appBar: AppBar(
        title: const _OrganizationTitle(),
        actions: const [_NotificationsButton(), _ProfileButton()],
      ),
      body: wide
          ? Row(
              children: [
                NavigationRail(
                  selectedIndex: shell.currentIndex,
                  onDestinationSelected: _select,
                  labelType: NavigationRailLabelType.all,
                  // A short landscape screen with large text cannot fit
                  // every tab: let the rail scroll rather than overflow.
                  scrollable: true,
                  destinations: [
                    for (final (icon, selected, label) in destinations)
                      NavigationRailDestination(
                        icon: Icon(icon),
                        selectedIcon: Icon(selected),
                        label: Text(label),
                      ),
                  ],
                ),
                const VerticalDivider(width: 1),
                Expanded(child: body),
              ],
            )
          : body,
      bottomNavigationBar: wide
          ? null
          : NavigationBar(
              selectedIndex: shell.currentIndex,
              onDestinationSelected: _select,
              destinations: [
                for (final (icon, selected, label) in destinations)
                  NavigationDestination(
                    icon: Icon(icon),
                    selectedIcon: Icon(selected),
                    label: label,
                  ),
              ],
            ),
    );
  }
}

class _OrganizationTitle extends ConsumerWidget {
  const new();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final org = ref.watch(organizationProvider).value;
    if (org == null) return const Text(productName);
    final logo = resolveMediaUrl(
      org.logoUrl,
      ref.watch(appConfigProvider).apiUrl,
    );
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (logo != null) ...[
          Image(
            image: CachedNetworkImageProvider(logo.toString()),
            width: 24,
            height: 24,
            excludeFromSemantics: true,
            errorBuilder: (_, _, _) => const SizedBox.shrink(),
          ),
          const SizedBox(width: 8),
        ],
        Flexible(child: Text(org.name, overflow: TextOverflow.ellipsis)),
      ],
    );
  }
}

class _NotificationsButton extends ConsumerWidget {
  const new();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final count = ref.watch(unreadCountProvider).value ?? 0;
    final label = AppLocalizations.of(context).notificationsButton(count);
    void open() => context.push(Routes.notifications);
    return Semantics(
      label: label,
      button: true,
      excludeSemantics: true,
      onTap: open,
      child: IconButton(
        tooltip: label,
        onPressed: open,
        icon: Badge(
          isLabelVisible: count > 0,
          label: Text(count > 99 ? '99+' : '$count'),
          child: const Icon(Icons.notifications_outlined),
        ),
      ),
    );
  }
}

class _ProfileButton extends ConsumerWidget {
  const new();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    if (auth is! AuthSignedIn) return const SizedBox.shrink();
    final user = auth.session.user;
    return IconButton(
      tooltip: AppLocalizations.of(context).profileButton,
      onPressed: () => context.push(Routes.profile),
      icon: PersonAvatar(
        fullName: user.fullName,
        avatarUrl: user.avatarUrl,
        size: 32,
      ),
    );
  }
}
