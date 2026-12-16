import {test} from 'node:test';
import assert from 'node:assert/strict';
import {storageTag} from '../lib/store.js';
test('private compressed GET identifies the same version as uncompressed storage',()=>{
 const tag='"900150983cd24fb0d6963f7d28e17f72"';
 assert.equal(storageTag('W/'+tag,Buffer.from('abc')),tag);
 assert.equal(storageTag(tag,Buffer.from('abc')),tag);
 assert.throws(()=>storageTag('W/'+tag,Buffer.from('abcd')));
 assert.throws(()=>storageTag('',Buffer.from('abc')));
});
