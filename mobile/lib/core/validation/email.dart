final _emailPattern = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');

/// What is wrong with an email address someone typed, if anything.
enum EmailProblem { empty, invalid }

EmailProblem? validateEmail(String input) {
  final email = input.trim();
  if (email.isEmpty) return EmailProblem.empty;
  return _emailPattern.hasMatch(email) ? null : EmailProblem.invalid;
}
