import Link from 'next/link';
import Panel from '@/components/ui/Panel';
import styles from './guidelines.module.css';

// Meal and nap guidelines for parents. Plain text that is the same for every visitor and loads
// nothing from a service, so Next.js builds it once when the site is built (SSG). It explains
// what the teachers log in meals-service and naps-service and how a parent sees it.
const DAY = [
  ['7:30', 'Doors open, children arrive and are checked in.'],
  ['8:30', 'Breakfast (served until 9:00).'],
  ['10:30', 'Morning snack: fruit and water.'],
  ['12:00', 'Lunch.'],
  ['12:45', 'Quiet time and nap, until about 2:45.'],
  ['3:30', 'Afternoon snack.'],
  ['5:30', 'Pick-up. The doors close.'],
];

const NAPS = [
  ['1 to 2 years', 'One or two naps', 'Up to 3 hours in total'],
  ['3 years', 'One nap after lunch', '1 to 2 hours'],
  ['4 to 5 years', 'One shorter nap or quiet rest', '45 minutes to 1 hour'],
  ['6 years', 'Quiet rest only, a nap if they ask', 'As needed'],
];

export default function GuidelinesPage() {
  return (
    <section className="sec">
      <div className="wrap">
        <h1 className="page-title">Meals and naps: guidelines for parents</h1>
        <p className="page-sub">
          What a day of eating and sleeping looks like at WWS Nursery, and how you can follow it from your phone.
        </p>

        <div className={styles.grid}>
          <Panel title="A typical day">
            <ol className={styles.timeline}>
              {DAY.map(([time, text]) => (
                <li key={time}>
                  <time>{time}</time>
                  <span>{text}</span>
                </li>
              ))}
            </ol>
            <p className="page-sub">Times can move by a few minutes. The teacher saves the exact time of each meal and nap.</p>
          </Panel>

          <Panel title="Meals">
            <ul>
              <li>
                Three meals a day: <strong>breakfast, lunch and a snack</strong>. Water is always available.
              </li>
              <li>
                Tell the teacher about <strong>allergies</strong> and foods your child cannot eat before the first day, and
                again if anything changes.
              </li>
              <li>Children are encouraged, never forced, to try new food. A teacher sits with each table.</li>
              <li>
                After each meal the teacher records what was served and how much your child ate: everything, most, some or
                nothing.
              </li>
              <li>Please do not send nuts, sweets or fizzy drinks. Ask the office if you want to send a birthday treat.</li>
            </ul>
          </Panel>

          <Panel title="Naps">
            <ul>
              <li>
                After lunch the lights go down and children rest on their own mat. A teacher stays in the room the whole
                time.
              </li>
              <li>A soft toy or blanket from home is welcome. Please put your child's name on it.</li>
              <li>Children who do not sleep rest quietly with a book. Nobody is woken up on purpose before about 2:45.</li>
              <li>
                The teacher records when your child fell asleep, when they woke up, and whether the nap was restful,
                restless or short.
              </li>
              <li>A very late nap can make bedtime hard. If your child slept badly at night, tell the teacher at drop-off.</li>
            </ul>
          </Panel>

          <Panel title="How long do children usually nap?" tone="plain">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Age</th>
                    <th>Usual pattern</th>
                    <th>Nap length</th>
                  </tr>
                </thead>
                <tbody>
                  {NAPS.map(([age, pattern, length]) => (
                    <tr key={age}>
                      <td>{age}</td>
                      <td>{pattern}</td>
                      <td>{length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="page-sub">
              These are general ranges. Every child is different, and we follow your child's own rhythm.
            </p>
          </Panel>

          <div className={styles.wide}>
            <Panel title="Follow your child's day">
              <p>
                Every meal and nap the teacher saves appears on your phone within a few seconds, without refreshing the
                page. Log in as a parent to see them.
              </p>
              <div className={styles.links}>
                <Link href="/parent/day" className="button button-primary button-small">
                  Child&apos;s day (live)
                </Link>
                <Link href="/parent/meals" className="button button-secondary button-small">
                  Meals
                </Link>
                <Link href="/attendance-rules" className="button button-secondary button-small">
                  Attendance rules
                </Link>
              </div>
            </Panel>
          </div>
        </div>
      </div>
    </section>
  );
}
