export const freeModels = Object.freeze({
  flint: 'recursive/flint-v1.1:free',
});
// Clients use the public name. Released 0.4.1 apps still send the full ID.
export const isFree = (id) =>
  typeof id === 'string' && (Object.hasOwn(freeModels, id) || Object.values(freeModels).includes(id));
export function freePolicy(id) {
  if (!Object.values(freeModels).includes(id) || !id.endsWith(':free'))
    throw Error('Choose a curated free model.');
  return {max_price:{prompt:0,completion:0,request:0},data_collection:'deny',allow_fallbacks:false};
}
