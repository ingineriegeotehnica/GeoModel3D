import {isDrillingSchedule} from "./drillingSchedule";
import {upright,type PageLines} from "./reconstruct";
import {panelQwenColumns,qwenColumnCandidates,validateQwenColumns} from "./qwenColumnEvidence";
import {chooseQwenColumns} from "./reportQwenColumns";
import type {ColumnSuggestion} from "./reviewQwenColumns";

export async function suggestPageColumns(source:PageLines,signal:AbortSignal,onProgress:(s:string)=>void):Promise<ColumnSuggestion>{
  const page=upright(source);
  if(isDrillingSchedule(page.lines))return {message:"This page records drilling progress and test measurements. There are no geological columns to apply."};
  const panel=panelQwenColumns(page),candidates=panel?.candidates??qwenColumnCandidates(page);
  if(!candidates.some(c=>c.canDepth)||!candidates.some(c=>c.canMaterial))
    return {message:"The page has insufficient column evidence to check. Inspect the source or use Map columns."};
  const choice=await chooseQwenColumns(candidates,{signal,onProgress});
  if(!choice)return {message:"Qwen could not distinguish both columns on this page. Inspect the source before using its depths."};
  const describe=(id:number)=>{
    const c=candidates.find(c=>c.id===id);
    return c?[...c.headings,...c.examples.slice(0,2)].join(" · "):undefined;
  };
  const evidence={depth:describe(choice.depth),material:describe(choice.material)};
  if(panel){
    const agrees=choice.depth===panel.depth&&choice.material===panel.material;
    return {...evidence,message:agrees?"Qwen identified the printed contact labels and the material descriptions used in this reading.":
      "Qwen’s selection differs from the contacts verified against the printed rulers. Check the source markings on this page."};
  }
  const mapping=validateQwenColumns(page,candidates,choice);
  return mapping?{...evidence,mapping,message:"Qwen suggested these columns. Their source cells form increasing, described intervals. Compare them with the page before applying."}:
    {...evidence,message:"The proposed columns failed the source checks for layer depths and descriptions. Inspect the page or use Map columns."};
}
