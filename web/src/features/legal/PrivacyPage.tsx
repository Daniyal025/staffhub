import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ContactLink } from '@/components/contact-link';
import { PageTitle, PublicLayout } from '@/components/layout/public-layout';
import { contactEmail, productName } from '@/lib/product';

const UPDATED = '27 December 2026';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl">{title}</h2>
      {children}
    </section>
  );
}

function List({ children }: { children: ReactNode }) {
  return <ul className="flex list-disc flex-col gap-2 pl-5">{children}</ul>;
}

/**
 * The privacy policy, linked from both clients and the app stores' listings. Every statement
 * describes what the code and the hosts do today: change it together with them.
 */
export function PrivacyPage() {
  return (
    <PublicLayout wide>
      <PageTitle
        title={`How ${productName} handles your data`}
        intro={`This covers the website, the Android app and the demo. Last updated ${UPDATED}.`}
      />

      <Section title="Who runs it">
        <p>
          {productName} is a free service run by one person, not a company.
          {contactEmail ? (
            <>
              {' '}
              For anything about your data, write to <ContactLink />.
            </>
          ) : null}
        </p>
        <p>
          Your organisation decides who joins its workspace and what is kept there. For questions
          about a record at work, such as your leave, ask your organisation first.
        </p>
      </Section>

      <Section title="What is stored">
        <List>
          <li>
            <strong>Your account:</strong> name, work email, job title, department, manager, start
            date and role, and your phone, extension, location and photo if they are added. Your
            password is stored only as a hash, which can't be turned back into the password.
          </li>
          <li>
            <strong>What people add:</strong> leave requests, tickets with their comments and
            attachments, news posts, who has acknowledged them, and documents.
          </li>
          <li>
            <strong>Sign-ins:</strong> each signed-in session, with its dates and the type of
            browser or phone.
          </li>
          <li>
            <strong>Changes:</strong> an audit log of who changed what in a workspace and when, with
            the IP address it came from. Server logs also hold IP addresses and the words you search
            for, for a short time.
          </li>
          <li>
            <strong>Emails sent to you:</strong> the address, subject and date.
          </li>
          <li>
            <strong>Abuse reports:</strong> what you write, and your email if you give it.
          </li>
        </List>
        <p>
          Your browser keeps one cookie that holds you signed in, your choice of light or dark
          theme, and which setup steps an owner has ticked off. The phone demo keeps its sign-in in
          your browser’s storage. The Android app keeps your sign-in, your workspace's name and your
          theme on the phone. It asks for no access to your contacts, location, camera or files.
        </p>
      </Section>

      <Section title="Who can see it">
        <List>
          <li>
            <strong>Everyone in your workspace</strong> sees your profile, and that you are away
            when your leave is approved, but not the type or reason.
          </li>
          <li>
            <strong>Your manager</strong> also sees the leave requests they decide.
          </li>
          <li>
            <strong>Admins and the owner of your workspace</strong> see all of its leave, tickets,
            documents and audit log.
          </li>
          <li>
            <strong>The person who runs {productName}</strong> uses a console that shows each
            workspace's name, dates, storage and number of people, and no names, posts, tickets or
            documents. They also look after the database and files, and open those only to fix a
            fault or when the law requires it.
          </li>
        </List>
        <p>Other workspaces can't see yours.</p>
      </Section>

      <Section title="Companies that process it">
        <p>These companies run parts of the service and hold data only for that purpose:</p>
        <List>
          <li>
            <strong>Amazon Web Services</strong> (United States) runs the server. All data passes
            through it, and it keeps recent server logs.
          </li>
          <li>
            <strong>Neon</strong> (United States) holds the database: everything listed above except
            files.
          </li>
          <li>
            <strong>Cloudflare</strong> delivers the website, passes requests to the server, and
            stores uploaded files. Its Turnstile check looks at your browser and IP address when you
            sign up, open a demo or report abuse, to keep bots out.
          </li>
          <li>
            <strong>Resend</strong> delivers email. It receives your address and the message.
          </li>
          <li>
            <strong>Google</strong> supplies the fonts in the phone demo on this website, and sees
            the IP address of anyone who opens it.
          </li>
        </List>
        <p>Data is encrypted on its way between your device, the server and these companies.</p>
      </Section>

      <Section title="How long it is kept">
        <List>
          <li>A workspace whose email is not confirmed within 7 days is deleted.</li>
          <li>A demo workspace is deleted after 24 hours.</li>
          <li>
            If no one signs in for 180 days, the workspace's owner gets an email. If still no one
            signs in, the workspace is deleted 30 days after that email.
          </li>
          <li>
            When an owner deletes a workspace, they have 7 days to change their mind. Then it is
            deleted with all its files.
          </li>
          <li>Emails sent to you are deleted from our records 30 days after they were written.</li>
          <li>
            The database host keeps 6 hours of history to recover from mistakes, so deleted data can
            remain there for that long.
          </li>
          <li>
            Everything else stays for as long as the workspace does. Abuse reports, and the log of
            what the person running {productName} did, have no end date.
          </li>
        </List>
        <p>Deletions run about once an hour, so they can happen a little after these times.</p>
      </Section>

      <Section title="Deleting your account">
        <p>
          In the app or on the website, open your profile and choose “Delete my account”. Without
          the app, use{' '}
          <Link to="/delete-account" className="font-semibold text-primary underline">
            the account deletion page
          </Link>
          .
          {contactEmail ? (
            <>
              {' '}
              If you can't sign in, write to <ContactLink />.
            </>
          ) : null}
        </p>
        <p>
          Your name, email, job title, contact details, start date and photo are removed at once,
          and you can no longer sign in. Your organisation keeps its records, such as leave,
          tickets, documents and the audit log, under “Deleted user”. Text and files that mention
          you stay as they were written.
        </p>
        <p>
          An owner has to hand the workspace to someone else first, or delete the whole workspace in
          its settings.
        </p>
      </Section>

      <Section title="What we don't do">
        <p>{productName} has no ads and no analytics or tracking, and your data is not sold.</p>
      </Section>
    </PublicLayout>
  );
}
