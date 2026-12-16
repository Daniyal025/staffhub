final _notDialable = RegExp(r'[^+\d]');
final _digit = RegExp(r'\d');

/// A `tel:` link for [phone], keeping only `+` and digits; null when fewer
/// than three digits are left.
Uri? telUri(String phone) {
  final dialable = phone.replaceAll(_notDialable, '');
  if (_digit.allMatches(dialable).length < 3) return null;
  return Uri(scheme: 'tel', path: dialable);
}

/// A `mailto:` link for [email].
Uri mailtoUri(String email) => Uri(scheme: 'mailto', path: email.trim());
