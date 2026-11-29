import type {ColumnMapping} from "./reconstruct";

export interface ColumnSuggestion {
  message:string;
  depth?:string;
  material?:string;
  mapping?:ColumnMapping;
}
export type SuggestColumns=(doc:number,page:number,signal:AbortSignal,progress:(s:string)=>void)=>Promise<ColumnSuggestion>;

export function reviewQwenColumns(host:HTMLElement,apply:(doc:number,page:number,mapping:ColumnMapping)=>Promise<void>){
  host.innerHTML=`<details><summary>Check columns with Qwen</summary>
    <p>Qwen reads the headings, units and sample entries on this page in your browser. First use downloads about 620 MiB of model weights.</p>
    <button type="button" class="dr-column-run">Check this page</button>
    <button type="button" class="dr-column-stop" hidden>Stop Qwen</button>
    <p role="status"></p><div class="dr-column-evidence"></div>
    <button type="button" class="dr-column-apply" hidden>Use suggested columns on this page</button></details>`;
  const details=host.querySelector("details")!,status=host.querySelector<HTMLElement>('[role="status"]')!;
  const evidence=host.querySelector<HTMLElement>(".dr-column-evidence")!;
  const run=host.querySelector<HTMLButtonElement>(".dr-column-run")!,stop=host.querySelector<HTMLButtonElement>(".dr-column-stop")!;
  const accept=host.querySelector<HTMLButtonElement>(".dr-column-apply")!;
  let doc=-1,page=-1,suggest:SuggestColumns|undefined,task:AbortController|undefined,proposal:ColumnMapping|undefined;
  function reset(){
    task?.abort();task=undefined;proposal=undefined;
    status.textContent="";evidence.replaceChildren();stop.hidden=true;accept.hidden=true;run.disabled=false;
  }
  stop.onclick=()=>{reset();status.textContent="Column check stopped."};
  run.onclick=async()=>{
    if(!suggest||task||host.hidden)return;
    reset();
    const controller=new AbortController();
    task=controller;run.disabled=true;stop.hidden=false;
    const progress=(s:string)=>{if(task===controller)status.textContent=s};
    progress("Checking the page layout…");
    try{
      const result=await suggest(doc,page,controller.signal,progress);
      if(task!==controller)return;
      progress(result.message);
      for(const [name,sample] of [["Layer depths",result.depth],["Material descriptions",result.material]]){
        if(!sample)continue;
        const p=document.createElement("p"),b=document.createElement("b");
        b.textContent=name+" · ";p.append(b,document.createTextNode(sample));evidence.append(p);
      }
      proposal=result.mapping;accept.hidden=!proposal;
    }catch(error){progress(`Qwen could not complete the check. ${error instanceof Error?error.message:String(error)}`)}
    finally{if(task===controller){task=undefined;run.disabled=false;stop.hidden=true}}
  };
  accept.onclick=async()=>{
    const target=proposal;
    if(!target||accept.disabled)return;
    accept.disabled=true;
    try{await apply(doc,page,target)}finally{accept.disabled=false}
  };
  return {
    show(d:number,p:number,handler:SuggestColumns|undefined,enabled:boolean){
      if(d!==doc||p!==page||!handler||!enabled){reset();if(d!==doc||p!==page)details.open=false}
      doc=d;page=p;suggest=handler;host.hidden=!handler||!enabled;
    },
    close:reset
  };
}
