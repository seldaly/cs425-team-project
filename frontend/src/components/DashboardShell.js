'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { ROLE_LINKS } from '@/lib/navItems';
import Icon from './Icon';
import UnreadBadge from './UnreadBadge';

// Wraps every page of /admin, /teacher and /parent:
// - sends visitors who are not logged in to /login
// - sends someone with another role to their OWN area (a parent never sees the admin menu)
// - checks again whenever the login changes, also when it changes in another browser tab
// - shows the sidebar for that role
const AREAS = ['admin', 'teacher', 'parent'];

export default function DashboardShell({ role, children }) {
  const router = useRouter();
  const pathname = usePathname();
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    const check = () => {
      const session = getSession();
      if (!session) {
        setAllowed(false);
        router.replace('/login');
      } else if (session.userRole !== role) {
        setAllowed(false);
        router.replace(AREAS.includes(session.userRole) ? `/${session.userRole}` : '/login');
      } else {
        setAllowed(true);
      }
    };
    check();
    window.addEventListener('storage', check); // login changed in another tab
    window.addEventListener('auth-change', check); // login changed in this tab
    return () => {
      window.removeEventListener('storage', check);
      window.removeEventListener('auth-change', check);
    };
  }, [role, router]);

  // On phones the menu is a scrolling strip: bring the current page's chip into view.
  useEffect(() => {
    if (allowed) {
      document.querySelector('.dash-link.active')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    }
  }, [allowed, pathname]);

  if (!allowed) return <p className="checking">Checking your login…</p>;

  return (
    <div className="dash-layout">
      <aside className="dash-sidebar">
        <h2>{role} area</h2>
        {ROLE_LINKS[role].map((l) => {
          const active = l.href === `/${role}` ? pathname === l.href : pathname.startsWith(l.href);
          return (
            <Link key={l.href} href={l.href} className={`dash-link ${active ? 'active' : ''}`}>
              <Icon name={l.icon} />
              {l.label}
              {l.href === '/admin/notifications' ? <UnreadBadge /> : null}
            </Link>
          );
        })}
      </aside>
      <section className="dash-content">{children}</section>
    </div>
  );
}
