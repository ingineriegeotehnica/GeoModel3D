import {columnHeadings} from "./columnHeadings";
import {descriptionPanel} from "./descriptionPanel";
import {japaneseLithologyRules,lithologyRules,rulePattern} from "../rules";
import {isDrillingSchedule} from "./drillingSchedule";
import {columns,hasFeetDepth,isDovInterpretationPage,num,RANGE,readColumns,type ColumnBand,type ColumnMapping,type PageLines,type TextLine} from "./reconstruct";
import {isVertical,xAt} from "./ruling";

export interface QwenColumnCandidate {
  id:number; headings:string[]; examples:string[]; band:ColumnBand; canDepth:boolean; canMaterial:boolean;
}
const owners=new WeakMap<QwenColumnCandidate[],PageLines>();
const maximum=8;
const metric=/(?:^|[^\p{L}])(?:m|metres?|meters?|mbgl)(?!\p{L})/iu;
const otherUnits=/\b(?:ft|feet|foot|cm|mm|km|inches|yards?|bar|kpa|mpa|psi|lugeons?)\b|%|\b(?:m|l)\s*\//i;
const testField=/\b(?:permeab\w*|hydraulic|conductivity|sampling|sample|pressure|lugeon|packer|test|spt|rqd|recovery|elevation|thickness|groundwater|water|blows?|joint|chainage|distance|length|resistance|moisture|strength)\b/i;
const geologicTitle=/\blitholog\w*\b|\b(?:geolog\w*|stratum|strata|soil|rock|material)\s+(?:name|type|descriptions?|profile)\b|\bdescription of (?:materials?|strata|soil|rock)\b|土質区分|地質記事/iu;
const materialPatterns=[...lithologyRules,...japaneseLithologyRules].map(r=>rulePattern(r.match));
const knownMaterial=(text:string)=>materialPatterns.some(re=>re.test(text));
const substantive=(text:string)=>/\p{L}{2}/u.test(text)&&!/^(?:nil|none|n\/?a|unknown|not recorded)$/i.test(text.trim());
const unique=(s:string[])=>[...new Set(s)];
const order=(a:TextLine,b:TextLine)=>a.cy-b.cy||a.x0-b.x0;
const bounds=(lines:TextLine[]):ColumnBand=>({x0:Math.min(...lines.map(l=>l.x0)),x1:Math.max(...lines.map(l=>l.x1))});
const height=(l:TextLine)=>Math.max(1,l.y1-l.y0);

// Prefer the ruled header cell, including a parent spanning several child columns.
// In an unruled table a printed heading must overlap the actual column's footprint.
function headerLines(page:PageLines,band:ColumnBand,first:TextLine,limit:number){
  const walls=(page.rules??[]).filter(isVertical),x=(band.x0+band.x1)/2;
  return page.lines.filter(l=>{
    if(l.cy>=first.y0||first.y0-l.y1>limit||!/[\p{L}%]/u.test(l.text)||l.text.length>120)return false;
    const xs=walls.filter(r=>r.y0<=l.cy&&r.y1>=l.cy).map(r=>xAt(r,l.cy));
    const left=Math.max(-Infinity,...xs.filter(v=>v<=l.cx)),right=Math.min(Infinity,...xs.filter(v=>v>=l.cx));
    if(right-left<0.7*page.width&&l.x0>=left-2&&l.x1<=right+2)return x>=left&&x<=right;
    return l.x0<band.x1&&l.x1>band.x0&&l.x1-l.x0<0.65*page.width;
  }).sort(order);
}
const examples=(values:string[])=>{
  const v=unique(values.map(s=>s.trim()).filter(Boolean));
  return (v.length<=3?v:[v[0],v[Math.floor(v.length/2)],v[v.length-1]]).map(s=>s.slice(0,140));
};
function numberCell(l:TextLine){
  const s=l.text.trim(),r=RANGE.exec(s);
  if(r)return {from:Number(r[1].replace(",",".")),to:Number(r[2].replace(",","."))};
  const to=num(s);
  return Number.isFinite(to)?{from:undefined,to}:undefined;
}
function increasing(lines:TextLine[]){
  let previous:number|undefined;
  for(const line of lines){
    const v=numberCell(line);
    if(!v||v.to<0||v.to>500||previous!==undefined&&v.to<=previous||
       v.from!==undefined&&(v.from>=v.to||previous!==undefined&&Math.abs(v.from-previous)>0.005))return false;
    previous=v.to;
  }
  return lines.length>=3;
}

function tableCandidates(page:PageLines){
  const lines=page.lines;
  if(hasFeetDepth(lines)||isDrillingSchedule(lines)||isDovInterpretationPage(lines.map(l=>l.text))||
     descriptionPanel(lines,page.rules??[]))return [];
  const roles=columnHeadings(lines,page.rules);
  const numeric=columns(lines.filter(l=>numberCell(l)!==undefined),page.rules).filter(c=>c.els.length>=3);
  if(!numeric.length||numeric.length>=maximum)return [];
  const rows=numeric.flatMap(c=>c.els);
  const words=lines.filter(l=>/\p{L}{2}/u.test(l.text)&&!numberCell(l)&&
    rows.some(r=>Math.abs(r.cy-l.cy)<=0.65*Math.max(height(r),height(l))));
  const materials=columns(words,page.rules).filter(c=>c.els.length>=2);
  const groups=[...numeric.map(c=>({...c,numeric:true})),...materials.map(c=>({...c,numeric:false}))].sort((a,b)=>a.x0-b.x0);
  if(groups.length>maximum)return [];
  return groups.map((g,id)=>{
    const body=g.els.sort(order),band=bounds(body),first=body[0];
    const hs=headerLines(page,band,first,10*height(first)),headings=unique(hs.map(l=>l.text.trim()));
    const disallowed=headings.some(s=>testField.test(s)||otherUnits.test(s))||
      body.some(l=>["measurement","elevation"].includes(roles.above(l)?.role??""));
    const metre=headings.some(s=>metric.test(s))||body.every(l=>RANGE.test(l.text.trim())&&/m\.?\s*$/i.test(l.text));
    const canDepth=g.numeric&&!disallowed&&metre&&increasing(body)&&body.every(l=>roles.permitted(l));
    const canMaterial=!g.numeric&&!disallowed&&headings.length>0&&body.every(l=>substantive(l.text))&&
      (headings.some(s=>geologicTitle.test(s))||body.filter(l=>knownMaterial(l.text)).length>=2);
    return {id,headings,examples:examples(body.map(l=>l.text)),band,canDepth,canMaterial};
  });
}

export function qwenColumnCandidates(page:PageLines):QwenColumnCandidate[]{
  const candidates=tableCandidates(page);
  owners.set(candidates,page);
  return candidates;
}

// The model returns only two identifiers. Rebuild their readings from this page's
// original boxes and validate every resulting interval against the material rows.
export function validateQwenColumns(page:PageLines,candidates:QwenColumnCandidate[],choice:{depth:number;material:number}):ColumnMapping|null{
  if(owners.get(candidates)!==page||!Number.isInteger(choice.depth)||!Number.isInteger(choice.material)||choice.depth===choice.material)return null;
  const evidence=tableCandidates(page),depth=evidence[choice.depth],material=evidence[choice.material];
  if(!depth?.canDepth||!material?.canMaterial||depth.band.x1>=material.band.x0&&material.band.x1>=depth.band.x0)return null;
  const mapping={width:page.width,depth:depth.band,text:material.band};
  const rows=page.lines.filter(l=>l.cx>=depth.band.x0&&l.cx<=depth.band.x1&&numberCell(l)).sort(order);
  const named=material.headings.some(s=>geologicTitle.test(s));
  const materialRow=(l:TextLine)=>l.cx>=material.band.x0&&l.cx<=material.band.x1&&substantive(l.text)&&(named||knownMaterial(l.text));
  if(!increasing(rows)||rows.some(r=>!page.lines.some(l=>materialRow(l)&&Math.abs(l.cy-r.cy)<=0.65*height(r))))return null;
  const log=readColumns(page.lines,mapping,"mapped");
  if(!log||log.layers.length<2||log.layers.some(l=>!l.src.some(materialRow)))return null;
  return mapping;
}

// Audit an already resolved graphic log against its printed labels. These
// candidates never belong to a table mapping and cannot replace the panel.
export function panelQwenColumns(page:PageLines):{candidates:QwenColumnCandidate[];depth:number;material:number}|undefined{
  const panel=descriptionPanel(page.lines,page.rules??[]);
  if(!panel)return;
  const notes=panel.entries.filter(e=>e.text&&e.line),contacts=panel.entries.filter(e=>e.base!==undefined&&e.line&&
    !/\b(?:completed|completted|terminated|ended)\b/i.test(e.line.text));
  if(!notes.length||!contacts.length)return;
  const heading=panel.heading,axis=panel.axis;
  const candidates:QwenColumnCandidate[]=[];
  const add=(band:ColumnBand,headings:string[],samples:string[],canDepth=false,canMaterial=false)=>{
    candidates.push({id:candidates.length,band,headings:unique(headings),examples:examples(samples),canDepth,canMaterial});
  };
  // Include the test columns as printed, with parent headings and units. Cap the
  // audit at six such columns, reserving two positions for the observed geology.
  const groupLabels=page.lines.filter(l=>Math.abs(l.cy-heading.cy)<=0.6*height(heading));
  const bottomMarks=page.lines.filter(l=>l.text.trim()===String(panel.last)&&l.cy>axis.y1&&
    Math.abs(l.cx-axis.cx)<=Math.max(l.x1-l.x0,axis.x1-axis.x0));
  const bodyBottom=Math.max(...bottomMarks.map(l=>l.y1));
  const subheads=page.lines.filter(l=>l.y0>=heading.y1&&l.cy<=axis.y1&&l.cx>axis.cx&&l.cx<panel.rightAxis.cx);
  const leaves=subheads.filter(l=>/^(?:from\b|to\b|depth\b|pressure\b|water loss\b|coefficient\b|lugeon\b|n['’ -]?\s*val)/i.test(l.text.trim()));
  const priority=(l:TextLine,parent:TextLine)=>{
    if(/\b(?:hydraulic|permeability|packer)\b/i.test(parent.text)){
      if(/^(?:from|to)\b/i.test(l.text))return 0;
      if(/^(?:water loss|coefficient)\b/i.test(l.text))return 1;
      return 3;
    }
    return /^depth\b/i.test(l.text)?2:4;
  };
  const ranked=leaves.map(line=>({line,parent:groupLabels.reduce((a,b)=>Math.abs(a.cx-line.cx)<Math.abs(b.cx-line.cx)?a:b)}))
    .filter(({line,parent})=>testField.test(parent.text)||testField.test(line.text))
    .sort((a,b)=>priority(a.line,a.parent)-priority(b.line,b.parent)||a.line.cx-b.line.cx);
  for(const {line:l,parent} of ranked){
    const nested=page.lines.filter(h=>h.y0>=parent.y1&&h.y1<=l.y0&&/^depth\b/i.test(h.text)&&
      Math.abs(h.cx-l.cx)<2.5*Math.max(h.x1-h.x0,height(heading))).map(h=>h.text);
    // A vertical water-loss label can have its rate unit in the next narrow
    // cell, with the actual readings directly below the unit.
    const unit=/^water loss\b/i.test(l.text)?subheads.filter(s=>s.cx>l.cx&&s.cx-l.cx<=3*height(heading)&&
      /(?:litres?|liters?|\bl\b).*\/.*(?:time|min|sec|s\b)/i.test(s.text)).sort((a,b)=>a.cx-b.cx)[0]:undefined;
    const cell=unit??l,labels=unique([parent.text,...nested,l.text,...(unit?[unit.text]:[])]);
    if(candidates.some(c=>c.headings.join("\n")===labels.join("\n")))continue;
    const samples=page.lines.filter(v=>v.y0>axis.y1&&v.cy<=bodyBottom&&Math.abs(v.cx-cell.cx)<=Math.max(height(heading),cell.x1-cell.x0)/2&&
      /^(?:\d|nil\b)/i.test(v.text.trim())).sort(order);
    if(!samples.length)continue;
    const readings=samples.map(v=>{
      if(!/[*×x]\s*10$/i.test(v.text.trim()))return v.text;
      const exponent=page.lines.find(s=>/^[−-]\d{1,2}$/.test(s.text)&&s.x0>=v.x1-2&&s.x0-v.x1<height(v)&&
        s.cy<=v.cy&&s.cy>=v.y0-height(v));
      return exponent?v.text+" "+exponent.text:"";
    }).filter(Boolean);
    if(!readings.length)continue;
    add({x0:Math.min(l.x0,cell.x0),x1:Math.max(l.x1,cell.x1)},labels,readings);
    if(candidates.length===maximum-2)break;
  }
  const depth=candidates.length;
  add(bounds(contacts.map(e=>e.line!)),[axis.text,heading.text],contacts.map(e=>e.line!.text),true);
  const material=candidates.length;
  const names=notes.map(e=>e.text!).filter(knownMaterial);
  add(bounds(notes.map(e=>e.line!)),[heading.text],names.length?names:notes.map(e=>e.text!),false,true);
  return {candidates,depth,material};
}
