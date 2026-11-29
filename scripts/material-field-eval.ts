// Leave-one-out comparison of two ways to model logged materials (see src/materialField.ts):
//
//   layer-cake  the PDF import's model today: one unit per material name, in the order inferred from the logs;
//   field       the logged materials inside a framework (derived from the materials, or the site's own units), read
//               at the same "elevation", "proportional" place or "top" depth (FieldMode);
//   nearest     a baseline: the nearest log, read at the same elevation.
//
// Each collar in turn is held out: the material order, the framework and the model come from the other logs only. Its
// logged metres are then scored in elevation, as src/validation.ts scores them: a metre counts where the material
// predicted there is the material logged. "aligned" scores the same log hung from the predicted ground instead of its
// surveyed collar, which separates the material prediction from the error in ground level. "fit" is the share of the
// logged metres a model built from all logs keeps in their logged material at their own boreholes.
//
// Built-in sites: Maasvlakte 2, Rotterdam (BRO) and Sakae, Yokohama (KuniJiban), with each description named as the PDF
// import names it (unitFor). Other sites: annotation files in the schema of bench/schema/annotation.schema.json, each
// a project; layers are named by their `principal` material. No data are stored here.
//
//   node_modules/.bin/esbuild scripts/material-field-eval.ts --bundle --platform=node --format=esm --packages=external \
//     --loader:.json=json --outfile=.cache/material-field-eval.mjs
//   node .cache/material-field-eval.mjs [--out results.json] [--only rotterdam,sakae] [annotation.json ...]
import {readFileSync,writeFileSync} from "node:fs";
import {basename} from "node:path";
import {rotterdamProject,sakaeProject} from "../src/geology";
import {inferUnitOrder} from "../src/io";
import {unitFor} from "../src/docread/draft";
import {applyUnitRules} from "../src/rules";
import {buildGeologicalModel,boreholeContacts,collarKey,sampleModel} from "../src/model";
import {convexHull} from "../src/terrain";
import type {XY} from "../src/tin";
import type {Borehole,GeoProject,UnitDef} from "../src/schema";
import {buildMaterialField,materialColumn,type FieldMode,type MaterialLog} from "../src/materialField";

interface Dataset { name:string; group:string; source:string; logs:MaterialLog[]; units?:UnitDef[]; dropped:number }
type Band={top:number;base:number;material:string};
const STEP=0.05,ALL_MODES:FieldMode[]=["proportional","top","elevation"];

const args=process.argv.slice(2),flag=(f:string)=>{const i=args.indexOf(f);if(i<0)return undefined;const v=args[i+1];args.splice(i,2);return v};
const outFile=flag("--out"),only=flag("--only")?.split(",");
// Sensitivity runs: the field's inverse-distance power and number of voting logs (defaults as in materialField.ts).
const power=Number(flag("--power")??2),neighbours=Number(flag("--neighbours")??8);
const MODES=(flag("--modes")?.split(",")??ALL_MODES).filter((m):m is FieldMode=>(ALL_MODES as string[]).includes(m));

// One log per collar, as the model admits them (src/model.ts): the first.
function distinct(logs:MaterialLog[]){
  const seen=new Set<string>(),kept:MaterialLog[]=[];
  for(const l of logs){const k=collarKey(l);if(!seen.has(k)){seen.add(k);kept.push(l)}}
  return {kept,dropped:logs.length-kept.length};
}
function fromProject(p:GeoProject,group:string,source:string):Dataset{
  const holes=p.rules?.length?applyUnitRules(p.boreholes,p.rules,p.units).boreholes:p.boreholes;
  const logs=holes.filter(b=>[b.x,b.y,b.z].every(Number.isFinite)).map(b=>({id:b.id,x:b.x,y:b.y,z:b.z,...(b.depth!==undefined?{depth:b.depth}:{}),
    intervals:b.intervals.map(i=>({from:i.from,to:i.to,material:unitFor(i.name??""),unit:i.unit}))}));
  const {kept,dropped}=distinct(logs);
  return {name:p.name,group,source,logs:kept,units:p.units,dropped};
}
// Positions in degrees, as the annotations give them, in metres on a local plane: ample for a site of a few kilometres.
function fromAnnotation(file:string):Dataset{
  const a=JSON.parse(readFileSync(file,"utf8"));
  const holes=(a.boreholes as any[]).filter(b=>Number.isFinite(b.position?.lat)&&Number.isFinite(b.position?.lon)&&Number.isFinite(b.ground_elevation?.value));
  const lat0=holes.reduce((s,b)=>s+b.position.lat,0)/holes.length,lon0=holes.reduce((s,b)=>s+b.position.lon,0)/holes.length;
  const R=6371008.8,rad=Math.PI/180;
  const logs=holes.map(b=>({id:String(b.id),x:R*Math.cos(lat0*rad)*(b.position.lon-lon0)*rad,y:R*(b.position.lat-lat0)*rad,z:b.ground_elevation.value,
    ...(Number.isFinite(b.final_depth?.value)?{depth:b.final_depth.value}:{}),
    intervals:(b.layers as any[]).filter(l=>Number.isFinite(l.top)&&Number.isFinite(l.base)).map(l=>({from:l.top,to:l.base,material:String(l.principal??"")}))}));
  const {kept,dropped}=distinct(logs);
  return {name:String(a.report_id??basename(file)),group:"annotations",source:basename(file),logs:kept,dropped};
}

function inside(poly:XY[],p:XY){
  let r=false;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)r=!r}
  return r;
}
function distanceTo(poly:XY[],p:XY){
  let d=Infinity;
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],dx=b.x-a.x,dy=b.y-a.y,l2=dx*dx+dy*dy,t=l2?Math.min(1,Math.max(0,((p.x-a.x)*dx+(p.y-a.y)*dy)/l2)):0;
    d=Math.min(d,Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy));
  }
  return d;
}
const asBoreholes=(logs:MaterialLog[]):Borehole[]=>logs.map(l=>({id:l.id,x:l.x,y:l.y,z:l.z,...(l.depth!==undefined?{depth:l.depth}:{}),
  intervals:l.intervals.filter(i=>i.material&&i.to>i.from).map(i=>({from:i.from,to:i.to,unit:i.material}))}));
function layerCake(logs:MaterialLog[],margin:number|undefined,probe?:XY){
  const boreholes=asBoreholes(logs),units=inferUnitOrder(boreholes).order.map(u=>({id:u,name:u,color:""}));
  return buildGeologicalModel({name:"layer-cake",units,boreholes,...(margin!==undefined?{margin}:{})},probe?{probe}:{});
}
const materialAt=(bands:Band[],z:number)=>bands.find(b=>z<=b.top+1e-9&&z>=b.base-1e-9)?.material;
// The nearest log at the same elevation: its first description above its top, its last below its end.
function nearestBands(logs:MaterialLog[],p:XY):Band[]{
  const n=[...logs].sort((a,b)=>Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y))[0];
  const bands=n.intervals.filter(i=>i.material&&i.to>i.from).sort((a,b)=>a.from-b.from).map(i=>({top:n.z-i.from,base:n.z-i.to,material:i.material}));
  if(bands.length){bands[0].top=Infinity;bands[bands.length-1].base=-Infinity}
  return bands;
}

interface Score { logged:number; right:number; alignedRight:number }
const zero=():Score=>({logged:0,right:0,alignedRight:0});
function score(log:MaterialLog,predict:(z:number)=>string|undefined,ground:number,base:number):Score{
  const s=zero();
  for(const i of log.intervals){
    if(!i.material||!(i.to>i.from))continue;
    const n=Math.max(1,Math.round((i.to-i.from)/STEP)),dz=(i.to-i.from)/n;
    for(let j=0;j<n;j++){
      const d=i.from+(j+0.5)*dz;
      s.logged+=dz;
      // Outside the model (above its ground, below its base) nothing is predicted.
      const at=(z:number)=>z<=ground+1e-9&&z>=base-1e-9?predict(z):undefined;
      if(at(log.z-d)===i.material)s.right+=dz;
      if(at(ground-d)===i.material)s.alignedRight+=dz;
    }
  }
  return s;
}

type Method="layer-cake"|`field ${FieldMode}`|"field elevation, site units"|"nearest";
const METHODS:Method[]=["layer-cake",...ALL_MODES.map(m=>`field ${m}` as Method),"field elevation, site units","nearest"];
interface Holdout { id:string; outside:boolean; distance:number; groundError:number; scores:Partial<Record<Method,Score>> }

function evaluate(ds:Dataset){
  const holdouts:Holdout[]=[];
  for(const c of ds.logs){
    const others=ds.logs.filter(l=>l!==c);
    if(others.length<2)continue;
    const hull=convexHull(others.map(o=>({x:o.x,y:o.y})));
    const distance=hull.length>2&&inside(hull,c)?0:distanceTo(hull,c),outside=distance>1e-6;
    let margin:number|undefined,cake,h:number[]|null=null;
    for(let attempt=0;attempt<4&&!h;attempt++){
      if(outside)margin=(1.2*distance+1)*2**attempt;
      cake=layerCake(others,margin,{x:c.x,y:c.y});
      h=sampleModel(cake,c.x,c.y);
      if(!outside)break;
    }
    if(!h||!cake)continue;
    const ground=h[0],base=h[h.length-1],scores:Holdout["scores"]={};
    const cakeBands:Band[]=cake.units.map((u,j)=>({top:h![j],base:h![j+1],material:u.id}));
    scores["layer-cake"]=score(c,z=>materialAt(cakeBands,z),ground,base);
    for(const mode of MODES){
      const field=buildMaterialField(others,{mode,power,neighbours,probe:{x:c.x,y:c.y},...(margin!==undefined?{margin}:{})});
      const bands=materialColumn(field,c.x,c.y,STEP);
      scores[`field ${mode}`]=score(c,z=>materialAt(bands,z),ground,base);
    }
    if(ds.units){
      const field=buildMaterialField(others,{units:ds.units,mode:"elevation",power,neighbours,probe:{x:c.x,y:c.y},...(margin!==undefined?{margin}:{})});
      scores["field elevation, site units"]=score(c,z=>materialAt(materialColumn(field,c.x,c.y,STEP),z),ground,base);
    }
    const near=nearestBands(others,c);
    scores.nearest=score(c,z=>materialAt(near,z),ground,base);
    holdouts.push({id:c.id,outside,distance,groundError:ground-c.z,scores});
  }
  // The fit at the logs, with every log in the model.
  const all=layerCake(ds.logs,undefined),fit:Partial<Record<Method,{logged:number;kept:number}>>={};
  {
    let logged=0,kept=0;
    for(const b of all.boreholes){
      const c=boreholeContacts(b,all.units);
      for(const i of b.intervals){
        const mid=(i.from+i.to)/2;let k=-1;
        for(let u=0;u<all.units.length;u++)if(c.depth[u]!==null&&c.depth[u]!<=mid+1e-9)k=u;
        logged+=i.to-i.from;if(k>=0&&all.units[k].id===i.unit)kept+=i.to-i.from;
      }
    }
    fit["layer-cake"]={logged,kept};
    for(const mode of MODES){
      const field=buildMaterialField(ds.logs,{mode,power,neighbours});
      let fl=0,fk=0;
      for(const l of ds.logs){
        const bands=materialColumn(field,l.x,l.y,0.01),s=score(l,z=>materialAt(bands,z),Infinity,-Infinity);
        fl+=s.logged;fk+=s.right;
      }
      fit[`field ${mode}`]={logged:fl,kept:fk};
    }
  }
  return {holdouts,fit,frameworkUnits:buildMaterialField(ds.logs).framework.units.map(u=>u.name),layerCakeUnits:all.units.map(u=>u.id)};
}

function total(holdouts:Holdout[],method:Method,where:(h:Holdout)=>boolean){
  const s=zero();let n=0;
  for(const h of holdouts.filter(where)){const q=h.scores[method];if(!q)continue;n++;s.logged+=q.logged;s.right+=q.right;s.alignedRight+=q.alignedRight}
  return {n,logged:s.logged,share:s.logged?s.right/s.logged:NaN,aligned:s.logged?s.alignedRight/s.logged:NaN};
}

const datasets:Dataset[]=[];
if(!only||only.includes("rotterdam"))datasets.push(fromProject(rotterdamProject,"Rotterdam","BRO, CC0 (src/data/rotterdam-site.json)"));
if(!only||only.includes("sakae"))datasets.push(fromProject(sakaeProject,"Sakae","KuniJiban (src/data/sakae-site.json)"));
for(const f of args)datasets.push(fromAnnotation(f));
const results=datasets.map(ds=>{const r=evaluate(ds);return {...ds,logs:undefined,boreholes:ds.logs.length,...r}});
const groups=[...new Set(results.map(r=>r.group))];
const pct=(v:number)=>Number.isFinite(v)?`${(100*v).toFixed(1)} %`:"–";
console.log("| Sites | Method | Fit at the logs | Held out, inside (elevation / aligned) | Held out, outside (elevation / aligned) |");
console.log("|---|---|---:|---:|---:|");
const summary=groups.map(g=>{
  const rs=results.filter(r=>r.group===g),hs=rs.flatMap(r=>r.holdouts);
  const rows=METHODS.filter(m=>hs.some(h=>h.scores[m])).map(m=>{
    const fits=rs.map(r=>r.fit[m]).filter((v):v is {logged:number;kept:number}=>!!v);
    const fit=fits.length?fits.reduce((t,v)=>t+v.kept,0)/fits.reduce((t,v)=>t+v.logged,0):NaN;
    const a=total(hs,m,h=>!h.outside),b=total(hs,m,h=>h.outside);
    console.log(`| ${g} (${rs.reduce((s,r)=>s+r.boreholes,0)} logs) | ${m} | ${pct(fit)} | ${pct(a.share)} / ${pct(a.aligned)} (n=${a.n}) | ${pct(b.share)} / ${pct(b.aligned)} (n=${b.n}) |`);
    return {method:m,fit,inside:a,outside:b};
  });
  return {group:g,sites:rs.map(r=>r.name),rows};
});
if(outFile)writeFileSync(outFile,JSON.stringify({step:STEP,summary,sites:results},null,1)+"\n");
