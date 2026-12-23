import { redirect } from 'next/navigation';
import ParentActivitiesPage from '@/features/activities/ParentActivitiesPage';
import { getServerSession, serverFetch } from '@/lib/server';

// SSR: built on the server for every request, with the parent's own token. The server asks
// children-service who this parent's children are, then activities-service what each child's
// class is doing. The page refreshes itself every 10 seconds (see ParentActivitiesPage).
export const dynamic = 'force-dynamic';

export default async function Page() {
  const session = await getServerSession();
  if (!session || session.userRole !== 'parent') redirect('/login');
  const { token, userId } = session;

  let reports = [];
  let error = '';
  try {
    const children = await serverFetch('children', `/children/parent/${encodeURIComponent(userId)}`, { token });
    reports = await Promise.all(
      children.map(async (child) => ({
        child,
        ...(await serverFetch('activities', `/activities/child/${encodeURIComponent(child._id)}`, { token })),
      })),
    );
  } catch (err) {
    if (err.status === 401 || err.status === 403) redirect('/login'); // the token is not valid any more
    error = err.status === 0 ? 'The activities are not reachable right now. Please try again in a moment.' : err.message;
  }

  return <ParentActivitiesPage reports={reports} error={error} />;
}
