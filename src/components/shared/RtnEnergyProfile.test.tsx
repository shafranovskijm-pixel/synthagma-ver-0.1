import React from "react";
import { webcrypto, createHash } from "node:crypto";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RtnAssignmentDetail, RtnAttempt, RtnBank, RtnStudentAssignment } from "@/types/rostechnadzor";
import { energyOriginal, energyEditions, type EnergyEdition } from "@/lib/rtnEnergyIndex";
import { decodeEnergyRows, energyIntroduction, linkEnergyReview, matchesEnergyPair, resultEnergyEdition, staffEnergyEdition } from "@/lib/rtnEnergyScope";
import { StaffEnergyProfile } from "./RtnEnergyProfile";

const bank = (e: EnergyEdition): RtnBank => ({
  ...energyOriginal, title:e.code, domain:"energy", source_url:null, key_status:"released",
  available_for_training:true, can_manual_check:false, last_checked_at:null,last_success_at:null,check_status:null,
  code:e.code, id:e.bank, release_id:e.release, bank_revision_id:e.revision,
  question_count:e.count, effective_from:e.moduleFrom, approved_on:null
});
afterEach(()=>{ cleanup(); vi.unstubAllGlobals(); });

describe("energy module selection",()=>{
  it("checks all sheets against pinned module totals and each intersection",()=>{
    expect(energyEditions).toHaveLength(7);
    expect(energyEditions.reduce((s,e)=>s+e.count,0)).toBe(621);
    for (const e of energyEditions) {
      const rows=decodeEnergyRows(e)!;
      expect(rows).toHaveLength(e.count);
      expect(staffEnergyEdition(bank(e))).toBe(e);
      expect(staffEnergyEdition({...bank(e),source_revision_id:"new"})).toBeUndefined();
      expect(staffEnergyEdition({...bank(e),question_count:e.count+1})).toBeUndefined();
      expect(staffEnergyEdition({...bank(e),approved_on:"2026-08-11"})).toBeUndefined();
      expect(decodeEnergyRows({...e,flags:e.flags.slice(1)})).toBeUndefined();
      for(const [pair,counts] of Object.entries(e.coverage)){
        expect(rows.filter(row=>matchesEnergyPair(row,pair==="sheet" ? "" : pair))).toHaveLength(counts[1]);
      }
    }
  });
  it("does not reuse an old date for a different release, assignment, workspace or conflicting approval",()=>{
    const e=energyEditions[0];
    const owner={id:"assignment",organization_id:"a",code:e.code,bank_id:e.bank} as RtnStudentAssignment;
    const d={assignment:owner,release:{id:e.release,question_count:e.count,effective_from:e.moduleFrom},source:{approved_on:null,page_url:'',document_url:''}, materials:[]} satisfies RtnAssignmentDetail;
    expect(energyIntroduction(owner,d)?.conflict).toBe(false);
    expect(energyIntroduction(owner,{...d,source:{...d.source,approved_on:"2026-09-01"}})?.conflict).toBe(true);
    expect(energyIntroduction(owner,{...d,release:{...d.release,id:"other"}})).toBeUndefined();
    expect(energyIntroduction({...owner,organization_id:"b"},d)).toBeUndefined();
    expect(energyIntroduction({...owner,id:"other"},d)).toBeUndefined();
    const attempt={release_id:e.release,questions:Array(e.count),status:"submitted"} as RtnAttempt;
    expect(resultEnergyEdition(owner,attempt)).toBe(e);
    expect(resultEnergyEdition(owner,{...attempt,status:"active"})).toBeUndefined();
    expect(resultEnergyEdition(owner,{...attempt,assignment_id:"other"})).toBeUndefined();
    expect(resultEnergyEdition(owner,{...attempt,total:1})).toBeUndefined();
  });
  it("uses both marks and resets when switching sheets, including heat and dispatch",()=>{
    render(<StaffEnergyProfile banks={energyEditions.map(bank)} />);
    fireEvent.click(screen.getByText(/Сверить раздел/));
    const select=(name:RegExp,value:string)=>fireEvent.change(screen.getByLabelText(name),{target:{value}});
    select(/Раздел по программе/,energyEditions[4].release);
    select(/Напряжение/,"C");
    expect(screen.getByText(/Пока выбрано/)).toBeVisible();
    select(/Группа по/,"E");
    expect(screen.getByText(/121.*44\./)).toBeVisible();
    select(/Раздел по программе/,energyEditions[5].release);
    expect(screen.getByLabelText(/Напряжение/)).toHaveValue("");
    select(/Напряжение/,"C");
    select(/Группа по/,"E");
    expect(screen.getByText(/45.*30\./)).toBeVisible();
    select(/Раздел по программе/,energyEditions[2].release);
    expect(screen.queryByLabelText(/Напряжение/)).toBeNull();
    expect(screen.getByText(/первая помощь/)).toBeVisible();
    select(/Раздел по программе/,energyEditions[6].release);
    expect(screen.getByText(/оперативно-диспетчерскому/)).toBeVisible();
    expect(screen.queryByLabelText(/Группа по/)).toBeNull();
  });
  it("joins shuffled feedback by exact IDs, failing closed on collisions and changes",async()=>{
    vi.stubGlobal("crypto",webcrypto);
    const a={id:"a".repeat(64)}, b={id:"b".repeat(64)}, c={id:"c".repeat(64)};
    const idsDigest=createHash("sha256").update([a.id,b.id].join(",")).digest("hex");
    const e:EnergyEdition={...energyEditions[0],count:2,topics:["A","B"],flags:"005109",coverage:{CE:[1,1,0,0]},idsDigest};
    const mapped=await linkEnergyReview(e,[b,a],[a,b]);
    expect(mapped?.get(a.id)).toEqual({topic:0,flags:5});
    expect(mapped?.get(b.id)).toEqual({topic:1,flags:9});
    expect(await linkEnergyReview(e,[a,b],[a,a])).toBeUndefined();
    expect(await linkEnergyReview(e,[a,b],[a])).toBeUndefined();
    expect(await linkEnergyReview(e,[b,c],[c,b])).toBeUndefined();
    expect(await linkEnergyReview(e,[a,b],[b,c])).toBeUndefined();
  });
});
