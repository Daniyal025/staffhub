/// Every path the app knows.
abstract final class Routes {
  static const start = '/start';
  static const welcome = '/welcome';
  static const workspace = '/workspace';
  static const login = '/login';
  static const demo = '/demo';
  static const home = '/home';
  static const news = '/news';
  static const post = '/news/:postId';
  static const newAnnouncement = '/news/new-announcement';
  static const directory = '/directory';
  static const person = '/directory/:userId';
  static const notifications = '/notifications';
  static const profile = '/profile';
  static const leave = '/leave';
  static const leaveRequest = '/leave/requests/:requestId';
  static const requestLeave = '/leave/new';
  static const approvals = '/leave/approvals';
  static const helpdesk = '/helpdesk';
  static const newTicket = '/helpdesk/new';
  static const ticket = '/helpdesk/tickets/:ticketId';

  /// Paths a signed-out person may be on.
  static const Set<String> public = {start, welcome, workspace, login, demo};

  /// Signed-in pages a link may lead back to after signing in.
  static final List<RegExp> _signedIn = [
    RegExp(r'^/home$'),
    RegExp(r'^/news(/[\w-]+)?$'),
    RegExp(r'^/directory(/[\w-]+)?$'),
    RegExp(r'^/notifications$'),
    RegExp(r'^/profile$'),
    RegExp(r'^/leave(/new|/approvals|/requests/[\w-]+)?$'),
    RegExp(r'^/helpdesk(/new|/tickets/[\w-]+)?$'),
  ];

  /// Whether [path] is a signed-in page of this app (never another site).
  static bool isSignedInPath(String path) =>
      _signedIn.any((pattern) => pattern.hasMatch(path));

  static String postPath(String postId) => '$news/$postId';
  static String personPath(String userId) => '$directory/$userId';
  static String leaveRequestPath(String requestId) =>
      '$leave/requests/$requestId';
  static String ticketPath(String ticketId) => '$helpdesk/tickets/$ticketId';
}
