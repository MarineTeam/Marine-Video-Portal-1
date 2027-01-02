import { clearTokenForEmail } from './feedTokens';
import { removeUserFromAllGroups } from './groups';
import { redis, k } from './redis';

// Ends one person's access: the viewer list, and everything that could let
// them back in. What was RECORDED about them is deleted before this is called
// (lib/viewerData.js), so a failure there leaves them listed to try again.
export async function endAccess(email) {
  await redis.srem(k('approved_viewers'), email);
  await redis.hdel(k('viewer_last_seen'), email);
  await redis.hdel(k('viewer_tags'), email);
  // Drop their group memberships too, so removal doesn't leave an orphan entry
  // that would silently re-restrict them if they're ever re-added.
  await removeUserFromAllGroups(email);
  // Their podcast feed token dies with their access. The feed route also
  // re-checks the approved set on every fetch, so this is belt-and-braces
  // rather than the only thing stopping them.
  await clearTokenForEmail(email);
}
