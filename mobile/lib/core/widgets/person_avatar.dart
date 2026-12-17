import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/widgets/media_url.dart';

/// Up to two initials from a full name.
String initialsOf(String fullName) {
  final words = fullName
      .trim()
      .split(RegExp(r'\s+'))
      .where((w) => w.isNotEmpty);
  final letters = [
    if (words.isNotEmpty) words.first.characters.first,
    if (words.length > 1) words.last.characters.first,
  ];
  return letters.join().toUpperCase();
}

/// A person's photo, or their initials. Decorative: the name sits beside it.
class PersonAvatar extends ConsumerWidget {
  const new({
    required this.fullName,
    this.avatarUrl,
    this.size = 40,
    super.key,
  });

  final String fullName;
  final String? avatarUrl;
  final double size;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tokens = context.tokens;
    final url = resolveMediaUrl(avatarUrl, ref.watch(appConfigProvider).apiUrl);
    return ExcludeSemantics(
      child: CircleAvatar(
        radius: size / 2,
        backgroundColor: tokens.primarySoft,
        foregroundColor: tokens.primary,
        foregroundImage: url == null
            ? null
            : CachedNetworkImageProvider(url.toString()),
        child: Text(
          initialsOf(fullName),
          style: TextStyle(fontSize: size * 0.38, fontWeight: FontWeight.w600),
        ),
      ),
    );
  }
}
