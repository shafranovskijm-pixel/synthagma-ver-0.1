// @vitest-environment node
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import index from './data/energy-d7ff-private-plan.json';
import { createRtnEnergyCompiledAssets, rtnEnergyCompiledAssets } from '../../../../scripts/rtn/energy-compiled-assets';

describe('exact-source build asset generator (new resource-repair acceptance)',()=>{
  it('skips all original reads and asset emission for an Android build',async()=>{
    const plugin=rtnEnergyCompiledAssets('/nonexistent-original-must-not-be-read',true), emitFile=vi.fn();
    const hook=plugin.generateBundle;
    expect(typeof hook).toBe('function');
    if(typeof hook!=='function') throw new Error('Expected reviewed generateBundle hook');
    await Reflect.apply(hook,{emitFile},[{},{},false]);
    expect(emitFile).not.toHaveBeenCalled();
  });
  it('generates all seventeen exact pinned source-only assets in the Node build, without adding them to app JS',async()=>{
    const assets=await createRtnEnergyCompiledAssets(process.cwd());
    expect(assets).toHaveLength(17);
    const questions=[];
    for(const [i,a] of assets.entries()){
      expect(a.fileName).toBe(index.asset_prefix.slice(1)+index.chunks[i].asset);
      expect(Buffer.byteLength(a.source)).toBe(index.chunks[i].rawBytes);
      expect(createHash('sha256').update(a.source).digest('hex')).toBe(index.chunks[i].sha256);
      for(const q of JSON.parse(a.source)) {
        expect(Object.keys(q).sort()).toEqual(['applicability','id','number','options','section','source','text']);
        expect(Object.keys(q.source).sort()).toEqual(['cell','row','sheet','workbook_sha256']);
        for(const o of q.options) expect(Object.keys(o).every(k=>['id','text','source','source_value','number_format','applicability'].includes(k))).toBe(true);
        questions.push(q);
      }
    }
    expect(questions).toHaveLength(3196);expect(questions.reduce((n,q)=>n+q.options.length,0)).toBe(11525);
    expect(rtnEnergyCompiledAssets(process.cwd()).apply).toBe('build');
  },30000);
  it('fails a changed original before any workbook parsing or asset emission',async()=>{
    const root=await mkdtemp(path.join(tmpdir(),'rtn-compiled-'));
    try{
      await mkdir(path.join(root,'tests/energy-private/fixtures'),{recursive:true});
      await writeFile(path.join(root,'tests/energy-private/fixtures/energy-d7ff.xlsx'),new Uint8Array([0x50,0x4b,3,4]));
      await expect(createRtnEnergyCompiledAssets(root)).rejects.toThrow('RTN_COMPILED_ORIGINAL_DRIFT');
    }finally{await rm(root,{recursive:true,force:true});}
  });
});
