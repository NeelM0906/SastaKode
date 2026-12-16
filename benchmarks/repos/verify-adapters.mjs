import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { basename, join } from 'node:path';
const lock = JSON.parse(readFileSync(new URL('./adapter-lock.json', import.meta.url)));
for (const entry of lock) {
  const root = join('.build/repos/adapters', basename(entry.source));
  const cfg = readFileSync(join(root, 'adapter_config.json'));
  const config = JSON.parse(cfg);
  assert.equal(config.peft_type, 'LORA');
  assert.equal(config.r, entry.rank);
  assert.equal(config.base_model_name_or_path, entry.base);
  assert.equal(createHash('sha256').update(cfg).digest('hex'), entry.config);
  const file = join(root, 'adapter_model.safetensors');
  assert.equal(statSync(file).size, entry.bytes);
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  assert.equal(digest.digest('hex'), entry.sha256);
  console.log(entry.base, 'rank', entry.rank, 'verified');
}
