// How THIS portal stores the people and groups the shared feature tests need.
// The tests in features.redis.test.js are the same file in each portal; this is
// the part that differs.
export const PREFIX = 'pvp:';
export const YOUTH = '11111111-1111-4111-8111-111111111111';
export const DECK = '22222222-2222-4222-8222-222222222222';
export const EVERYTHING = [
  'analytics:read', 'audit:read', 'broadcast:send', 'comments:manage', 'groups:manage', 'roles:manage',
  'settings:manage', 'shares:manage', 'videos:manage', 'viewers:manage',
];
export const MODERATE = ['comments:manage'];

export async function addGroup(call, id, name, videoIds) {
  await call('HSET', `${PREFIX}groups`, id, JSON.stringify({ id, name, videoIds, collectionIds: [], createdAt: 1 }));
}
export async function addViewer(call, email, groupIds) {
  await call('SADD', `${PREFIX}approved_viewers`, email);
  for (const id of groupIds) {
    await call('SADD', `${PREFIX}group_members:${id}`, email);
    await call('SADD', `${PREFIX}user_groups:${email}`, id);
  }
}
export async function addStaff(call, email, capabilities, scope = null) {
  const id = `role-${email.split('@')[0]}`;
  await call('HSET', `${PREFIX}roles`, id, JSON.stringify({ id, name: id, capabilities }));
  await call('HSET', `${PREFIX}user_roles`, email, JSON.stringify([id]));
  if (scope) await call('HSET', `${PREFIX}user_scope`, email, JSON.stringify(scope));
}
// Env that turns on what the tests rely on.
export const ENV = {};
