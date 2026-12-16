// The only endpoint a released client contacts.
export const pilot = 'https://sastakode-pilot.vercel.app/v1';

const TIMEOUT = 20000;
const TOKEN = /^[0-9a-f]{64}$/;
const ratings = new Set(['helpful', 'partial', 'missed']);
const statusKeys = ['id', 'end', 'paused'];
const legacyKeys = [...statusKeys, 'spent', 'held', 'limit'];
const fail = (message) => Error(message);
const isSafeAmount = (n) => Number.isSafeInteger(n) && n >= 0;

function safeError(error, signal) {
  if (signal.aborted || error?.name === 'TimeoutError' || error?.name === 'AbortError')
    return fail('Pilot request timed out.');
  return fail('Pilot request failed.');
}

// Fixed text only. Server responses are never echoed into the interface.
const redeemErrors = {
  401: 'This invitation code is invalid or expired.',
  409: 'This invitation was already used. Ask your inviter for a replacement.',
  503: 'Activation is paused right now. Please try again later.',
};

async function send(fetcher, base, path, options) {
  const signal = AbortSignal.timeout(TIMEOUT);
  let response;
  try {
    response = await fetcher(base + path, { ...options, signal, redirect: 'error' });
  } catch (error) {
    throw safeError(error, signal);
  }
  if (!response || typeof response.ok !== 'boolean') throw fail('Pilot request failed.');
  if (!response.ok && path === '/redeem' && Object.hasOwn(redeemErrors, response.status))
    throw fail(redeemErrors[response.status]);
  if (!response.ok) throw fail(`Pilot request failed with status ${Number(response.status) || 0}.`);
  return response;
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    throw fail('Pilot returned an invalid response.');
  }
}

function redeem(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 256)
    throw fail('A valid invite is required.');
  return {
    path: '/redeem',
    options: {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ invite: value }),
    },
  };
}

function usage(value) {
  if (typeof value !== 'string' || value.length === 0)
    throw fail('A valid pilot token is required.');
  return { path: '/usage', options: { method: 'GET', headers: { authorization: `Bearer ${value}` } } };
}

function feedback(value) {
  if (!value || typeof value !== 'object' || typeof value.token !== 'string' || value.token.length === 0)
    throw fail('A valid pilot token is required.');
  if (typeof value.rating !== 'string' || !ratings.has(value.rating))
    throw fail('Rating must be helpful, partial or missed.');
  return {
    path: '/feedback',
    options: {
      method: 'POST',
      headers: { authorization: `Bearer ${value.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ rating: value.rating }),
    },
  };
}

function checkRedeem(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw fail('Pilot returned an invalid token.');
  if (Object.keys(data).some((key) => key !== 'token' && key !== 'id'))
    throw fail('Pilot returned an invalid token.');
  if (typeof data.token !== 'string' || !TOKEN.test(data.token))
    throw fail('Pilot returned an invalid token.');
  if (typeof data.id !== 'string' || data.id.length === 0 || data.id.length > 128)
    throw fail('Pilot returned an invalid id.');
  return { token: data.token, id: data.id };
}

function checkUsage(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw fail('Pilot returned invalid usage.');
  const keys = Object.keys(data);
  // Accept the previous gateway during rollout, but never forward its amounts.
  const fields = keys.length === statusKeys.length ? statusKeys : legacyKeys;
  if (keys.length !== fields.length || keys.some((key) => !fields.includes(key)))
    throw fail('Pilot returned invalid usage.');
  if (typeof data.id !== 'string' || data.id.length === 0 || data.id.length > 128)
    throw fail('Pilot returned invalid usage.');
  for (const field of fields === statusKeys ? ['end'] : ['spent', 'held', 'limit', 'end']) {
    if (!isSafeAmount(data[field])) throw fail('Pilot returned invalid usage.');
  }
  if (typeof data.paused !== 'boolean') throw fail('Pilot returned invalid usage.');
  return { id: data.id, end: data.end, paused: data.paused };
}

export async function pilotRequest(action, value, fetcher = fetch, base = pilot) {
  const request =
    action === 'redeem' ? redeem(value)
    : action === 'models' ? { ...usage(value), path: '/models' }
    : action === 'usage' ? usage(value)
    : action === 'feedback' ? feedback(value)
    : (() => { throw fail('Unknown pilot action.'); })();
  const response = await send(fetcher, base, request.path, request.options);
  if (action === 'models') {
    const result=await readJson(response);
    if(!Array.isArray(result?.data))throw fail('Pilot returned an invalid model list.');
    return result.data.map(row=>row?.id).filter(id=>typeof id==='string');
  }
  if (action === 'feedback') return { ok: true };
  return action === 'redeem' ? checkRedeem(await readJson(response)) : checkUsage(await readJson(response));
}
