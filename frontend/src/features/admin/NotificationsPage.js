'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import PageHeader from '@/components/ui/PageHeader';
import Panel from '@/components/ui/Panel';
import AsyncView from '@/components/ui/AsyncView';
import { NOTIFICATIONS_CHANGED } from '@/components/UnreadBadge';
import { apiFetch } from '@/lib/api';
import { getSession } from '@/lib/auth';
import { SERVICE_URLS } from '@/lib/config';
import { useFetch } from '@/lib/useFetch';
import { friendlyError } from '@/features/auth/errors';

const TABS = [
  { key: 'all', label: 'All', path: '/notifications' },
  { key: 'unread', label: 'Unread', path: '/notifications?unread=true' },
];

const KIND = {
  'request.created': { text: 'New sign-up', tone: '' },
  'request.updated': { text: 'Decision made', tone: 'green' },
  'request.resubmitted': { text: 'Sent again', tone: 'amber' },
};

const FEED = {
  connecting: { text: 'Connecting…', tone: '' },
  live: { text: 'Live alerts on', tone: 'green' },
  reconnecting: { text: 'Reconnecting…', tone: 'amber' },
  off: { text: 'Live alerts off', tone: 'pink' },
};

// What `childrenCount` means for an approved parent (it is asked from children-service):
//   0 = no child linked yet, a number = how many, null = children-service did not answer.
// Entries that are not an approved parent have no `childrenCount` at all and show nothing.
function ChildrenHint({ count }) {
  if (count === undefined) return null;
  if (count === null) return <span className="pill">Children: unknown</span>;
  if (count === 0) {
    return (
      <>
        <span className="pill amber">No child linked yet</span>
        <Link href="/admin/children" className="review-note">Add a child</Link>
      </>
    );
  }
  return <span className="pill green">{count} {count === 1 ? 'child' : 'children'} linked</span>;
}

// Admin notification centre (notifications-service). Every sign-up event is saved there; each admin has their
// own read state, so "unread" is per admin. The list refreshes by itself when the live alert stream
// (Server-Sent Events) delivers an event.
export default function NotificationsPage() {
  const [tab, setTab] = useState('all');
  const path = TABS.find((t) => t.key === tab).path;
  const { data, loading, error, reload } = useFetch('notifications', path);
  const rows = Array.isArray(data) ? data : [];
  const [feed, setFeed] = useState('connecting');
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');

  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);

  useEffect(() => {
    const session = getSession();
    if (!session?.token || typeof EventSource === 'undefined') return undefined;
    const source = new EventSource(`${SERVICE_URLS.notifications}/notifications/stream?token=${encodeURIComponent(session.token)}`);
    let wasDown = false;
    source.onopen = () => {
      setFeed('live');
      if (wasDown) {
        wasDown = false;
        reloadRef.current(); // events may have arrived while the feed was down
      }
    };
    source.onerror = () => {
      wasDown = true;
      setFeed(source.readyState === EventSource.CLOSED ? 'off' : 'reconnecting');
    };
    ['request.created', 'request.updated', 'request.resubmitted'].forEach((name) =>
      source.addEventListener(name, () => reloadRef.current()),
    );
    return () => source.close();
  }, []);

  const run = useCallback(async (key, call) => {
    setBusy(key);
    setProblem('');
    try {
      await call();
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED)); // refresh the number in the menu
      reloadRef.current();
    } catch (err) {
      setProblem(friendlyError(err));
    } finally {
      setBusy('');
    }
  }, []);

  const markRead = (n) => run(n.id, () => apiFetch('notifications', `/notifications/${n.id}/read`, { method: 'PATCH' }));
  const markAll = () => run('all', () => apiFetch('notifications', '/notifications/read-all', { method: 'POST' }));
  const unreadHere = rows.filter((n) => !n.read).length;

  return (
    <>
      <PageHeader title="Notifications" subtitle="Every sign-up event, with what is still unread">
        <span className={`pill ${FEED[feed].tone}`} role="status" title="Live alerts from the server">
          {FEED[feed].text}
        </span>
        <button type="button" className="button button-secondary button-small" disabled={busy === 'all' || unreadHere === 0} onClick={markAll}>
          Mark all read
        </button>
      </PageHeader>

      <Panel tone="plain">
        <div className="filter-chips" role="group" aria-label="Filter notifications">
          {TABS.map((t) => (
            <button key={t.key} type="button" className={`day-chip${tab === t.key ? ' active' : ''}`} aria-pressed={tab === t.key} onClick={() => setTab(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
        {problem ? <p className="form-error">{problem}</p> : null}
        <AsyncView
          loading={loading}
          error={error}
          onRetry={reload}
          isEmpty={rows.length === 0}
          emptyTitle={tab === 'unread' ? 'Nothing unread' : 'No notifications yet'}
          emptyText="A notification appears here, live, whenever someone sends a sign-up request."
        >
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Notification</th><th>Type</th><th>When</th><th>Children</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {rows.map((n) => (
                  <tr key={n.id}>
                    <td>
                      {!n.read ? <span className="pill pink">New</span> : null} <strong>{n.title}</strong>
                      {n.request?.email ? <span className="review-note">{n.request.email}</span> : null}
                    </td>
                    <td><span className={`pill ${(KIND[n.kind] || {}).tone || ''}`}>{(KIND[n.kind] || {}).text || n.kind}</span></td>
                    <td suppressHydrationWarning>{new Date(n.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</td>
                    <td><ChildrenHint count={n.childrenCount} /></td>
                    <td>
                      {n.read ? (
                        <span className="review-note">Read</span>
                      ) : (
                        <button type="button" className="button button-secondary button-small" disabled={busy === n.id} onClick={() => markRead(n)}>
                          Mark read
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AsyncView>
      </Panel>
    </>
  );
}
