'use client';

import { useRouter } from 'next/navigation';
import Link from 'next/link';
import PageHeader from '@/components/ui/PageHeader';
import Panel from '@/components/ui/Panel';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { usePolling } from '@/features/day/usePolling';

const time = (value) =>
  new Date(value).toLocaleTimeString('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' });

// Parent: what each child's class is doing now, and what it did in the last 24 hours.
// The server builds the page (see app/parent/activities/page.js); this only asks it to
// build again every 10 seconds while the tab is visible, so a new activity shows up by itself.
export default function ParentActivitiesPage({ reports, error }) {
  const router = useRouter();
  usePolling(() => router.refresh(), 10_000);

  return (
    <>
      <PageHeader title="Activities" subtitle="What your child's class is doing today" />

      {error ? (
        <Panel>
          <ErrorState message={error} />
          <p className="page-sub">
            <Link href="/parent/activities">Try again</Link>
          </p>
        </Panel>
      ) : reports.length === 0 ? (
        <Panel>
          <EmptyState title="No children yet" text="When the nursery registers your child, their class activities appear here." />
        </Panel>
      ) : (
        reports.map(({ child, board, recent }) => (
          <Panel key={child._id} tone="plain" title={child.name} actions={<span className="pill">{child.classroom}</span>}>
            {board.current ? (
              <p>
                <strong>Now: {board.current.title}</strong> until {time(board.current.endsAt)}
                {board.current.description ? ` · ${board.current.description}` : ''}
                {board.current.teacherName ? ` · ${board.current.teacherName}` : ''}
              </p>
            ) : (
              <p className="page-sub">The class is not doing a planned activity right now.</p>
            )}
            {recent.length === 0 ? (
              <EmptyState title="Nothing yet today" text="Activities your child's class does appear here." />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Activity</th>
                      <th>Details</th>
                      <th>Teacher</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((a) => (
                      <tr key={a._id}>
                        <td>{time(a.startedAt)}</td>
                        <td>{a.title}</td>
                        <td>{a.description || '—'}</td>
                        <td>{a.teacherName || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        ))
      )}
    </>
  );
}
