// A separate Keychain account isolates OAuth grants from users' existing BYOK keys.
export const personal = 'https://openrouter.ai/api/v1/free';
export const freeModels = Object.freeze({
  flint: 'recursive/flint-v1.1:free',
});
export function freePolicy(id) {
  if (!Object.values(freeModels).includes(id) || !id.endsWith(':free'))
    throw Error('Choose a curated free model.');
  return {max_price:{prompt:0,completion:0,request:0},data_collection:'deny',allow_fallbacks:false};
}
