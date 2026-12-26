import { contactEmail } from '@/lib/product';

/** The public contact address as a mail link, or nothing in a build that has none. */
export function ContactLink() {
  if (!contactEmail) return null;
  return (
    <a href={`mailto:${contactEmail}`} className="font-semibold text-primary underline">
      {contactEmail}
    </a>
  );
}
