// Build the offline picker from public catalogs. No API credentials required.
import { readFile, writeFile } from 'node:fs/promises';
const efforts = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
async function load(url, file) {
  if (file) return JSON.parse(await readFile(file, 'utf8')).data;
  const response = await fetch(url);
  if (!response.ok) throw Error('Catalog failed: ' + response.status);
  return (await response.json()).data;
}
const out = {};
for (const [name, url, file] of [
  ['router', 'https://openrouter.ai/api/v1/models', process.argv[2]],
  ['vercel', 'https://ai-gateway.vercel.sh/v1/models', process.argv[3]],
]) {
  const list = await load(url, file);
  const rows = [];
  for (const m of list) {
    if (
      !m.supported_parameters?.includes('tools') ||
      /[:-]batch$/.test(m.id) ||
      !/^[A-Za-z0-9~][A-Za-z0-9_./:@+-]{0,199}$/.test(m.id)
    )
      continue;
    if (name === 'router' ? !m.architecture?.output_modalities?.includes('text') : m.type !== 'language')
      continue;
    const r = m.reasoning;
    const vc = m.reasoning_options?.find((x) => x.type === 'effort');
    let levels = name === 'router' ? r?.supported_efforts : vc?.values;
    if (name === 'router' && levels === null) levels = efforts;
    if (!levels && (m.reasoning_options?.some((x) => x.type === 'toggle') || r?.mandatory === false))
      levels = ['none', 'on'];
    const allowed = [...efforts, 'on'].filter(
      (x) => levels?.includes(x) && !(x === 'none' && r?.mandatory),
    );
    rows.push({
      id: m.id,
      name: m.name,
      limit: m.context_length ?? m.context_window ?? null,
      efforts: allowed,
      ...((m.architecture?.input_modalities ?? m.modalities?.input)?.includes('image')
        ? { images: true }
        : {}),
    });
  }
  if (!rows.length) throw Error('No models returned.');
  out[name] = rows;
}
await writeFile(new URL('../src/catalog.json', import.meta.url), JSON.stringify(out, null, 0) + '\n');
