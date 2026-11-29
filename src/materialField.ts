// Logged materials inside a stratigraphic framework.
//
// A layer-cake of material names puts every material in one order. A log that repeats a material (sand, clay, sand) then
// has each repeat modelled as the unit above it, and a single such log gets no model at all. Here the layer-cake is only
// the framework: by default, the finest grouping of the logged materials that every log follows from top to bottom.
// Materials that lie both above and below one another, in any logs, share a framework unit; each other framework unit
// keeps its own top. Inside a framework unit, the material at a point is voted by the logs around it, each read at the
// same relative place in that unit and weighted by the inverse of its distance. Every logged interval keeps its material
// at its own borehole, and the model imposes no order that the logs do not show.
import type {GeoProject,UnitDef} from "./schema";
import {buildGeologicalModel,collarKey,sampleModel,type GeoModel} from "./model";
import type {XY} from "./tin";
import type {TerrainGrid} from "./terrain";

// `unit`: the framework unit of the interval, where the project defines its own framework (see FieldOptions.units).
export interface MaterialInterval { from:number; to:number; material:string; unit?:string }
// Depths in metres below the collar, as in Borehole.
export interface MaterialLog { id:string; x:number; y:number; z:number; depth?:number; intervals:MaterialInterval[] }
export interface FrameworkUnit { id:string; name:string; materials:string[] }
// `unitOf`: the framework unit of each material, for a framework derived from the materials.
export interface MaterialFramework { units:FrameworkUnit[]; unitOf:Map<string,string> }

const usable=(i:MaterialInterval)=>!!i.material&&i.to>i.from;
const median=(v:number[])=>{const s=[...v].sort((a,b)=>a-b);return s.length?s[(s.length-1)>>1]:0};

// The finest framework that no log contradicts. Material A lies above B where some log has A above B, at any distance
// down the log. Materials that lie above one another both ways (in one log or across logs) form a strongly connected
// group of that relation, and become one framework unit; the groups are then ordered so that every log reads them from
// top to bottom, ties by the median depth of their tops. A log can therefore never take a framework unit out of order.
export function materialFramework(logs:readonly MaterialLog[]):MaterialFramework{
  const index=new Map<string,number>(),tops:number[][]=[],metres:number[]=[];
  for(const l of logs)for(const i of l.intervals){
    if(!usable(i))continue;
    let m=index.get(i.material);
    if(m===undefined){m=index.size;index.set(i.material,m);tops.push([]);metres.push(0)}
    tops[m].push(i.from);metres[m]+=i.to-i.from;
  }
  const names=[...index.keys()],n=names.length;
  const below:Array<Set<number>>=names.map(()=>new Set());
  for(const l of logs){
    const seen=new Set<number>();
    for(const i of l.intervals.filter(usable).sort((p,q)=>p.from-q.from||p.to-q.to)){
      const b=index.get(i.material)!;
      for(const a of seen)if(a!==b)below[a].add(b);
      seen.add(b);
    }
  }
  // Tarjan's strongly connected components.
  const order=new Array<number>(n).fill(-1),low=new Array<number>(n).fill(0),onStack=new Array<boolean>(n).fill(false);
  const stack:number[]=[],group=new Array<number>(n).fill(-1);
  let counter=0,groups=0;
  const visit=(v:number)=>{
    order[v]=low[v]=counter++;stack.push(v);onStack[v]=true;
    for(const w of below[v]){
      if(order[w]<0){visit(w);low[v]=Math.min(low[v],low[w])}
      else if(onStack[w])low[v]=Math.min(low[v],order[w]);
    }
    if(low[v]===order[v]){
      let w:number;
      do{w=stack.pop()!;onStack[w]=false;group[w]=groups}while(w!==v);
      groups++;
    }
  };
  for(let v=0;v<n;v++)if(order[v]<0)visit(v);
  const members:number[][]=Array.from({length:groups},()=>[]);
  for(let v=0;v<n;v++)members[group[v]].push(v);
  const after:Array<Set<number>>=members.map(()=>new Set()),before=new Array<number>(groups).fill(0);
  for(let a=0;a<n;a++)for(const b of below[a])if(group[a]!==group[b]&&!after[group[a]].has(group[b])){after[group[a]].add(group[b]);before[group[b]]++}
  const depth=members.map(m=>median(m.flatMap(v=>tops[v])));
  const label=(g:number)=>members[g].map(v=>names[v]).sort((p,q)=>metres[index.get(q)!]-metres[index.get(p)!]||p.localeCompare(q));
  const ready=members.map((_,g)=>g).filter(g=>!before[g]),sequence:number[]=[];
  while(ready.length){
    ready.sort((p,q)=>depth[p]-depth[q]||label(p).join().localeCompare(label(q).join()));
    const g=ready.shift()!;
    sequence.push(g);
    for(const h of after[g])if(!--before[h])ready.push(h);
  }
  const units=sequence.map(g=>{const materials=label(g),name=materials.join(" / ");return {id:name,name,materials}});
  const unitOf=new Map<string,string>();
  for(const u of units)for(const m of u.materials)unitOf.set(m,u.id);
  return {units,unitOf};
}

// The logs as a project of framework units, for the layer-cake kernel: each interval in the framework unit of its
// material (or in the unit it names).
export function frameworkProject(logs:readonly MaterialLog[],units:readonly UnitDef[],unitOf:(i:MaterialInterval)=>string|undefined,
  extra:Partial<GeoProject>={}):GeoProject{
  return {name:"Material framework",...extra,units:units.map(u=>({...u})),
    boreholes:logs.map(l=>({id:l.id,x:l.x,y:l.y,z:l.z,...(l.depth!==undefined?{depth:l.depth}:{}),
      intervals:l.intervals.flatMap(i=>{const u=unitOf(i);return u!==undefined&&i.to>i.from?[{from:i.from,to:i.to,unit:u}]:[]})}))};
}

// Where a log is read for a point of a framework unit elsewhere: at the same elevation ("elevation", for flat-lying
// beds), the same fraction of the unit's thickness ("proportional", conformable to both its top and base) or the same
// depth below the unit's top ("top"). Elevation is the default: in leave-one-out tests on the Rotterdam and Sakae sites
// and five Tochigi projects it predicted the held-out logs best inside the outline of the others
// (scripts/material-field-eval.ts).
export type FieldMode="proportional"|"top"|"elevation";
// `units`: the project's own framework, in stratigraphic order; each interval then names its unit. Without it, the
// framework is derived from the materials (materialFramework). `neighbours`: the nearest logs that vote at a point.
// `margin`, `base` and `terrain` as for the project (the framework then has the ground and footprint of the model).
export interface FieldOptions { units?:UnitDef[]; mode?:FieldMode; power?:number; neighbours?:number; probe?:XY; margin?:number; base?:number; terrain?:TerrainGrid }
interface Band { top:number; base:number; material:string }
// A log's part of one framework unit: the unit's top and base there (elevations), the deepest elevation the log
// describes in it, and its materials from the top down.
interface Segment { top:number; base:number; floor:number; bands:Band[] }
interface FieldLog { id:string; x:number; y:number; segments:Array<Segment|undefined> }
export interface MaterialField { framework:MaterialFramework; model:GeoModel; logs:FieldLog[]; mode:FieldMode; power:number; neighbours:number }

export function buildMaterialField(logs:readonly MaterialLog[],options:FieldOptions={}):MaterialField{
  let framework:MaterialFramework,units:UnitDef[],unitOf:(i:MaterialInterval)=>string|undefined;
  if(options.units){
    const held=new Map<string,Set<string>>();
    for(const l of logs)for(const i of l.intervals)if(i.unit&&i.material){
      if(!held.has(i.unit))held.set(i.unit,new Set());
      held.get(i.unit)!.add(i.material);
    }
    units=options.units;
    framework={units:units.map(u=>({id:u.id,name:u.name,materials:[...(held.get(u.id)??[])].sort()})),unitOf:new Map()};
    unitOf=i=>i.unit;
  }else{
    const derived=materialFramework(logs);
    framework=derived;
    units=derived.units.map(u=>({id:u.id,name:u.name,color:""}));
    unitOf=i=>derived.unitOf.get(i.material);
  }
  const extra:Partial<GeoProject>={...(options.margin!==undefined?{margin:options.margin}:{}),...(options.base!==undefined?{base:options.base}:{}),
    ...(options.terrain?{terrain:options.terrain}:{})};
  const model=buildGeologicalModel(frameworkProject(logs,units,unitOf,extra),options.probe?{probe:options.probe}:{});
  // Each log's descriptions go into the framework units by elevation, as the model has them at the log: at a log, the
  // field returns what the log describes, whatever framework is used.
  const K=model.units.length,byCollar=new Map(logs.map(l=>[`${collarKey(l)}|${l.id}`,l]));
  const fieldLogs=model.boreholes.map((b,i):FieldLog=>{
    const l=byCollar.get(`${collarKey(b)}|${b.id}`),segments:Array<Segment|undefined>=new Array(K).fill(undefined);
    for(const iv of l?.intervals??[]){
      if(!usable(iv))continue;
      for(let k=0;k<K;k++){
        const T=model.horizons[k].z[i],B=model.horizons[k+1].z[i],top=Math.min(T,b.z-iv.from),base=Math.max(B,b.z-iv.to);
        if(!(T-B>1e-9)||!(top-base>1e-9))continue;
        const s=segments[k]??(segments[k]={top:T,base:B,floor:Infinity,bands:[]});
        s.bands.push({top,base,material:iv.material});
        s.floor=Math.min(s.floor,base);
      }
    }
    for(const s of segments)s?.bands.sort((p,q)=>q.top-p.top);
    return {id:b.id,x:b.x,y:b.y,segments};
  });
  return {framework,model,logs:fieldLogs,mode:options.mode??"elevation",power:options.power??2,neighbours:options.neighbours??8};
}

// The material a log describes at elevation z of its segment. Above the first description the first holds, below the
// last the last holds (the last measured material extends to the base of the unit, as in the layer-cake); in a gap
// between descriptions the nearer one holds.
function readSegment(s:Segment,z:number){
  const e=Math.min(s.top,Math.max(Math.max(s.base,s.floor),z));
  let best:Band|undefined,gap=Infinity;
  for(const b of s.bands){
    if(e<=b.top+1e-9&&e>=b.base-1e-9)return b.material;
    const d=e>b.top?e-b.top:b.base-e;
    if(d<gap){gap=d;best=b}
  }
  return best?.material;
}
interface Voter { log:FieldLog; s:Segment; d:number; w:number }
function voters(field:MaterialField,x:number,y:number,k:number):Voter[]{
  const all:Voter[]=[];
  for(const log of field.logs){
    const s=log.segments[k];
    if(s?.bands.length)all.push({log,s,d:Math.hypot(log.x-x,log.y-y),w:0});
  }
  all.sort((p,q)=>p.d-q.d);
  // At a log, that log alone: its own descriptions are the data.
  if(all.length&&all[0].d<1e-6)return [{...all[0],w:1}];
  return all.slice(0,field.neighbours).map(v=>({...v,w:1/v.d**field.power}));
}
function vote(field:MaterialField,vs:Voter[],T:number,B:number,z:number){
  const votes=new Map<string,number>(),first:string[]=[],t=T-B>1e-9?(T-z)/(T-B):0;
  let total=0;
  for(const v of vs){
    const zi=field.mode==="elevation"?z:field.mode==="top"?v.s.top-(T-z):v.s.top-t*(v.s.top-v.s.base);
    const m=readSegment(v.s,zi);
    if(m===undefined)continue;
    if(!votes.has(m))first.push(m);
    votes.set(m,(votes.get(m)??0)+v.w);total+=v.w;
  }
  // The largest weight wins; an exact tie goes to the material the nearest of the tied voters gave.
  let material:string|undefined,best=-Infinity;
  for(const m of first){const w=votes.get(m)!;if(w>best+1e-12){best=w;material=m}}
  return material===undefined?undefined:{material,share:total?best/total:0};
}

// The material at a point: its framework unit (by index in field.model.units), the material voted there and the share
// of the vote it won. Null outside the model, above the ground or below the base.
export function materialAt(field:MaterialField,x:number,y:number,z:number):{unit:number;material:string;share:number}|null{
  const h=sampleModel(field.model,x,y);
  if(!h)return null;
  for(let k=0;k+1<h.length;k++){
    if(!(h[k]-h[k+1]>1e-9)||z>h[k]+1e-9||z<h[k+1]-1e-9)continue;
    const r=vote(field,voters(field,x,y,k),h[k],h[k+1],z);
    return r?{unit:k,...r}:null;
  }
  return null;
}

// The column of materials at (x, y), from the ground down to the base, sampled every `step` metres and joined where the
// material and the framework unit stay the same. `share`: the mean share of the vote the material won in the band (1 at
// a log, lower where the logs around disagree).
export interface MaterialBand { top:number; base:number; unit:number; material:string; share:number }
export function materialColumn(field:MaterialField,x:number,y:number,step=0.05):MaterialBand[]{
  const h=sampleModel(field.model,x,y),bands:MaterialBand[]=[];
  if(!h)return bands;
  let shares=0,count=0;
  for(let k=0;k+1<h.length;k++){
    const T=h[k],B=h[k+1];
    if(!(T-B>1e-9))continue;
    const vs=voters(field,x,y,k),n=Math.max(1,Math.ceil((T-B)/step-1e-9));
    for(let j=0;j<n;j++){
      const top=T-j*(T-B)/n,base=T-(j+1)*(T-B)/n,r=vote(field,vs,T,B,(top+base)/2);
      if(!r)continue;
      const last=bands[bands.length-1];
      if(last&&last.unit===k&&last.material===r.material&&Math.abs(last.base-top)<1e-9){last.base=base;shares+=r.share;count++;last.share=shares/count}
      else{shares=r.share;count=1;bands.push({top,base,unit:k,material:r.material,share:r.share})}
    }
  }
  return bands;
}

// The logged materials of a model's boreholes as a field, for the views. An interval's material is the material group of
// its unit (UnitDef.materialId, which correlated beds keep), else the unit itself; its colour is that unit's. Built once
// per model; null where no borehole has a logged interval.
const modelFields=new WeakMap<GeoModel,{field:MaterialField;colors:Map<string,string>}|null>();
export function modelMaterials(model:GeoModel){
  if(modelFields.has(model))return modelFields.get(model)!;
  const units=model.project.units,materialOf=new Map(units.map(u=>[u.id,u.materialId??u.id])),colors=new Map<string,string>();
  for(const u of units){const m=u.materialId??u.id;if(!colors.has(m)||u.id===m)colors.set(m,u.color)}
  const logs:MaterialLog[]=model.boreholes.map(b=>({id:b.id,x:b.x,y:b.y,z:b.z,...(b.depth!==undefined?{depth:b.depth}:{}),
    intervals:b.intervals.map(i=>({from:i.from,to:i.to,material:materialOf.get(i.unit)??""}))}));
  const p=model.project,result=logs.some(l=>l.intervals.some(usable))?{field:buildMaterialField(logs,{base:model.base,
    ...(p.margin!==undefined?{margin:p.margin}:{}),...(p.terrain?{terrain:p.terrain}:{})}),colors}:null;
  modelFields.set(model,result);
  return result;
}
