import { PageTitle, PublicLayout } from '@/components/layout/public-layout';
import { Button } from '@/components/ui/button';
import { productName } from '@/lib/product';

/** The API could not be reached when the page loaded; the session may be fine. */
export function UnreachablePage({ onRetry }: { onRetry: () => void }) {
  return (
    <PublicLayout>
      <PageTitle
        title={`${productName} can't be reached right now.`}
        intro={`Check your connection. If it's working, ${productName} may be restarting: try again in a minute.`}
      />
      <Button onClick={onRetry}>Try again</Button>
    </PublicLayout>
  );
}
