import 'package:flutter/foundation.dart';
import 'package:staffhub_mobile/core/formatting/calendar_date.dart';
import 'package:staffhub_mobile/core/json.dart';
import 'package:staffhub_mobile/core/models/user_summary.dart';

/// Where a leave request stands.
enum LeaveStatus {
  pending,
  approved,
  rejected,
  cancelled;

  /// Reads the API's status; anything else is a contract break.
  static LeaveStatus parse(Object? value) => values.firstWhere(
    (status) => status.name == value,
    orElse: () => throw FormatException('Unknown leave status', value),
  );
}

/// A kind of leave, as records name it.
@immutable
class LeaveTypeRef {
  const new({
    required this.id,
    required this.name,
    this.colour,
    this.isPaid = true,
  });

  factory fromJson(Json json) => LeaveTypeRef(
    id: json['id']! as String,
    name: json['name']! as String,
    colour: nonEmpty(json['colour'] as String?),
    isPaid: json['isPaid'] as bool? ?? true,
  );

  final String id;
  final String name;

  /// A `#RRGGBB` colour, when the type has one.
  final String? colour;
  final bool isPaid;

  @override
  bool operator ==(Object other) =>
      other is LeaveTypeRef &&
      other.id == id &&
      other.name == name &&
      other.colour == colour &&
      other.isPaid == isPaid;

  @override
  int get hashCode => Object.hash(id, name, colour, isPaid);
}

/// One leave type's days for a year.
@immutable
class LeaveBalance {
  const new({
    required this.leaveType,
    required this.tracksBalance,
    required this.year,
    required this.entitled,
    required this.approved,
    required this.pending,
    this.available,
  });

  factory fromJson(Json json) {
    final type = jsonMap(json, 'leaveType');
    return LeaveBalance(
      leaveType: LeaveTypeRef.fromJson(type),
      tracksBalance: type['tracksBalance'] as bool? ?? true,
      year: json['year']! as int,
      entitled: json['entitled']! as num,
      approved: json['approved'] as num? ?? 0,
      pending: json['pending'] as num? ?? 0,
      available: json['available'] as num?,
    );
  }

  final LeaveTypeRef leaveType;
  final bool tracksBalance;
  final int year;
  final num entitled;
  final num approved;
  final num pending;

  /// Days still free to request; null when the type has no limit.
  final num? available;
}

/// A request for leave.
@immutable
class LeaveRequest {
  const new({
    required this.id,
    required this.user,
    required this.leaveType,
    required this.startDate,
    required this.endDate,
    required this.halfDay,
    required this.workingDays,
    required this.status,
    required this.createdAt,
    required this.canDecide,
    required this.canCancel,
    this.reason,
    this.decidedBy,
    this.decidedAt,
    this.decisionNote,
  });

  factory fromJson(Json json) => LeaveRequest(
    id: json['id']! as String,
    user: UserSummary.fromJson(jsonMap(json, 'user')),
    leaveType: LeaveTypeRef.fromJson(jsonMap(json, 'leaveType')),
    startDate: parseCalendarDate(json['startDate']! as String),
    endDate: parseCalendarDate(json['endDate']! as String),
    halfDay: json['halfDay'] as bool? ?? false,
    workingDays: json['workingDays']! as num,
    reason: nonEmpty(json['reason'] as String?),
    status: LeaveStatus.parse(json['status']),
    decidedBy: switch (json['decidedBy']) {
      final Json by => UserSummary.fromJson(by),
      _ => null,
    },
    decidedAt: jsonTime(json, 'decidedAt'),
    decisionNote: nonEmpty(json['decisionNote'] as String?),
    createdAt: DateTime.parse(json['createdAt']! as String),
    canDecide: json['canDecide'] as bool? ?? false,
    canCancel: json['canCancel'] as bool? ?? false,
  );

  final String id;
  final UserSummary user;
  final LeaveTypeRef leaveType;

  /// Local midnights of the first and last calendar days.
  final DateTime startDate;
  final DateTime endDate;
  final bool halfDay;
  final num workingDays;
  final String? reason;
  final LeaveStatus status;
  final UserSummary? decidedBy;
  final DateTime? decidedAt;
  final String? decisionNote;
  final DateTime createdAt;

  /// Whether this person may approve or reject it.
  final bool canDecide;

  /// Whether this person may cancel it.
  final bool canCancel;

  LeaveRequest copyWith({
    LeaveStatus? status,
    bool? canDecide,
    bool? canCancel,
  }) => LeaveRequest(
    id: id,
    user: user,
    leaveType: leaveType,
    startDate: startDate,
    endDate: endDate,
    halfDay: halfDay,
    workingDays: workingDays,
    reason: reason,
    status: status ?? this.status,
    decidedBy: decidedBy,
    decidedAt: decidedAt,
    decisionNote: decisionNote,
    createdAt: createdAt,
    canDecide: canDecide ?? this.canDecide,
    canCancel: canCancel ?? this.canCancel,
  );
}
