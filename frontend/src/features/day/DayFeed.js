'use client';

import { useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import Panel from '@/components/ui/Panel';
import StatTile from '@/components/ui/StatTile';
import AsyncView from '@/components/ui/AsyncView';
import { formatTime, friendlyError } from '@/features/attendance/format';
import { amountTone, labelOf, MEAL_AMOUNTS, MEAL_TYPES, NAP_QUALITIES, napLength } from './labels';
import styles from './day.module.css';
import { useChildDay } from './useChildDay';

// parent/day: "my child's day", live. The server (SSR) gave us the parent's children and the first
// child's day; from then on the browser asks meals-service and naps-service "anything new?" every
// 5 seconds (short polling), so a meal or a nap the teacher saves appears without reloading.
export default function DayFeed({ parentName, children, initial, error }) {
  const [chosenId, setChosenId] = useState('');
  const chosen = children.find((c) => c._id === chosenId) || children[0];

  return (
    <>
      <PageHeader title="My child's day" subtitle={`Meals and naps, live${parentName ? ` for ${parentName}` : ''}.`} />
      {error ? <p className="form-error-box" role="alert">{error}</p> : null}
      {children.length === 0 && !error ? (
        <Panel>
          <AsyncView isEmpty emptyTitle="No children yet" emptyText="When the nursery registers your child, their day appears here." />
        </Panel>
      ) : null}
      {children.length > 1 ? (
        <div className="day-chips" role="group" aria-label="Choose a child">
          {children.map((c) => (
            <button key={c._id} type="button" className="day-chip" aria-pressed={chosen?._id === c._id} onClick={() => setChosenId(c._id)}>
              {c.name}
            </button>
          ))}
        </div>
      ) : null}
      {chosen ? <ChildDay key={chosen._id} child={chosen} initial={chosen._id === children[0]._id ? initial : null} /> : null}
    </>
  );
}

function ChildDay({ child, initial }) {
  const { meals, naps, error, loaded, checkedAt, reload } = useChildDay(child._id, initial);

  // One timeline, newest first: a meal at the time it was eaten, a nap at the time it started
  // (and a second line when the child woke up).
  const events = [
    ...meals.map((m) => ({ key: `m${m._id}`, time: m.eatenAt, kind: 'meal', item: m })),
    ...naps.flatMap((n) => [
      { key: `n${n._id}`, time: n.startedAt, kind: 'nap-start', item: n },
      ...(n.endedAt ? [{ key: `w${n._id}`, time: n.endedAt, kind: 'nap-end', item: n }] : []),
    ]),
  ].sort((a, b) => new Date(b.time) - new Date(a.time));

  const asleep = naps.find((n) => !n.endedAt);

  return (
    <Panel
      title={`${child.name}'s day`}
      actions={
        <span className={`pill ${error ? 'pink' : 'green'}`} title="This page asks for news every 5 seconds">
          {error ? 'Connection lost, retrying' : `Updated ${checkedAt ? formatTime(checkedAt) : '…'}`}
        </span>
      }
    >
      <AsyncView
        loading={!loaded && !error}
        error={!loaded && error ? friendlyError({ message: error }, 'the services') : ''}
        onRetry={reload}
        isEmpty={events.length === 0}
        emptyTitle="Nothing yet today"
        emptyText={`When the teacher logs a meal or a nap for ${child.name}, it appears here within a few seconds.`}
      >
        <div className="stat-tiles">
          <StatTile value={meals.length} label="Meals today" />
          <StatTile value={naps.length} label="Naps today" />
          <StatTile value={asleep ? napLength(asleep.startedAt) : 'Awake'} label={asleep ? 'Asleep now' : 'Right now'} />
        </div>
        <ul className={styles.feed} aria-label={`${child.name}'s meals and naps today`}>
          {events.map((e) => (
            <li key={e.key} className={styles.item}>
              <time className={styles.time} dateTime={new Date(e.time).toISOString()}>
                {formatTime(e.time)}
              </time>
              <div className={styles.what}>
                {e.kind === 'meal' ? (
                  <>
                    <strong>{labelOf(MEAL_TYPES, e.item.mealType)}</strong>
                    <span>
                      {e.item.food} <span className={`pill ${amountTone(e.item.amount)}`}>{labelOf(MEAL_AMOUNTS, e.item.amount)}</span>
                      {e.item.notes ? ` · ${e.item.notes}` : ''}
                    </span>
                  </>
                ) : e.kind === 'nap-start' ? (
                  <>
                    <strong>Fell asleep</strong>
                    {e.item.notes || !e.item.endedAt ? <span>{e.item.notes || 'Still sleeping'}</span> : null}
                  </>
                ) : (
                  <>
                    <strong>Woke up</strong>
                    <span>
                      Slept {napLength(e.item.startedAt, e.item.endedAt)}
                      {e.item.quality ? ` · ${labelOf(NAP_QUALITIES, e.item.quality)}` : ''}
                    </span>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </AsyncView>
    </Panel>
  );
}
