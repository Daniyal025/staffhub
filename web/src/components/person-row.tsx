import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Avatar } from './ui/avatar';

export interface PersonSummary {
  id: string;
  fullName: string;
  jobTitle: string;
  avatarUrl: string | null;
}

/** A person's photo or initials, name and title, linking to their profile. */
export function PersonRow({
  person,
  slug,
  detail,
}: {
  person: PersonSummary;
  slug: string;
  detail?: ReactNode;
}) {
  return (
    <Link
      to={`/w/${slug}/directory/${person.id}`}
      className="flex items-center gap-3 rounded-control p-2 hover:bg-ink/5"
    >
      <Avatar name={person.fullName} src={person.avatarUrl} />
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold">{person.fullName}</span>
        <span className="truncate text-sm text-ink-muted">{person.jobTitle}</span>
        {detail}
      </span>
    </Link>
  );
}
