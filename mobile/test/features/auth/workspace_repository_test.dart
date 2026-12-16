import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';
import 'package:staffhub_mobile/features/auth/data/workspace_repository.dart';
import 'package:staffhub_mobile/features/auth/models/workspace_slug.dart';

import '../../support/fake_adapter.dart';

void main() {
  test('normaliseWorkspaceSlug trims, lower-cases and joins words', () {
    expect(normaliseWorkspaceSlug('  Acme Health '), 'acme-health');
    expect(normaliseWorkspaceSlug('st_marys  school'), 'st-marys-school');
  });

  test('validateWorkspaceSlug follows the API pattern and length', () {
    expect(validateWorkspaceSlug(''), WorkspaceSlugProblem.empty);
    expect(validateWorkspaceSlug('ab'), WorkspaceSlugProblem.invalid);
    expect(validateWorkspaceSlug('a' * 33), WorkspaceSlugProblem.invalid);
    expect(validateWorkspaceSlug('acme-'), WorkspaceSlugProblem.invalid);
    expect(validateWorkspaceSlug('acme.com'), WorkspaceSlugProblem.invalid);
    expect(validateWorkspaceSlug('acme-health'), isNull);
  });

  late FakeAdapter adapter;
  late WorkspaceRepository repo;

  setUp(() {
    adapter = FakeAdapter();
    repo = WorkspaceRepository(fakeDio(adapter));
  });

  test('lookUp answers with the workspace', () async {
    adapter.reply('GET /api/v1/workspaces/acme', 200, {
      'slug': 'acme',
      'name': 'Acme Health',
    });
    expect(
      await repo.lookUp('acme'),
      const Ok<RememberedWorkspace, Failure>(
        RememberedWorkspace(slug: 'acme', name: 'Acme Health'),
      ),
    );
  });

  test('lookUp of an unknown workspace is WORKSPACE_NOT_FOUND', () async {
    adapter.reply(
      'GET /api/v1/workspaces/acme',
      404,
      problem(404, 'WORKSPACE_NOT_FOUND'),
    );
    expect(
      await repo.lookUp('acme'),
      const Err<RememberedWorkspace, Failure>(
        ApiFailure(status: 404, code: 'WORKSPACE_NOT_FOUND'),
      ),
    );
  });

  test('findWorkspaces and requestPasswordReset post the email', () async {
    adapter
      ..reply('POST /api/v1/workspaces/find', 202)
      ..reply('POST /api/v1/auth/forgot-password', 202);
    expect(
      await repo.findWorkspaces('sam@acme.test'),
      isA<Ok<void, Failure>>(),
    );
    expect(
      await repo.requestPasswordReset(
        workspace: 'acme',
        email: 'sam@acme.test',
      ),
      isA<Ok<void, Failure>>(),
    );
    expect(adapter.requests.first.data, {'email': 'sam@acme.test'});
    expect(adapter.requests.last.data, {
      'workspace': 'acme',
      'email': 'sam@acme.test',
    });
  });
}
