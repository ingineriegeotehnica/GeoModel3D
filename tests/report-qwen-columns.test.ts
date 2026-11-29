import {afterEach,describe,expect,it,vi} from "vitest";
import {chooseQwenColumns,type QwenColumnRequest,type QwenColumnResponse} from "../src/docread/reportQwenColumns";

const candidates=[
  {id:18,headings:["Hydraulic test","Interval (m)"],examples:["1–3","3–5"]},
  {id:4,headings:["Base of stratum","m"],examples:["0.8","3.7"]},
  {id:82,headings:["Material logged"],examples:["Silty sand","Gneiss"]},
];
function worker(responses:QwenColumnResponse[]){
  const posted=vi.fn(),terminated=vi.fn();
  vi.stubGlobal("Worker",class {
    onmessage?:(event:{data:QwenColumnResponse})=>void;
    postMessage(request:QwenColumnRequest){posted(request);for(const data of responses)this.onmessage?.({data})}
    terminate=terminated;
  });
  return {posted,terminated};
}
const options=()=>({signal:new AbortController().signal});

describe("local Qwen selection of source columns",()=>{
  afterEach(()=>vi.unstubAllGlobals());
  it("sends literal evidence and translates constrained letters back to the caller's source IDs",async()=>{
    const onProgress=vi.fn(),{posted,terminated}=worker([{progress:"Loading model"},{columns:{depth:"B",material:"C"}}]);
    await expect(chooseQwenColumns(candidates,{...options(),onProgress})).resolves.toEqual({depth:4,material:82});
    expect(posted.mock.calls[0][0]).toEqual({kind:"columns",columns:candidates.map(({headings,examples})=>({headings,examples,canDepth:true,canMaterial:true}))});
    expect(onProgress).toHaveBeenCalledWith("Loading model");
    expect(terminated).toHaveBeenCalledOnce();
  });
  it.each([["X","C"],["B","X"],["B","B"]])("requires two distinct supported choices (%s, %s)",async(depth,material)=>{
    worker([{columns:{depth,material}}]);
    await expect(chooseQwenColumns(candidates,options())).resolves.toBeNull();
  });
  it("rejects a model letter outside the candidates and releases the worker",async()=>{
    const {terminated}=worker([{columns:{depth:"H",material:"B"}}]);
    await expect(chooseQwenColumns(candidates,options())).rejects.toThrow(/outside/);
    expect(terminated).toHaveBeenCalledOnce();
  });
  it("retains printed test headings for context and rejects an ineligible role from the worker",async()=>{
    const {posted}=worker([{columns:{depth:"A",material:"C"}}]);
    await expect(chooseQwenColumns([{...candidates[0],canDepth:false,canMaterial:false},candidates[1],candidates[2]],options())).resolves.toBeNull();
    expect(posted.mock.calls[0][0].columns[0]).toEqual({headings:candidates[0].headings,examples:candidates[0].examples,canDepth:false,canMaterial:false});
  });
  it("skips inference if a pair of distinct eligible columns is impossible",async()=>{
    const {posted}=worker([]);
    const both=[candidates[0],{...candidates[1],canDepth:false,canMaterial:false}];
    await expect(chooseQwenColumns(both,options())).resolves.toBeNull();
    expect(posted).not.toHaveBeenCalled();
  });
  it("requires distinct source IDs and never drops a candidate to fit the eight-letter protocol",async()=>{
    const {posted}=worker([]);
    await expect(chooseQwenColumns([...candidates,candidates[0]],options())).rejects.toThrow(/distinct/);
    await expect(chooseQwenColumns(Array.from({length:9},(_,id)=>({...candidates[0],id})),options())).resolves.toBeNull();
    expect(posted).not.toHaveBeenCalled();
  });
  it("bounds OCR text, cancels during inference and unloads",async()=>{
    const {posted,terminated}=worker([]),controller=new AbortController();
    const running=chooseQwenColumns([{...candidates[0],examples:Array(16).fill("x".repeat(1000))},candidates[1]],{signal:controller.signal});
    expect(posted.mock.calls[0][0].columns[0].examples).toEqual(Array(3).fill("x".repeat(96)));
    controller.abort();
    await expect(running).rejects.toMatchObject({name:"AbortError"});
    expect(terminated).toHaveBeenCalledOnce();
  });

  it("masks disallowed tokens before decoding even when the test column receives the highest model score",async()=>{
    const prompts:string[]=[],permitted:number[][]=[];
    class TokenTensor {
      constructor(public data:Float32Array){}
      dispose(){}
    }
    const processor=Object.assign(async()=>({}),{
      tokenizer:{encode:(s:string)=>[s.charCodeAt(0)]},
      apply_chat_template:(messages:{content:string}[])=>{prompts.push(messages[1].content);return messages[1].content},
    });
    const model={
      async generate({logits_processor}: {logits_processor:{_call:(prior:never[],t:TokenTensor)=>TokenTensor}[]}){
        const scores=new Float32Array(128);
        scores[65]=99;scores[66]=4;scores[67]=5; // The nested test interval A would win unrestricted.
        logits_processor[0]._call([],new TokenTensor(scores));
        permitted.push([...scores.keys()].filter(i=>Number.isFinite(scores[i])));
        return new TokenTensor(Float32Array.of(scores.indexOf(Math.max(...scores))));
      },
      dispose:vi.fn(),
    };
    vi.doMock("@huggingface/transformers",()=>({
      env:{backends:{onnx:{wasm:{}}}},LogitsProcessor:class {},LogitsProcessorList:Array,Tensor:TokenTensor,
      AutoProcessor:{from_pretrained:async()=>processor},Qwen3_5ForCausalLM:{from_pretrained:async()=>model},
    }));
    vi.doMock("../src/webgpuAdapter",()=>({requestDocumentGpuAdapter:async()=>null}));
    const scope={postMessage:vi.fn(),onmessage:undefined as ((e:{data:QwenColumnRequest})=>Promise<void>)|undefined};
    vi.stubGlobal("self",scope);
    try{
      await import("../src/docread/reportQwen.worker");
      await scope.onmessage!({data:{kind:"columns",columns:candidates.map((c,i)=>({
        headings:c.headings,examples:c.examples,canDepth:i===1,canMaterial:i===2,
      }))}});
      expect(scope.postMessage).toHaveBeenLastCalledWith({columns:{depth:"B",material:"C"}});
      expect(permitted).toEqual([[66,88],[67,88]]); // Each task retains the X abstention token.
      expect(prompts.every(p=>p.includes("Hydraulic test"))).toBe(true);
      expect(model.dispose).toHaveBeenCalledOnce();
    }finally{vi.doUnmock("@huggingface/transformers");vi.doUnmock("../src/webgpuAdapter")}
  });
});
