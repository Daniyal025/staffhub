final _separators = RegExp(r'[\s_]+');
final _slugPattern = RegExp(r'^[a-z0-9]+(-[a-z0-9]+)*$');

/// What someone typed as a workspace name, in the form the API uses.
String normaliseWorkspaceSlug(String input) =>
    input.trim().toLowerCase().replaceAll(_separators, '-');

/// What is wrong with a normalised workspace name, if anything.
enum WorkspaceSlugProblem { empty, invalid }

WorkspaceSlugProblem? validateWorkspaceSlug(String slug) {
  if (slug.isEmpty) return WorkspaceSlugProblem.empty;
  final fits =
      slug.length >= 3 && slug.length <= 32 && _slugPattern.hasMatch(slug);
  return fits ? null : WorkspaceSlugProblem.invalid;
}
