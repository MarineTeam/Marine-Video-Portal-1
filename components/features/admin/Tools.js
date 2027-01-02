import { useState } from 'react';
import { GroupSpaces, Listening } from './Community';
import { Courses, Handouts, Summaries, Tags } from './Library';
import { LiveEvents, ReadingPlans, Required, Series } from './Planning';
import Publish from './Publish';
import Portals from './Portals';
import { Children, GivingSetup } from './FamilyAndGiving';
import { Clips, Meaning, Voices } from './Media';
import { FollowUps, Outlines, PrayerWall, Rota } from './People';
import { Captions, Prepare, Recordings } from './Publishing';
import { Backup, CommentList, DropOff, Exports, Transcripts } from './Upkeep';
import { Status, useLoaded } from './shared';

// The admin Tools tab. Which sections show comes from /api/admin/tools; each
// section's own route decides again what the person may do.
const SECTIONS = {
  publishing: ['Publishing', Publish],
  prepare: ['New videos', Prepare],
  series: ['Series', Series],
  required: ['Required viewing', Required],
  live: ['Events', LiveEvents],
  rota: ['Serving', Rota],
  recordings: ['Recordings', Recordings],
  plans: ['Reading plans', ReadingPlans],
  tags: ['Speakers and topics', Tags],
  handouts: ['Handouts', Handouts],
  voices: ['Spoken translations', Voices],
  clips: ['Short clips', Clips],
  meaning: ['Search by meaning', Meaning],
  outlines: ['Sermon notes', Outlines],
  courses: ['Courses', Courses],
  groupspaces: ['Group pages', GroupSpaces],
  summaries: ['Summaries', Summaries],
  listening: ['Listening', Listening],
  followup: ['Follow-up', FollowUps],
  kids: ['Children', Children],
  giving: ['Giving', GivingSetup],
  prayer: ['Prayer wall', PrayerWall],
  comments: ['Comments', CommentList],
  transcripts: ['Transcripts', Transcripts],
  captions: ['Translations', Captions],
  dropoff: ['Drop-off', DropOff],
  exports: ['Export', Exports],
  backup: ['Backup', Backup],
  portals: ['All portals', Portals],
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
  const needsLists = !['comments', 'exports', 'backup', 'groupspaces', 'listening', 'prepare', 'recordings', 'plans', 'portals', 'publishing', 'rota', 'followup', 'prayer', 'meaning', 'giving'].includes(current);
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
