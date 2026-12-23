import Link from 'next/link';
import Panel from '@/components/ui/Panel';
import styles from '@/features/activities/activities.module.css';
import { GRADES, SUBJECTS } from './format';

// Public page, plain text: built once (SSG). The grades are the ones learning-service accepts.
export default function HowWeLearnPage() {
  return (
    <section className="sec">
      <div className="wrap">
        <h1 className="page-title">How we learn</h1>
        <p className="page-sub">Children learn by playing, trying and repeating. This is how we plan it and how you can follow along.</p>

        <div className={styles.stack}>
          <Panel title="Short activities">
            <ul className={styles.list}>
              <li>The day is made of short activities such as painting, story time and music.</li>
              <li>A board in the classroom shows what is on now and counts down, so children know when the next thing starts.</li>
              <li>
                Parents can follow what their child's class is doing on the <Link href="/parent/activities">Activities</Link> page.
              </li>
            </ul>
          </Panel>

          <Panel title="Lessons planned ahead">
            <ul className={styles.list}>
              <li>
                Teachers plan lessons in {SUBJECTS.slice(0, -1).join(', ').toLowerCase()} and {SUBJECTS.at(-1).toLowerCase()}.
              </li>
              <li>
                Parents see the next 7 days on the <Link href="/parent/lessons">Lesson plan</Link> page.
              </li>
            </ul>
          </Panel>

          <Panel title="What the grades mean" tone="plain">
            <p className="page-sub">There are no numbers and no ranking. A grade says how much help a child needs today.</p>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Grade</th>
                    <th>Your child…</th>
                  </tr>
                </thead>
                <tbody>
                  {GRADES.map((g) => (
                    <tr key={g.value}>
                      <td>
                        <span className={`pill ${g.tone} ${styles.nowrap}`}>{g.label}</span>
                      </td>
                      <td>{g.meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      </div>
    </section>
  );
}
