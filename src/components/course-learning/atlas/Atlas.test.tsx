import { describe,it,expect,vi,afterEach } from "vitest";
import { render,cleanup,fireEvent,screen,within } from "@testing-library/react";
import { AtlasCover, AtlasDiagram, AtlasNavigation } from "./Atlas";
import { hasAtlas, atlasScope, observationGrid, chapterGroups } from "./atlasCourse";

vi.mock("@/utils/proxyFetch",()=>({proxiedAssetUrl:(url:string)=>url}));
const course={id:"subject",title:"Практические занятия",duration:"12 часов",organization_id:"centre",
  cover_image_url:"https://images.example.invalid/cover.png",landing_content:{learning_atlas:{version:1,enabled:true}}};
const lessons=[
  {id:"a",title:"Введение",type:"text",module_id:"A",module_title:"Обзор"},
  {id:"b",title:"Отчёт",type:"homework",module_id:"A",module_title:"Обзор"},
  {id:"c",title:"Проверка",type:"test",module_id:"B",module_title:"Контроль"},
];
const identity={courseId:"subject",userId:"student",enrollmentId:"record",epoch:"0",resetAt:null};
const key=atlasScope(course,"subject","student",identity,"student","centre")!;
const options={scope:key,active:0,lessons,course,canOpen:(i:number)=>i<2,completed:(id:string)=>id==="a",
  onOpen:vi.fn(),onPause:vi.fn(),protect:true};
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.clearAllMocks()});
describe("Opt-in course atlas",()=>{
  it("requires a recognized version, explicit enable and the verified learner context",()=>{
    expect(hasAtlas(course)).toBe(true);
    for (const s of [true,{},null,{enabled:true},{version:1,enabled:false},{version:2,enabled:true},{version:1,enabled:"yes"}])
      expect(hasAtlas({...course,landing_content:{learning_atlas:s}})).toBe(false);
    expect(JSON.parse(key)).toEqual(["centre","student","subject","record","0"]);
    for(const run of [undefined,null,{...identity,courseId:"other"},{...identity,userId:"other"},{...identity,epoch:""},{...identity,enrollmentId:""}])
      expect(atlasScope(course,"subject","student",run,"student","centre")).toBeNull();
    expect(atlasScope(course,"subject","student",identity,"other","centre")).toBeNull();
    expect(atlasScope(course,"subject","student",identity,"student","other")).toBeNull();
    expect(atlasScope(course,"other","student",identity,"student","centre")).toBeNull();
    expect(atlasScope(course,"subject","student",{...identity,epoch:"1"},"student","centre")).not.toBe(key);
  });
  it("renders counts from lessons, omits restricted images and rejects active URLs",()=>{
    const view=render(<AtlasCover {...options} allowCover={false}/>);
    expect(screen.getByText("2 раздела")).toBeVisible();
    expect(screen.getByText("1 практикум")).toBeVisible();
    expect(view.container.querySelector("img")).toBeNull();
    view.rerender(<AtlasCover {...options} allowCover course={{...course,cover_image_url:"javascript:1"}}/>);
    expect(view.container.querySelector("img")).toBeNull();
    view.rerender(<AtlasCover {...options} allowCover/>);
    const img=view.container.querySelector("img")!;
    expect(img.src).toBe(course.cover_image_url);
    fireEvent.error(img);
    expect(view.container.querySelector("img")).toBeNull();
  });
  it("uses the lesson navigator and only allows accessible steps",()=>{
    expect(chapterGroups(lessons).map(g=>g.indices)).toEqual([[0,1],[2]]);
    render(<AtlasNavigation {...options}/>);
    fireEvent.click(screen.getByRole("button",{name:"Курс"}));
    const panel=within(screen.getByRole("dialog"));
    fireEvent.click(panel.getByText("Контроль"));
    expect(panel.getByText("Проверка").closest("button")).toBeDisabled();
    fireEvent.click(panel.getByText("Отчёт"));
    expect(options.onOpen).toHaveBeenCalledWith(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("preserves the existing verified workbook when available",()=>{
    const launch=vi.fn();
    render(<AtlasNavigation {...options} onWorkbook={launch}/>);
    fireEvent.click(screen.getByRole("button",{name:"Тренажёр"}));
    expect(launch).toHaveBeenCalledTimes(1);
    expect(options.onPause).toHaveBeenCalledTimes(1);
    expect(options.onOpen).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("keeps an unsaved note open if a dismissal is rejected",async()=>{
    render(<AtlasNavigation {...options}/>);
    fireEvent.click(screen.getByRole("button",{name:"Моя тетрадь"}));
    const editor=await screen.findByLabelText("Личная запись");
    fireEvent.change(editor,{target:{value:"Только мне"}});
    const answer=vi.spyOn(window,"confirm").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button",{name:"Вернуться к занятию"}));
    expect(answer).toHaveBeenCalled();
    expect(editor).toHaveValue("Только мне");
    answer.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button",{name:"Вернуться к занятию"}));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(options.onOpen).not.toHaveBeenCalled();
  });
  it("uses an explicit text legend and avoids inferring a mark for other assignments",()=>{
    const text="А1 ●  А2 ●  А3 ?\nБ1 ●  Б2 ●  Б3 ●\n● След различим. ? Участок снимка размыт.";
    for(const block of [null,"",text.replace("А3 ?","А3 ●"),text.replace("А3","А1"),text.replace("А2 ●","А2 ?"),"<p>"+text+"</p>"])
      expect(observationGrid(block)).toBeNull();
    render(<AtlasDiagram source={text}/>);
    fireEvent.click(screen.getByText("А2"));
    expect(screen.getByRole("status")).toHaveTextContent("след различим");
    fireEvent.click(screen.getByText("А3"));
    expect(screen.getByRole("status")).toHaveTextContent("Верно");
  });
});
