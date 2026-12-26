import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/not_found_screen.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/app/shell/app_shell.dart';
import 'package:staffhub_mobile/app/start_screen.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/ui/login_screen.dart';
import 'package:staffhub_mobile/features/auth/ui/welcome_screen.dart';
import 'package:staffhub_mobile/features/auth/ui/workspace_screen.dart';
import 'package:staffhub_mobile/features/demo/ui/demo_screen.dart';
import 'package:staffhub_mobile/features/directory/ui/directory_screen.dart';
import 'package:staffhub_mobile/features/directory/ui/person_screen.dart';
import 'package:staffhub_mobile/features/helpdesk/ui/helpdesk_screen.dart';
import 'package:staffhub_mobile/features/helpdesk/ui/new_ticket_screen.dart';
import 'package:staffhub_mobile/features/helpdesk/ui/ticket_screen.dart';
import 'package:staffhub_mobile/features/home/ui/home_screen.dart';
import 'package:staffhub_mobile/features/leave/ui/approvals_screen.dart';
import 'package:staffhub_mobile/features/leave/ui/leave_request_screen.dart';
import 'package:staffhub_mobile/features/leave/ui/leave_screen.dart';
import 'package:staffhub_mobile/features/leave/ui/request_leave_screen.dart';
import 'package:staffhub_mobile/features/notifications/ui/notifications_screen.dart';
import 'package:staffhub_mobile/features/posts/ui/new_announcement_screen.dart';
import 'package:staffhub_mobile/features/posts/ui/news_screen.dart';
import 'package:staffhub_mobile/features/posts/ui/post_screen.dart';
import 'package:staffhub_mobile/features/profile/ui/profile_screen.dart';

/// Where [auth] sends someone who asked for [uri], or null to stay.
///
/// A signed-in page asked for before the session is known is kept in a
/// `from` parameter, and opened once signed in.
///
/// A [demoOnly] build has no sign-in: signed out, there is only the demo.
Future<String?> redirectFor({
  required AuthState auth,
  required Uri uri,
  required Future<RememberedWorkspace?> Function() remembered,
  bool demoOnly = false,
}) async {
  final path = uri.path;
  final isPublic = Routes.public.contains(path);
  final from = switch (uri.queryParameters['from']) {
    final String from when Routes.isSignedInPath(from) => from,
    _ => Routes.isSignedInPath(path) ? path : null,
  };
  String keeping(String target) => from == null
      ? target
      : Uri(path: target, queryParameters: {'from': from}).toString();
  switch (auth) {
    case AuthRestoring() || AuthUnreachable():
      return path == Routes.start ? null : keeping(Routes.start);
    case AuthSignedOut() when demoOnly:
      return path == Routes.welcome || path == Routes.demo
          ? null
          : keeping(Routes.welcome);
    case AuthSignedOut():
      final hasWorkspace = await remembered() != null;
      if (path == Routes.login && !hasWorkspace) {
        return keeping(Routes.workspace);
      }
      if (isPublic && path != Routes.start) return null;
      return keeping(hasWorkspace ? Routes.login : Routes.welcome);
    case AuthSignedIn():
      return isPublic ? from ?? Routes.home : null;
  }
}

Page<void> _page(GoRouterState state, Widget child) =>
    MaterialPage<void>(key: state.pageKey, child: child);

GoRoute _route(
  String path,
  Widget Function(GoRouterState state) build, {
  List<RouteBase> routes = const [],
  GlobalKey<NavigatorState>? parent,
}) => GoRoute(
  path: path,
  parentNavigatorKey: parent,
  pageBuilder: (_, state) => _page(state, build(state)),
  routes: routes,
);

/// The app's single router. It follows the session state.
final routerProvider = Provider<GoRouter>((ref) {
  final authChanges = ValueNotifier<AuthState>(
    ref.read(authControllerProvider),
  );
  ref.listen(authControllerProvider, (_, next) => authChanges.value = next);

  // Posts and people open over the tabs, on the root navigator.
  final rootKey = GlobalKey<NavigatorState>();
  final router = GoRouter(
    navigatorKey: rootKey,
    initialLocation: Routes.start,
    refreshListenable: authChanges,
    redirect: (context, state) => redirectFor(
      auth: ref.read(authControllerProvider),
      uri: state.uri,
      remembered: () => ref.read(workspacePrefsProvider).read(),
      demoOnly: ref.read(appConfigProvider).demoOnly,
    ),
    errorPageBuilder: (context, state) => _page(state, const NotFoundScreen()),
    routes: [
      _route(Routes.start, (_) => const StartScreen()),
      _route(Routes.welcome, (_) => const WelcomeScreen()),
      _route(Routes.workspace, (_) => const WorkspaceScreen()),
      _route(Routes.login, (_) => const LoginScreen()),
      _route(Routes.demo, (_) => const DemoScreen()),
      StatefulShellRoute.indexedStack(
        builder: (context, state, shell) => AppShell(navigationShell: shell),
        branches: [
          StatefulShellBranch(
            routes: [_route(Routes.home, (_) => const HomeScreen())],
          ),
          StatefulShellBranch(
            routes: [
              _route(
                Routes.news,
                (_) => const NewsScreen(),
                routes: [
                  // Before :postId, which would otherwise take it.
                  _route(
                    'new-announcement',
                    (_) => const NewAnnouncementScreen(),
                    parent: rootKey,
                  ),
                  _route(
                    ':postId',
                    (state) =>
                        PostScreen(postId: state.pathParameters['postId']!),
                    parent: rootKey,
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              _route(
                Routes.directory,
                (_) => const DirectoryScreen(),
                routes: [
                  _route(
                    ':userId',
                    (state) =>
                        PersonScreen(userId: state.pathParameters['userId']!),
                    parent: rootKey,
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              _route(
                Routes.leave,
                (_) => const LeaveScreen(),
                routes: [
                  _route(
                    'new',
                    (_) => const RequestLeaveScreen(),
                    parent: rootKey,
                  ),
                  _route(
                    'approvals',
                    (_) => const ApprovalsScreen(),
                    parent: rootKey,
                  ),
                  _route(
                    'requests/:requestId',
                    (state) => LeaveRequestScreen(
                      requestId: state.pathParameters['requestId']!,
                    ),
                    parent: rootKey,
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              _route(
                Routes.helpdesk,
                (_) => const HelpdeskScreen(),
                routes: [
                  _route(
                    'new',
                    (_) => const NewTicketScreen(),
                    parent: rootKey,
                  ),
                  _route(
                    'tickets/:ticketId',
                    (state) => TicketScreen(
                      ticketId: state.pathParameters['ticketId']!,
                    ),
                    parent: rootKey,
                  ),
                ],
              ),
            ],
          ),
        ],
      ),
      _route(Routes.notifications, (_) => const NotificationsScreen()),
      _route(Routes.profile, (_) => const ProfileScreen()),
    ],
  );
  ref.onDispose(() {
    router.dispose();
    authChanges.dispose();
  });
  return router;
});
