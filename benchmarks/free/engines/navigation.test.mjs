import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,realpath,symlink,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execute} from '../../../.build/free/additional/tools.js';
test('a directory returned by the list tool can be followed, without relaxing hidden or parent paths',async t=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'navigate-')));
 t.after(()=>rm(root,{recursive:true,force:true}));
 await mkdir(root+'/dir/sub',{recursive:true});
 await writeFile(root+'/dir/sub/a','hello');
 await symlink(root+'/dir',root+'/link');
 const run=(name,path)=>execute({root,signal:new AbortController().signal,plan:true},{function:{name,arguments:JSON.stringify({path})}});
 const sub=await run('list','./dir/');
 assert.equal(sub,'dir/sub/');
 const file=await run('list',sub);
 assert.equal(file,'dir/sub/a');
 assert.match(await run('read','./'+file),/hello/);
 for(const bad of ['/','/dir/','../','./../','dir/../','./link/','.git/','dir//sub/','dir/./sub/'])
  await assert.rejects(run('list',bad));
});
