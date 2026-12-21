import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/validation/search.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/core/widgets/person_avatar.dart';
import 'package:staffhub_mobile/features/directory/directory_notifier.dart';
import 'package:staffhub_mobile/features/directory/models/person.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// How long typing must pause before a search is sent.
const _searchDebounce = Duration(milliseconds: 300);

/// The staff directory, searchable and filtered by department.
class DirectoryScreen extends ConsumerStatefulWidget {
  const new({super.key});

  @override
  ConsumerState<DirectoryScreen> createState() => _DirectoryScreenState();
}

class _DirectoryScreenState extends ConsumerState<DirectoryScreen> {
  final _search = TextEditingController();
  Timer? _debounce;

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  void _searchChanged(String text) {
    _debounce?.cancel();
    _debounce = Timer(
      _searchDebounce,
      () => ref.read(directoryQueryProvider.notifier).search(text),
    );
  }

  void _clearSearch() {
    _debounce?.cancel();
    _search.clear();
    ref.read(directoryQueryProvider.notifier).search('');
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final query = ref.watch(directoryQueryProvider);
    final departments = ref.watch(departmentsProvider).value ?? const [];
    final gutter = context.tokens.gutterNarrow;
    return Column(
      children: [
        Padding(
          padding: EdgeInsetsDirectional.fromSTEB(gutter, gutter, gutter, 8),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TextField(
                maxLength: maxSearchLength,
                controller: _search,
                textInputAction: TextInputAction.search,
                decoration: InputDecoration(
                  labelText: l10n.directorySearch,
                  counterText: '',
                  prefixIcon: const Icon(Icons.search),
                ),
                onChanged: _searchChanged,
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String?>(
                initialValue: query.departmentId,
                isExpanded: true,
                decoration: InputDecoration(
                  labelText: l10n.directoryDepartment,
                ),
                items: [
                  DropdownMenuItem(child: Text(l10n.directoryAllDepartments)),
                  for (final department in departments)
                    DropdownMenuItem(
                      value: department.id,
                      child: Text(department.name),
                    ),
                ],
                onChanged: ref
                    .read(directoryQueryProvider.notifier)
                    .showDepartment,
              ),
            ],
          ),
        ),
        Expanded(
          child: _People(query: query, onClearSearch: _clearSearch),
        ),
      ],
    );
  }
}

class _People extends ConsumerWidget {
  const new({required this.query, required this.onClearSearch});

  final DirectoryQuery query;
  final VoidCallback onClearSearch;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final provider = directoryProvider(query);
    final searching = query.q.isNotEmpty || query.departmentId != null;
    return AsyncBody<DirectoryState>(
      value: ref.watch(provider),
      onRetry: () => ref.invalidate(provider),
      isEmpty: (people) => people.items.isEmpty,
      empty: Center(
        child: Padding(
          padding: EdgeInsets.all(context.tokens.spacePanel),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                searching ? l10n.directoryEmptySearch : l10n.directoryEmpty,
                textAlign: TextAlign.center,
              ),
              if (query.q.isNotEmpty) ...[
                const SizedBox(height: 12),
                TextButton(
                  onPressed: onClearSearch,
                  child: Text(l10n.actionClearSearch),
                ),
              ],
            ],
          ),
        ),
      ),
      data: (people) => RefreshIndicator(
        onRefresh: () => ref.read(provider.notifier).refresh(),
        child: NotificationListener<ScrollNotification>(
          onNotification: (note) {
            if (note.metrics.extentAfter < 400) {
              unawaited(ref.read(provider.notifier).loadMore());
            }
            return false;
          },
          child: ListView.builder(
            physics: const AlwaysScrollableScrollPhysics(),
            itemCount: people.items.length + 1,
            itemBuilder: (context, index) => index < people.items.length
                ? PersonTile(people.items[index])
                : _Footer(people: people, query: query),
          ),
        ),
      ),
    );
  }
}

/// One person in the directory list.
class PersonTile extends StatelessWidget {
  const new(this.person, {super.key});

  final DirectoryPerson person;

  @override
  Widget build(BuildContext context) => ListTile(
    leading: PersonAvatar(
      fullName: person.fullName,
      avatarUrl: person.avatarUrl,
    ),
    title: Text(person.fullName),
    subtitle: person.role.isEmpty ? null : Text(person.role),
    onTap: () => context.push(Routes.personPath(person.id)),
  );
}

class _Footer extends ConsumerWidget {
  const new({required this.people, required this.query});

  final DirectoryState people;
  final DirectoryQuery query;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final failure = people.loadMoreFailure;
    if (failure != null) {
      return ErrorPanel(
        message: failureMessage(failure, AppLocalizations.of(context)),
        onRetry: () =>
            unawaited(ref.read(directoryProvider(query).notifier).loadMore()),
      );
    }
    if (!people.hasMore) return const SizedBox(height: 24);
    return const Padding(
      padding: EdgeInsets.all(16),
      child: Center(child: CircularProgressIndicator()),
    );
  }
}
