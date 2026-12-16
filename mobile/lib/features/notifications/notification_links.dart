import 'package:staffhub_mobile/app/routes.dart';

final _post = RegExp(r'^/posts/([^/?#]+)$');
final _person = RegExp(r'^/directory/([^/?#]+)$');

/// The app page for a notification's portal [link], or null when the app
/// has no page for it yet.
String? appRouteForLink(String? link) {
  if (link == null) return null;
  if (_post.firstMatch(link) case final match?) {
    return Routes.postPath(match.group(1)!);
  }
  if (_person.firstMatch(link) case final match?) {
    return Routes.personPath(match.group(1)!);
  }
  return null;
}
