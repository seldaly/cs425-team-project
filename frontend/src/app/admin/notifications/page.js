'use client';

// CSR: the list loads in the browser from notifications-service and stays live through its alert stream (SSE).
import NotificationsPage from '@/features/admin/NotificationsPage';

export default function Page() {
  return <NotificationsPage />;
}
