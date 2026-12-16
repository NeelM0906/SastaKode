// Lets recorded benchmark scripts run unmodified, so their checksums stay valid.
// They import supplier details that used to live in src/.
// Usage: node --import ./dev/bench.mjs benchmarks/<study>/<script>.mjs
import { registerHooks } from 'node:module';

const moved = {
  [new URL('../src/provider.js', import.meta.url).href]: new URL('./direct.js', import.meta.url).href,
  [new URL('../src/free.js', import.meta.url).href]: new URL('../cloud/lib/free.js', import.meta.url).href,
};
const benchmarks = new URL('../benchmarks/', import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(benchmarks)) {
      const target = moved[new URL(specifier, context.parentURL).href];
      if (target) return next(target, context);
    }
    return next(specifier, context);
  },
});
