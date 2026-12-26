import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// "How did we do?" with five stars; tapping one rates the ticket.
class RatingRow extends StatelessWidget {
  const new({required this.onRate, required this.busy, super.key});

  final ValueChanged<int> onRate;

  /// While a rating is being sent, the stars do nothing.
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          l10n.ticketRateQuestion,
          style: Theme.of(context).textTheme.titleSmall,
        ),
        Wrap(
          children: [
            for (var rating = 1; rating <= 5; rating++)
              IconButton(
                tooltip: l10n.ticketRateStar(rating),
                onPressed: busy ? null : () => onRate(rating),
                icon: const Icon(Icons.star_border),
              ),
          ],
        ),
      ],
    );
  }
}
