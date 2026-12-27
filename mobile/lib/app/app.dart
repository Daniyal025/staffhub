import 'dart:async';

import 'package:flutter_localizations/flutter_localizations.dart'
    show GlobalWidgetsLocalizations;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/router.dart';
import 'package:staffhub_mobile/core/config/product.dart';
import 'package:staffhub_mobile/core/theme/app_theme.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/theme/theme_mode.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// The StaffHub app. Looks for a stored session as it starts.
class StaffHubApp extends ConsumerStatefulWidget {
  const new({super.key});

  @override
  ConsumerState<StaffHubApp> createState() => _StaffHubAppState();
}

class _StaffHubAppState extends ConsumerState<StaffHubApp> {
  @override
  void initState() {
    super.initState();
    unawaited(ref.read(authControllerProvider.notifier).restore());
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp.router(
      title: productName,
      debugShowCheckedModeBanner: false,
      theme: buildTheme(StaffHubTokens.light, Brightness.light),
      darkTheme: buildTheme(StaffHubTokens.dark, Brightness.dark),
      themeMode: ref.watch(themeModeProvider),
      localizationsDelegates: const [
        AppLocalizations.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
      ],
      supportedLocales: AppLocalizations.supportedLocales,
      routerConfig: ref.watch(routerProvider),
    );
  }
}
