'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { getSession } from '@/lib/auth';
import { SERVICE_URLS } from '@/lib/config';

// Other pieces of the page tell the badge "the read state changed" with this window event.
export const NOTIFICATIONS_CHANGED = 'notifications-changed';

// The number of notifications this admin has not read yet (from notifications-service).
// It loads once, then reloads whenever the live alert stream (Server-Sent Events) delivers an event
// or the notifications page marks something as read. Shows nothing when everything is read.
export default function UnreadBadge() {
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    try {
      const r = await apiFetch('notifications', '/notifications/unread-count');
      setCount(Number(r?.unread) || 0);
    } catch {
      // notifications-service is optional for the menu: if it does not answer, show no badge.
    }
  }, []);

  useEffect(() => {
    load();
    const session = getSession();
    let source;
    if (session?.token && typeof EventSource !== 'undefined') {
      source = new EventSource(`${SERVICE_URLS.notifications}/notifications/stream?token=${encodeURIComponent(session.token)}`);
      ['request.created', 'request.updated', 'request.resubmitted'].forEach((name) => source.addEventListener(name, load));
    }
    window.addEventListener(NOTIFICATIONS_CHANGED, load);
    return () => {
      if (source) source.close();
      window.removeEventListener(NOTIFICATIONS_CHANGED, load);
    };
  }, [load]);

  if (!count) return null;
  return (
    <span className="pill pink" style={{ marginLeft: 'auto' }} aria-label={`${count} unread notifications`}>
      {count > 99 ? '99+' : count}
    </span>
  );
}
