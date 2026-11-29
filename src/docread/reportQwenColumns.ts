/** The page reader owns source IDs, geometry and measured values. Only literal
 * headings and example cells are sent to the on-device classifier. */
export interface QwenColumnCandidate {id:number;headings:string[];examples:string[];canDepth?:boolean;canMaterial?:boolean}
export interface QwenColumnRequest {
  kind:"columns";
  columns:Array<{headings:string[];examples:string[];canDepth:boolean;canMaterial:boolean}>;
}
export type QwenColumnResponse={progress:string}|{error:string}|{columns:{depth:string;material:string}};

export async function chooseQwenColumns(candidates:readonly QwenColumnCandidate[],{signal,onProgress}:{
  signal:AbortSignal;onProgress?:(message:string)=>void;
}):Promise<{depth:number;material:number}|null>{
  signal.throwIfAborted();
  const letters="ABCDEFGH";
  if(candidates.length<2||candidates.length>letters.length)return null;
  const ids=candidates.map(c=>c.id);
  if(ids.some(id=>!Number.isSafeInteger(id))||new Set(ids).size!==ids.length)throw new Error("Each column needs a distinct source ID.");
  const excerpt=(strings:string[],count:number)=>strings.slice(0,count).map(t=>t.slice(0,96));
  const request:QwenColumnRequest={kind:"columns",columns:candidates.map(c=>({headings:excerpt(c.headings,4),examples:excerpt(c.examples,3),
    canDepth:c.canDepth??true,canMaterial:c.canMaterial??true}))};
  if(!request.columns.some((d,i)=>d.canDepth&&request.columns.some((m,j)=>i!==j&&m.canMaterial)))return null;
  const worker=new Worker(new URL("./reportQwen.worker.ts",import.meta.url),{type:"module"});
  let abort=()=>{};
  try{
    return await new Promise((resolve,reject)=>{
      abort=()=>reject(new DOMException("Column suggestions cancelled.","AbortError"));
      signal.addEventListener("abort",abort,{once:true});
      worker.onerror=e=>reject(new Error(e.message||"The local Qwen worker stopped."));
      worker.onmessageerror=()=>reject(new Error("The local Qwen worker returned an unreadable message."));
      worker.onmessage=({data}:MessageEvent<QwenColumnResponse>)=>{
        if(signal.aborted)return;
        try{
          if("progress" in data){onProgress?.(data.progress);return}
          if("error" in data)throw new Error(data.error);
          const choices=letters.slice(0,ids.length).split(""),{depth,material}=data.columns;
          if(![depth,material].every(c=>c==="X"||choices.includes(c)))throw new Error("Qwen returned a choice outside the presented columns.");
          if(depth==="X"||material==="X"||depth===material){resolve(null);return}
          const d=choices.indexOf(depth),m=choices.indexOf(material);
          if(!request.columns[d].canDepth||!request.columns[m].canMaterial){resolve(null);return}
          resolve({depth:ids[d],material:ids[m]});
        }catch(error){reject(error)}
      };
      worker.postMessage(request);
    });
  }finally{
    signal.removeEventListener("abort",abort);worker.onmessage=null;worker.terminate();
  }
}
