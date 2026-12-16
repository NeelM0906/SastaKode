import { knownModel } from './models.js';

// Some small models default to serial terminal exploration even for literal
// searches. Start implementation work with the structured project tools.
// A request for commands, a plan, and non-implementation chats keep their
// normal tools. Never grant a permission here.
export function flintWorkflow(model, prompt, plan) {
  if(knownModel(model)!=='flint' || plan ||
    !/\b(fix|implement|repair|resolve|change|refactor|update|add|correct|modify|remove)\b/i.test(prompt) ||
    /\b(terminal|command|shell|bash|first run|run first|before (?:editing|making changes))\b/i.test(prompt))return null;
  let edited=false;
  return {
    guide:'Use search with short literal text and context to locate the relevant code. Read the smallest useful ranges in parallel. When the cause is clear, apply a minimal edit, then verify. Shell is available for reproduction after initial inspection and for verification after edits. Stop after the requested behavior is covered. Avoid broad workspace tours.',
    tools(all,step){
      // Periodically offer reproduction even if no edit is appropriate.
      const canRun=edited || step%5===0 || step>12;
      return canRun ? all : all.filter(t=>t.function.name!=='shell');
    },
    observe(call,result,step){
      const name=call.function.name;
      if(['edit','create','batch_edit'].includes(name)&&/^Saved /.test(result.content))edited=true;
      if(!edited&&[4,8,12].includes(step)&&['read','search','list'].includes(name))
        result.content+='\n[Agent guidance] If you have identified the cause, use edit with a unique snippet from the original file. Otherwise isolate the unresolved question with a targeted check.';
    }
  };
}
