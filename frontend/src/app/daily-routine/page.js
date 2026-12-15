import GuidelinesPage from '@/features/day/GuidelinesPage';

// SSG: nothing here changes per visitor and nothing is loaded from a service, so the
// page is built once when the site is built.
export const dynamic = 'force-static';
export const metadata = { title: 'Meal and nap guidelines · WWS Nursery' };

export default function Page() {
  return <GuidelinesPage />;
}
