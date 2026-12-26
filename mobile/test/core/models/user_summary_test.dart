import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/models/user_summary.dart';

void main() {
  test('an empty job title reads as none', () {
    final user = UserSummary.fromJson(const {
      'id': 'u1',
      'fullName': 'Sam',
      'jobTitle': '',
      'avatarUrl': null,
    });
    expect(user.jobTitle, isNull);
    expect(user.avatarUrl, isNull);
  });

  test('a job title and avatar are kept', () {
    final user = UserSummary.fromJson(const {
      'id': 'u1',
      'fullName': 'Sam',
      'jobTitle': 'Nurse',
      'avatarUrl': '/files/a',
    });
    expect(user.jobTitle, 'Nurse');
    expect(user.avatarUrl, '/files/a');
  });
}
