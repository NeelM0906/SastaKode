import { personal, freeModels } from './free.js';
import { pilot } from './pilot.js';
import catalog from './catalog.json' with { type: 'json' };
import { router, vercel, models, vercelModels } from './provider.js';

export const direct = 'https://api.deepseek.com';
export const hosts = [router, vercel, direct, pilot, personal];
export const defaultPermissions = ['ask', 'edits', 'read'];
export const sessionPermissions = [...defaultPermissions, 'full'];
export const capacities = { chars: 360000, turns: 12 };
const flash = {
  id: 'deepseek-flash',
  name: 'DeepSeek V4.1 Flash',
  limit: 1_000_000,
  efforts: ['none', 'low', 'high', 'max'],
};
const providerList = (rows, presets) =>
  rows.map((row) => ({ ...row, alias: Object.keys(presets).find((k) => presets[k] === row.id) }));
const curated = Object.values(freeModels).map(id=>({
  id, name: (catalog.router.find(m=>m.id===id)?.name||id).replace(/ ?\(free\)$/i,'')+' · Free',
  limit: catalog.router.find(m=>m.id===id)?.limit, efforts: [],
}));
export const lists = {
  [personal]: curated,
  [pilot]: [...curated, ...providerList(catalog.router, models).filter(m => m.alias).map(m => ({
    ...m, images: undefined, efforts: m.efforts.filter(e => ['low', 'medium', 'high'].includes(e)),
  }))],
  [router]: providerList(catalog.router, models),
  [vercel]: providerList(catalog.vercel, vercelModels),
  [direct]: [
    { ...flash, alias: 'flash' },
    { ...flash, id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
  ],
};
// The pilot gateway and Personal Free accept text only. Elsewhere rely on the
// catalog, and let a custom model or endpoint answer for itself.
export function acceptsPhotos(base, model) {
  if ([pilot, personal, direct].includes(base)) return false;
  const entry = lists[base]?.find((m) => m.id === model || m.alias === model);
  return entry ? !!entry.images : true;
}
export function reasoning(base, model, effort) {
  if (!effort || effort === 'auto') return {};
  const entry = lists[base]?.find((m) => m.id === model || m.alias === model);
  const levels = entry?.efforts ?? ['none', 'low', 'medium', 'high'];
  if (!levels.includes(effort))
    throw Error('This thinking level is unavailable for the selected model.');
  if (new URL(base).origin === direct) {
    return effort === 'none'
      ? { thinking: { type: 'disabled' } }
      : { thinking: { type: 'enabled' }, reasoning_effort: effort };
  }
  if (base === router || base === vercel || base === 'https://ai-gateway.vercel.sh/v1') {
    return {
      reasoning:
        effort === 'on'
          ? { enabled: true }
          : effort === 'none' && levels.includes('on')
            ? { enabled: false }
            : { effort },
    };
  }
  return { reasoning_effort: effort };
}
