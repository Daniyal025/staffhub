import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/directory/data/directory_repository.dart';
import 'package:staffhub_mobile/features/directory/models/department.dart';
import 'package:staffhub_mobile/features/directory/models/person.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';

void main() {
  late FakeAdapter adapter;
  late DirectoryRepository repo;

  setUp(() {
    adapter = FakeAdapter();
    repo = DirectoryRepository(fakeDio(adapter));
  });

  test('decodes the directory, profile and departments fixtures', () async {
    adapter
      ..reply('GET /api/v1/directory', 200, contract('directory'))
      ..reply(
        'GET /api/v1/directory/31432d75-855c-476a-a195-cc02b3440fea',
        200,
        contract('directory-profile'),
      )
      ..reply('GET /api/v1/departments', 200, contract('departments'));
    final people =
        (await repo.people() as Ok<Paged<DirectoryPerson>, Failure>).value;
    expect(people.total, 65);
    expect(people.items.first.fullName, 'Aiko Sandoval');
    expect(people.items.first.phone, '+1 555 0142');
    expect(people.items.first.departmentName, 'IT Services');

    final profile = (await repo.person(
      '31432d75-855c-476a-a195-cc02b3440fea',
    ) as Ok<PersonProfile, Failure>).value;
    expect(profile.person.fullName, 'Alex Morgan');
    expect(profile.manager, isNull);
    expect(profile.directReports.map((p) => p.fullName), [
      'Amara Tanaka',
      'Callum Tanaka',
    ]);

    final departments =
        (await repo.departments() as Ok<List<Department>, Failure>).value;
    expect(departments.first.name, 'Facilities');
    expect(departments.first.slug, 'facilities');
  });

  test('people sends the search, department and page', () async {
    adapter.reply('GET /api/v1/directory', 200, contract('directory'));
    await repo.people(q: 'sam', departmentId: 'd1');
    expect(adapter.requests.single.uri.queryParameters, {
      'page': '1',
      'pageSize': '20',
      'q': 'sam',
      'departmentId': 'd1',
    });
  });
}
