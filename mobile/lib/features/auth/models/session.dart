import 'package:flutter/foundation.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';

/// The tokens a mobile sign-in or refresh answers with.
@immutable
class SessionTokens {
  const new({
    required this.accessToken,
    required this.accessTokenExpiresAt,
    required this.refreshToken,
    required this.refreshTokenExpiresAt,
  });

  factory fromJson(Map<String, Object?> json) => SessionTokens(
    accessToken: json['accessToken']! as String,
    accessTokenExpiresAt: DateTime.parse(
      json['accessTokenExpiresAt']! as String,
    ),
    refreshToken: json['refreshToken']! as String,
    refreshTokenExpiresAt: DateTime.parse(
      json['refreshTokenExpiresAt']! as String,
    ),
  );

  final String accessToken;
  final DateTime accessTokenExpiresAt;
  final String refreshToken;
  final DateTime refreshTokenExpiresAt;
}

/// A sign-in answer: who, and their tokens.
typedef AuthBody = ({PublicUser user, SessionTokens tokens});

AuthBody authBodyFromJson(Map<String, Object?> json) => (
  user: PublicUser.fromJson(json['user']! as Map<String, Object?>),
  tokens: SessionTokens.fromJson(json),
);

/// Who is signed in, and where.
@immutable
class Session {
  const new({
    required this.user,
    required this.workspaceSlug,
    this.isDemo = false,
  });

  final PublicUser user;
  final String workspaceSlug;
  final bool isDemo;

  @override
  bool operator ==(Object other) =>
      other is Session &&
      other.user == user &&
      other.workspaceSlug == workspaceSlug &&
      other.isDemo == isDemo;

  @override
  int get hashCode => Object.hash(user, workspaceSlug, isDemo);
}
