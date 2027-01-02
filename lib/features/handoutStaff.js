import { anyVideo } from '../portal';
import { targetOf } from './handouts';
import { text } from './http';
import { getSeries } from './seriesStore';

// The target's key when this person may change it, else null.
export async function staffTarget(staff, { video, series }) {
  const wanted = { video: text(video), series: text(series) };
  const target = targetOf(wanted);
  if (!target) return null;
  if (target.startsWith('v:')) {
    const found = await anyVideo(wanted.video);
    return found && staff.videoAllowed(found) ? target : null;
  }
  return !staff.scoped && (await getSeries(wanted.series)) ? target : null;
}
