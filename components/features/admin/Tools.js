import { useState } from 'react';
import { GroupSpaces, Listening } from './Community';
import { Courses, Handouts, Summaries, Tags } from './Library';
import { LiveEvents, Required, Series } from './Planning';
import { Backup, CommentList, DropOff, Exports, Transcripts } from './Upkeep';
import { Status, useLoaded } from './shared';

// The admin Tools tab. Which sections show comes from /api/admin/tools; each
// section's own route decides again what the person may do.
const SECTIONS = {
  series: ['Series', Series],
  required: ['Required viewing', Required],
  live: ['Live events', LiveEvents],
  tags: ['Speakers and topics', Tags],
  handouts: ['Handouts', Handouts],
  courses: ['Courses', Courses],
  groupspaces: ['Group pages', GroupSpaces],
  summaries: ['Summaries', Summaries],
  listening: ['Listening', Listening],
  comments: ['Comments', CommentList],
  transcripts: ['Transcripts', Transcripts],
  dropoff: ['Drop-off', DropOff],
  exports: ['Export', Exports],
  backup: ['Backup', Backup],
};

export default function Tools() {
  const { data, error } = useLoaded('/api/admin/tools');
  const pick = useLoaded('/api/admin/tools?pick=1');
  const [chosen, setChosen] = useState('');
  if (!data) return <Status loading error={error} />;
  const sections = data.sections.filter((name) => SECTIONS[name]);
  const current = sections.includes(chosen) ? chosen : sections[0];
  if (!current) return <p className="pt-muted">There is nothing here for your role.</p>;
  const [title, Section] = SECTIONS[current];
  const needsLists = !['comments', 'exports', 'backup', 'groupspaces', 'listening'].includes(current);
  return (
    <div>
      <div className="pt-tabs" role="group" aria-label="Tools">
        {sections.map((name) => (
          <button key={name} type="button" className="btn btn-ghost btn-sm" aria-pressed={name === current} onClick={() => setChosen(name)}>
            {SECTIONS[name][0]}
          </button>
        ))}
      </div>
      <section className="card pt-card">
        <h2 className="pt-title">{title}</h2>
        {needsLists && !pick.data ? (
          <Status loading error={pick.error} />
        ) : (
          <Section key={current} videos={pick.data?.videos || []} groups={pick.data?.groups || []} exports={data.exports} sections={sections} />
        )}
      </section>
    </div>
  );
}
