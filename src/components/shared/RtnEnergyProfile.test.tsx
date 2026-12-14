/// <reference types="node" />
import React from "react";
import { webcrypto, createHash } from "node:crypto";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RtnAssignmentDetail, RtnAttempt, RtnBank, RtnStudentAssignment } from "@/types/rostechnadzor";
import { energyOriginal, energyEditions, type EnergyEdition } from "@/lib/rtnEnergyIndex";
import { decodeEnergyRows, energyIntroduction, linkEnergyReview, matchesEnergyPair, resultEnergyEdition, staffEnergyEdition } from "@/lib/rtnEnergyScope";
import { linkedPremises } from "@/lib/rtnEnergyPremises";
import * as scope from "@/lib/rtnEnergyScope";
import { EnergyReviewList, StaffEnergyProfile } from "./RtnEnergyProfile";

const bank = (e: EnergyEdition): RtnBank => ({
  ...energyOriginal, title:e.code, domain:"energy", source_url:null, key_status:"released",
  available_for_training:true, can_manual_check:false, last_checked_at:null,last_success_at:null,check_status:null,
  code:e.code, id:e.bank, release_id:e.release, bank_revision_id:e.revision,
  question_count:e.count, effective_from:e.moduleFrom, approved_on:null
});
afterEach(()=>{ cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("energy module selection",()=>{
  it("scopes the new examples to the exact five releases without an answer key",()=>{
    const org="cdd87239-1b04-47c9-8cd6-7ad57af4c54b";
    const packs=energyEditions.map(e=>linkedPremises(org,e));
    expect(packs.map(x=>x.length)).toEqual([6,6,0,0,6,2,2]);
    expect(new Set(packs.flat().map(x=>x.id)).size).toBe(22);
    for (const e of energyEditions) {
      expect(linkedPremises("other",e)).toEqual([]);
      for (const key of ["code","bank","release","revision","idsDigest"]) {
        expect(linkedPremises(org,{...e,[key]:"different"})).toEqual([]);
      }
      for (const card of linkedPremises(org,e)) {
        expect(card.promptHash).toMatch(/^[a-f0-9]{64}$/);
        expect(card.feedbackHash).toMatch(/^[a-f0-9]{64}$/);
        expect(card.context.length).toBeGreaterThan(0);
        expect(card.links.every(link=>link.url.startsWith("https://www.consultant.ru/document/"))).toBe(true);
        expect(card).not.toHaveProperty("correct_option_ids");
      }
    }
  });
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

describe("review cards for an already submitted set",()=>{
  function fixture() {
    vi.stubGlobal("crypto",webcrypto);
    const a="a".repeat(64), b="b".repeat(64);
    const idsDigest=createHash("sha256").update([a,b].join(",")).digest("hex");
    const e:EnergyEdition={...energyEditions[0],count:2,topics:["Тема А","Тема Б"],flags:"005109",coverage:{CE:[1,1,0,0],CF:[1,1,0,0]},idsDigest};
    vi.spyOn(scope,"resultEnergyEdition").mockReturnValue(e); // separately exercised above
    const owner={organization_id:"org",id:"assign",code:e.code,bank_id:e.bank} as RtnStudentAssignment;
    const attempt:RtnAttempt={attempt_id:"id",status:"submitted",release_id:e.release,assignment_id:owner.id,started_at:"",
      score:50,answers:{[a]:["1"]},
      questions:[b,a].map(id=>({id,number:7,training_context:"Условие",text:"Вопрос "+id[0],
        expected_correct_count:id===a?1:2,options:["1","2","3"].map(n=>({id:n,text:id[0]+n}))})),
      feedback:[a,b].map(id=>({id,explanation:"Разбор "+id[0],evidence:[{url:"https://example.org",citation:"п. "+id[0]}]})),
    };
    const feedback=attempt.feedback!;
    const props={owner,attempt,feedback,render:(item:typeof feedback[number],s?:string)=>
      <div key={item.id}>{s}<p>{item.explanation}</p><a href={item.evidence[0].url}>{item.evidence[0].citation}</a></div>};
    return {props,attempt,feedback};
  }
  const click=(name:string)=>fireEvent.click(screen.getByRole("button",{name}));
  const start=async()=>fireEvent.click(await screen.findByRole("button",{name:"Повторить по карточкам"}));
  it("uses IDs, waits for the selection, reveals only that note and repeats deferred cards without writes",async()=>{
    const {props,attempt}=fixture();
    const before=JSON.stringify(attempt);
    render(<EnergyReviewList {...props} />);
    await start();
    expect(screen.getByText("№ 7 · Тема А · 2 из 2")).toBeVisible();
    expect(screen.getByText("Условие Вопрос a")).toBeVisible();
    expect(screen.queryByText("Разбор a")).toBeNull();
    expect(screen.getByLabelText("a1")).not.toBeChecked();
    expect(screen.getByText("Показать разбор")).toBeDisabled();
    fireEvent.click(screen.getByLabelText("a2"));
    fireEvent.click(screen.getByLabelText("a3"));
    expect(screen.getByLabelText("a2")).not.toBeChecked();
    click("Показать разбор");
    expect(screen.getByLabelText("a3")).toBeDisabled();
    expect(screen.getByRole("link",{name:"п. a"})).toHaveAttribute("href","https://example.org");
    expect(screen.queryByText("Разбор b")).toBeNull();
    click("Отложить и продолжить");
    expect(screen.getByText("Карточка 2 из 2")).toHaveFocus();
    expect(screen.getByText("№ 7 · Тема Б · 1 из 2")).toBeVisible();
    fireEvent.click(screen.getByLabelText("b1"));
    expect(screen.getByText("Показать разбор")).toBeDisabled();
    fireEvent.click(screen.getByLabelText("b2"));
    click("Показать разбор");
    expect(screen.getByText("Разбор b")).toBeVisible();
    click("Понятно");
    click("Повторить отложенные (1)");
    expect(screen.getByLabelText("a3")).not.toBeChecked();
    expect(screen.getByText("Карточка 1 из 1")).toBeVisible();
    click("Вернуться к списку");
    expect(screen.getByText("Разбор b")).toBeVisible();
    expect(JSON.stringify(attempt)).toEqual(before);
  });
  it("discards the temporary selection on filtering, owner and attempt changes",async()=>{
    const {props}=fixture();
    const view=render(<EnergyReviewList {...props} />);
    await start();
    fireEvent.click(screen.getByLabelText("a2"));
    fireEvent.change(screen.getByLabelText(/Тема разбора/),{target:{value:"1"}});
    await start();
    expect(screen.queryByLabelText("a2")).toBeNull();
    expect(screen.getByText("Карточка 1 из 1")).toBeVisible();
    click("Сбросить фильтры");
    await start();
    expect(screen.getByLabelText("a2")).not.toBeChecked();
    fireEvent.click(screen.getByLabelText("a1"));
    view.rerender(<EnergyReviewList {...props} owner={{...props.owner,organization_id:"other"}} />);
    await start();
    expect(screen.getByLabelText("a1")).not.toBeChecked();
    view.rerender(<EnergyReviewList {...props} attempt={{...props.attempt,attempt_id:"other"}} />);
    expect(await screen.findByRole("button",{name:"Повторить по карточкам"})).toBeVisible();
  });
  it("shows clarification only on replay, hides references until reveal and preserves historical review",async()=>{
    const {props,attempt}=fixture();
    const q=attempt.questions[1];
    delete q.training_context;
    const notes=new Map([[q.id,{context:"Условие A",note:"Комментарий A",rule:"796" as const,links:[{title:"Пункт A",url:"https://example.org/a"}]}]]);
    vi.spyOn(scope,"energyReviewClarifications").mockResolvedValue(notes);
    const before=JSON.stringify(attempt);
    render(<EnergyReviewList {...props}/>);
    fireEvent.click(await screen.findByRole("button",{name:"Повторить с уточнениями (1)"}));
    expect(screen.getByText("Карточка 1 из 1")).toBeVisible();
    expect(screen.getByRole("group",{name:/Условие A.*Вопрос a/})).toBeVisible();
    expect(screen.queryByText("Комментарий A")).toBeNull();
    expect(screen.queryByRole("link",{name:"Пункт A"})).toBeNull();
    expect(screen.getByText("Показать разбор")).toBeDisabled();
    fireEvent.click(screen.getByLabelText("a1"));
    click("Показать разбор");
    expect(screen.getByText("Разбор примера · Правила № 796")).toBeVisible();
    expect(screen.getByRole("link",{name:"Пункт A"})).toHaveAttribute("href","https://example.org/a");
    expect(screen.getByText("Комментарий A")).toBeVisible();
    expect(screen.getByText("Разбор a")).toBeVisible();
    click("Вернуться к списку");
    expect(screen.queryByText("Комментарий A")).toBeNull();
    expect(screen.queryByText("Условие только для повторения")).toBeNull();
    expect(screen.getByText("Разбор b")).toBeVisible();
    await start();
    expect(screen.getByText("Условие только для повторения")).toBeVisible();
    fireEvent.click(screen.getByLabelText("a2"));
    click("Показать разбор"); click("Понятно");
    expect(screen.queryByText("Условие только для повторения")).toBeNull();
    expect(screen.queryByText("Комментарий A")).toBeNull();
    expect(JSON.stringify(attempt)).toEqual(before);
  });
  it("respects active filters and returns to the plain list on a failed optional lookup",async()=>{
    const {props,attempt}=fixture();
    const q=attempt.questions[1];
    const lookup=vi.spyOn(scope,"energyReviewClarifications").mockResolvedValueOnce(
      new Map([[q.id,{context:"Условие A",note:"Комментарий A",links:[]}]]));
    const view=render(<EnergyReviewList {...props}/>);
    fireEvent.click(await screen.findByRole("button",{name:"Повторить с уточнениями (1)"}));
    fireEvent.change(screen.getByLabelText(/Тема разбора/),{target:{value:"1"}});
    expect(screen.queryByText("Условие только для повторения")).toBeNull();
    expect(screen.queryByText(/Повторить с уточнениями/)).toBeNull();
    expect(screen.getByText("Разбор b")).toBeVisible();
    lookup.mockRejectedValueOnce(new Error("unavailable"));
    view.rerender(<EnergyReviewList {...props} attempt={{...attempt,attempt_id:"different"}}/>);
    await start();
    expect(screen.getByText("Карточка 1 из 2")).toBeVisible();
    expect(screen.queryByText("Условие только для повторения")).toBeNull();
  });
  it("never enables a note from a matching item number or ID alone",async()=>{
    vi.stubGlobal("crypto",webcrypto);
    const edition=energyEditions.find(e=>e.code==="ENERGY-V-AUTHORIAL-CORE")!;
    const id="0c1a8ff93d2e2dcde3a3c7d10390f41d25c9cbb669c3a2f0a39c65153f2bb905";
    const notes=await scope.energyReviewClarifications("cdd87239-1b04-47c9-8cd6-7ad57af4c54b",edition,[
      {id,number:65,text:"Изменённый вопрос",options_origin:"official",expected_correct_count:1,
       options:["1","2","3"].map(id=>({id,text:id}))},
    ],[{id,explanation:"Другая редакция",evidence:[]}]);
    expect(notes.size).toBe(0);
  });
  it("keeps the ordinary list if notes are incomplete, detached or belong to other questions",async()=>{
    const {props,feedback}=fixture();
    const view=render(<EnergyReviewList {...props} feedback={[...feedback]} />);
    await screen.findByText("Показано 2 из 2");
    expect(screen.queryByText("Повторить по карточкам")).toBeNull();
    const missing=[feedback[0],{...feedback[1],explanation:""}];
    view.rerender(<EnergyReviewList {...props} feedback={missing} attempt={{...props.attempt,feedback:missing}} />);
    await screen.findByText("Показано 2 из 2");
    expect(screen.queryByText("Повторить по карточкам")).toBeNull();
    expect(screen.getByText("Разбор a")).toBeVisible();
  });
});
