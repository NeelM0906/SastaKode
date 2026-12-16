const DAY = 86400000;
const MINUTE = 60000;
const SEATS = 10;
const PERSONAL = 70;
const SHARED = 200;
const SHARED_USER = 40;
const FINISH = 100;
const FINISH_USER = 10;
const MINUTE_GLOBAL = 20;
const MINUTE_USER = 4;

function deny(message) {
  const error = new Error(message);
  error.status = 429;
  return error;
}

// state is plain JSON: { s: seats, d: day, g: [shared, finish], m: stamps, u: { id: [...] } }
export function take(state, id, continuing, now) {
  const day = Math.floor(now / DAY);
  const seats = state.d === day && Array.isArray(state.s) ? state.s : [];
  const seated = seats.includes(id);
  if (!seated && seats.length >= SEATS) throw deny('Free pool seats are full.');

  const sameDay = state.d === day && Array.isArray(state.g);
  const globalShared = sameDay ? state.g[0] || 0 : 0;
  const globalFinish = sameDay ? state.g[1] || 0 : 0;
  const globalStamps = Array.isArray(state.m) ? state.m.filter((t) => t > now - MINUTE) : [];

  const users = state.u && typeof state.u === 'object' && !Array.isArray(state.u) ? state.u : {};
  const previous = Object.hasOwn(users, id) && Array.isArray(users[id]) ? users[id] : null;
  const userDay = previous && previous[0] === day;
  const total = userDay ? previous[1] || 0 : 0;
  const userShared = userDay ? previous[2] || 0 : 0;
  const userFinish = userDay ? previous[3] || 0 : 0;
  const userStamps =
    previous && Array.isArray(previous[4]) ? previous[4].filter((t) => t > now - MINUTE) : [];

  if (globalStamps.length >= MINUTE_GLOBAL || userStamps.length >= MINUTE_USER) {
    const e = deny('Free pool minute limit reached.');
    e.wait = Math.max(globalStamps.length >= MINUTE_GLOBAL ? globalStamps[0] : 0,
      userStamps.length >= MINUTE_USER ? userStamps[0] : 0) + MINUTE - now;
    throw e;
  }

  let tier;
  if (total < PERSONAL) tier = 'personal';
  else if (userShared < SHARED_USER && globalShared < SHARED && (!continuing || userShared < 20 || userFinish >= FINISH_USER))
    tier = 'shared';
  else if (continuing && userFinish < FINISH_USER && globalFinish < FINISH)
    tier = 'finish';
  else throw deny('Free pool quota exhausted.');

  if (!seated) state.s = seats.concat(id);
  state.d = day;
  state.g = [
    globalShared + (tier === 'shared' ? 1 : 0),
    globalFinish + (tier === 'finish' ? 1 : 0),
  ];
  state.m = globalStamps.concat(now);
  if (users !== state.u) state.u = users;
  state.u[id] = [
    day,
    total + 1,
    userShared + (tier === 'shared' ? 1 : 0),
    userFinish + (tier === 'finish' ? 1 : 0),
    userStamps.concat(now),
  ];
  return tier;
}
