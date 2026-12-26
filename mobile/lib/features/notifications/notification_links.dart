import 'package:staffhub_mobile/app/routes.dart';

final _post = RegExp(r'^/posts/([^/?#]+)$');
final _person = RegExp(r'^/directory/([^/?#]+)$');
final _leaveRequest = RegExp(r'^/leave/requests/([^/?#]+)$');
final _ticket = RegExp(r'^/helpdesk/tickets/([^/?#]+)$');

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
  if (_leaveRequest.firstMatch(link) case final match?) {
    return Routes.leaveRequestPath(match.group(1)!);
  }
  if (link == '/leave/approvals') return Routes.approvals;
  if (_ticket.firstMatch(link) case final match?) {
    return Routes.ticketPath(match.group(1)!);
  }
  return null;
}
