// Which videos are published (lib/features/reviewRules.js), read from this
// portal's own Redis. Kept apart from lib/portal.js, which the group check
// behind it must not depend on.
import { k, redis } from './redis';
import { reviewReader } from './features/reviewRules';

export const loadReview = reviewReader(() => redis.hgetall(k('review')));
