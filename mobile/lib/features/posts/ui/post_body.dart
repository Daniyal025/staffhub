import 'dart:async';

import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/platform/launcher.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';

/// The link schemes a post may open.
const safeLinkSchemes = {'http', 'https', 'mailto', 'tel'};

/// The link to open for [href], or null when it is not safe to open.
Uri? safeLink(String? href) {
  final uri = href == null ? null : Uri.tryParse(href.trim());
  if (uri == null || !safeLinkSchemes.contains(uri.scheme.toLowerCase())) {
    return null;
  }
  return uri;
}

/// A post's Markdown body. Only web, mail and phone links open; images show
/// their alt text and are never fetched; raw HTML shows as text.
class PostBody extends ConsumerWidget {
  const new({required this.bodyMd, super.key});

  final String bodyMd;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final launcher = ref.watch(launcherProvider);
    return SelectionArea(
      child: MarkdownBody(
        data: bodyMd,
        styleSheet: _styleSheet(context),
        onTapLink: (text, href, title) {
          final uri = safeLink(href);
          if (uri != null) unawaited(launcher.open(uri));
        },
        imageBuilder: (uri, title, alt) => Text(
          alt == null || alt.isEmpty ? '' : '[$alt]',
          style: TextStyle(color: context.tokens.inkMuted),
        ),
      ),
    );
  }

  MarkdownStyleSheet _styleSheet(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final tokens = context.tokens;
    final body = text.bodyLarge?.copyWith(height: 1.5, color: tokens.ink);
    final code = TextStyle(
      fontFamily: 'monospace',
      fontSize: (body?.fontSize ?? 16) * 0.9,
      color: tokens.ink,
      backgroundColor: tokens.canvas,
    );
    final panel = BoxDecoration(
      color: tokens.canvas,
      borderRadius: BorderRadius.circular(tokens.radiusControl),
      border: Border.all(color: tokens.line),
    );
    return MarkdownStyleSheet(
      p: body,
      a: body?.copyWith(
        color: tokens.primary,
        decoration: TextDecoration.underline,
      ),
      h1: text.headlineSmall,
      h2: text.titleLarge,
      h3: text.titleMedium,
      h4: text.titleSmall,
      h5: text.titleSmall,
      h6: text.titleSmall,
      em: const TextStyle(fontStyle: FontStyle.italic),
      strong: const TextStyle(fontWeight: FontWeight.w600),
      del: const TextStyle(decoration: TextDecoration.lineThrough),
      code: code,
      codeblockPadding: const EdgeInsets.all(12),
      codeblockDecoration: panel,
      blockquote: body?.copyWith(color: tokens.inkMuted),
      blockquotePadding: const EdgeInsets.symmetric(horizontal: 12),
      blockquoteDecoration: BoxDecoration(
        border: BorderDirectional(
          start: BorderSide(color: tokens.line, width: 3),
        ),
      ),
      listBullet: body,
      tableHead: body?.copyWith(fontWeight: FontWeight.w600),
      tableBody: body,
      tableBorder: TableBorder.all(color: tokens.line),
      tableCellsPadding: const EdgeInsets.all(8),
      horizontalRuleDecoration: BoxDecoration(
        border: Border(top: BorderSide(color: tokens.line)),
      ),
      blockSpacing: 12,
      listIndent: 24,
    );
  }
}
