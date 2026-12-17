import 'package:flutter/foundation.dart';
import 'package:staffhub_mobile/core/json.dart';
import 'package:staffhub_mobile/features/posts/models/post.dart';

@immutable
class LeaveTypeRef {
  const new({
    required this.id,
    required this.name,
    required this.colour,
    required this.tracksBalance,
  });

  factory fromJson(Json json) => LeaveTypeRef(
    id: json['id']! as String,
    name: json['name']! as String,
    colour: json['colour'] as String?,
    tracksBalance: json['tracksBalance'] as bool? ?? true,
  );

  final String id;
  final String name;

  /// A `#RRGGBB` colour, when the type has one.
  final String? colour;
  final bool tracksBalance;
}

@immutable
class LeaveBalanceSummary {
  const new({
    required this.leaveType,
    required this.entitled,
    required this.available,
  });

  factory fromJson(Json json) => LeaveBalanceSummary(
    leaveType: LeaveTypeRef.fromJson(jsonMap(json, 'leaveType')),
    entitled: json['entitled']! as num,
    available: json['available']! as num,
  );

  final LeaveTypeRef leaveType;
  final num entitled;
  final num available;
}

@immutable
class TicketCounts {
  const new({
    required this.open,
    required this.inProgress,
    required this.overdue,
  });

  factory fromJson(Json json) => TicketCounts(
    open: json['open']! as int,
    inProgress: json['inProgress']! as int,
    overdue: json['overdue']! as int,
  );

  final int open;
  final int inProgress;
  final int overdue;

  bool get isEmpty => open == 0 && inProgress == 0 && overdue == 0;
}

@immutable
class PinnedPost {
  const new({required this.id, required this.kind, required this.title});

  factory fromJson(Json json) => PinnedPost(
    id: json['id']! as String,
    kind: PostKind.parse(json['kind']),
    title: json['title']! as String,
  );

  final String id;
  final PostKind kind;
  final String title;
}

@immutable
class Holiday {
  const new({required this.id, required this.date, required this.name});

  factory fromJson(Json json) => Holiday(
    id: json['id']! as String,
    date: jsonDate(json, 'date'),
    name: json['name']! as String,
  );

  final String id;

  /// A local calendar date.
  final DateTime date;
  final String name;
}

/// What Home shows: the person's own leave, tickets, pinned posts and dates.
@immutable
class Dashboard {
  const new({
    required this.leaveBalances,
    required this.tickets,
    required this.pinnedPosts,
    required this.upcomingHolidays,
    required this.pendingApprovals,
    required this.unreadNotifications,
  });

  factory fromJson(Json json) => Dashboard(
    leaveBalances: jsonList(
      json,
      'leaveBalances',
      LeaveBalanceSummary.fromJson,
    ),
    tickets: TicketCounts.fromJson(jsonMap(json, 'tickets')),
    pinnedPosts: jsonList(json, 'pinnedPosts', PinnedPost.fromJson),
    upcomingHolidays: jsonList(json, 'upcomingHolidays', Holiday.fromJson),
    pendingApprovals: json['pendingApprovals']! as int,
    unreadNotifications: json['unreadNotifications']! as int,
  );

  final List<LeaveBalanceSummary> leaveBalances;
  final TicketCounts tickets;
  final List<PinnedPost> pinnedPosts;
  final List<Holiday> upcomingHolidays;
  final int pendingApprovals;
  final int unreadNotifications;
}
