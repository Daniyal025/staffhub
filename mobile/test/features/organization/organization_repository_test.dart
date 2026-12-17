import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/organization/data/organization_repository.dart';
import 'package:staffhub_mobile/features/organization/models/organization.dart';

import '../../support/fake_adapter.dart';

void main() {
  Map<String, Object?> fixture() => jsonDecode(
    File('../api/test/fixtures/contracts/organization.json').readAsStringSync(),
  ) as Map<String, Object?>;

  test('decodes the API contract fixture', () {
    expect(
      Organization.fromJson(fixture()),
      const Organization(
        id: '00000000-0000-4000-8000-000000000001',
        slug: 'test-org',
        name: 'Test Organisation',
        isSandbox: false,
      ),
    );
  });

  test('fetch reads GET /api/v1/organization', () async {
    final adapter = FakeAdapter()
      ..reply('GET /api/v1/organization', 200, {
        ...fixture(),
        'isSandbox': true,
        'expiresAt': '2026-12-17T10:00:00.000Z',
      });
    final result = await OrganizationRepository(fakeDio(adapter)).fetch();
    final org = (result as Ok<Organization, Failure>).value;
    expect(org.isSandbox, isTrue);
    expect(org.expiresAt, DateTime.utc(2026, 12, 17, 10));
  });
}
