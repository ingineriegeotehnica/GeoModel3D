import type {ReadLayer,TextLine} from "./reconstruct";
import {isVertical,type Rule,xAt,yAt} from "./ruling";

// Some drawn logs print the lithological contacts at the right margin of a ruled
// description column. Other panels on the same sheet have their own test depths.
// Locate the description cell between the two copies of the borehole depth axis.
type Entry={line?:TextLine;text?:string;base?:number;why?:string};
export interface DescriptionPanel { first:number;last:number;step:number;entries:Entry[];completed:boolean;heading:TextLine;axis:TextLine;rightAxis:TextLine }
const axis=/^depth\s*\(\s*m\s*\)$/i;
const material=/^(?:(?:general|geological|material|soil|rock|litholog(?:ic|ical))\s+description|description (?:of|and) (?:strata|materials?|soils?|rocks?)|lithology)$/i;
const completion=/^(?:bore\s*hole|hole|boring)\s+(?:complet{1,2}ed|terminated|ended)\s+at\s+(\d+(?:[.,]\d+)?)\s*m\b/i;
const value=(s:string)=>Number(s.replace(",","."));

export function descriptionPanel(lines:TextLine[],rules:Rule[]):DescriptionPanel|undefined{
  const headings=lines.filter(l=>material.test(l.text.trim()));
  if(headings.length!==1)return;
  const heading=headings[0],axes=lines.filter(l=>axis.test(l.text.trim())).sort((a,b)=>a.cx-b.cx);
  const left=axes[0],right=axes.at(-1);
  if(!left||!right||left.cx>=heading.x0||right.cx<=heading.x1)return;
  const axisTicks=(axis:TextLine)=>lines.filter(l=>/^\d+$/.test(l.text.trim())&&l.cy>axis.y1&&
    Math.abs(l.cx-axis.cx)<=Math.max(l.x1-l.x0,axis.x1-axis.x0)).sort((a,b)=>a.cy-b.cy);
  const rightTicks=axisTicks(right);
  const ticks=axisTicks(left).filter(l=>rightTicks.some(r=>r.text.trim()===l.text.trim()&&Math.abs(r.cy-l.cy)<=l.y1-l.y0));
  if(ticks.length<3)return;
  const first=value(ticks[0].text),last=value(ticks.at(-1)!.text);
  const increments=ticks.slice(1).map((t,i)=>value(t.text)-value(ticks[i].text)),step=Math.min(...increments);
  if(step<=0)return;
  const spacing=(ticks.at(-1)!.cy-ticks[0].cy)/(last-first);
  // Printed forms can change scale partway down the sheet. Interpolate only
  // between neighbouring marks, using the tick stroke where it was extracted.
  const marks=ticks.map(t=>{
    const ys=rules.filter(r=>!isVertical(r)&&r.x0<=t.cx&&r.x1>=t.cx)
      .map(r=>yAt(r,t.cx)).filter(v=>Math.abs(v-t.cy)<=t.y1-t.y0);
    ys.sort((a,b)=>Math.abs(a-t.cy)-Math.abs(b-t.cy));
    return {y:ys[0]??t.cy,depth:value(t.text)};
  });
  function depthAt(y:number){
    const i=marks.findIndex(m=>m.y>=y);
    const k=i<0?marks.length-2:Math.max(0,i-1),a=marks[k],b=marks[k+1];
    return a.depth+(y-a.y)*(b.depth-a.depth)/(b.y-a.y);
  }
  const y=ticks[0].cy,vertical=rules.filter(r=>isVertical(r)&&r.y0<y&&r.y1>y&&r.y1-r.y0>spacing*step);
  const x0=Math.max(...vertical.map(r=>xAt(r,y)).filter(x=>x<=heading.cx));
  const x1=Math.min(...vertical.map(r=>xAt(r,y)).filter(x=>x>=heading.cx));
  if(!Number.isFinite(x0+x1)||x0>heading.x0||x1<heading.x1)return;
  const w=x1-x0,top=Math.max(left.y1,right.y1),bottom=ticks.at(-1)!.cy+spacing*step;
  const end=lines.find(l=>l.cy>top&&l.cy<bottom&&completion.test(l.text.trim()));
  const body=lines.filter(l=>l.cy>top&&l.cy<Math.min(bottom,end?.cy??Infinity)&&l!==end&&l.cx>x0&&
    (l.cx<x1||l.x0<x1&&/^\d+(?:[.,]\d+)?\s*m?$/i.test(l.text.trim())));
  const crossbars=rules.filter(r=>!isVertical(r)&&r.x0<=x0+0.04*w&&r.x1>=x1-0.04*w);
  const separators=crossbars.map(r=>yAt(r,heading.cx)).filter(v=>v>top&&v<bottom);
  const notes:Array<{y:number;entry:Entry}>=[],contacts:Array<{y:number;entry:Entry}>=[];
  for(const line of body){
    const s=line.text.trim(),height=line.y1-line.y0;
    // A wrapped note may end with a depth. A contact is a standalone number at
    // the margin, or a number merged onto a text line just above its ruling.
    const match=/(\d+(?:[.,]\d+)?)\s*m?\s*$/i.exec(s);
    const rule=separators.filter(v=>v>=line.cy-0.15*height&&v-line.y1<height).sort((a,b)=>a-b)[0];
    let text=s;
    const prefix=match?s.slice(0,match.index).trim():"";
    const merged=match&&rule!==undefined&&/[.,]/.test(match[1])&&!/(?:[-–—=]|\b(?:at|from|to))$/i.test(prefix);
    const atMargin=line.x1>=x1-(rule===undefined?0.10:0.20)*w&&
      (line.x1<=x1+0.06*w||!prefix&&rule!==undefined&&line.x0<x1);
    if(match&&atMargin&&(!prefix||merged)){
      const base=value(match[1]),at=depthAt(line.cy);
      if(Math.abs(base-at)<=1.5*step){
        contacts.push({y:rule??line.y1,entry:{line,base}});
        text=prefix.replace(/\/$/,"").trim();
      }
    }
    if(/\p{L}/u.test(text))notes.push({y:line.cy,entry:{text,line}});
  }
  if(end){
    const base=value(completion.exec(end.text.trim())![1]);
    if(!contacts.some(c=>Math.abs(c.entry.base!-base)<0.005)&&Math.abs(base-depthAt(end.cy))<=1.5*step)
      contacts.push({y:end.cy,entry:{base,line:end}});
  }
  // Some contacts are only drawn. Interpolate only an interior divider with
  // material on both sides and keep the estimate visible in review. A page
  // frame, including the bottom of an unused printed ruler, gives no contact.
  const dividers=[...new Set(separators)].sort((a,b)=>a-b);
  // A boxed note about a joint or a broken interval can sit inside a single
  // material. Its two lines stop at the cell wall and enclose their own depth
  // range. Neither line establishes a lithological contact.
  const noteBorders=new Set<number>();
  const stopsAtWall=(y:number)=>crossbars.some(r=>Math.abs(yAt(r,heading.cx)-y)<1&&Math.abs(r.x1-x1)<0.04*w);
  for(let i=1;i<dividers.length;i++){
    const a=dividers[i-1],b=dividers[i];
    if(!stopsAtWall(a)||!stopsAtWall(b)||contacts.some(c=>c.y>=a&&c.y<=b))continue;
    const note=notes.filter(n=>n.y>a&&n.y<b).map(n=>n.entry.text).join(" ");
    if(/\d+(?:[.,]\d+)?\s*m?\s*(?:[-–—]|to)\s*\d+(?:[.,]\d+)?\s*m\b/i.test(note)){
      noteBorders.add(a);noteBorders.add(b);
    }
  }
  for(const [i,cut] of dividers.entries()){
    if(noteBorders.has(cut)||cut>=(end?.y0??bottom)||contacts.some(c=>Math.abs(c.y-cut)<0.18*spacing*step))continue;
    if(!notes.some(n=>n.y<cut&&n.y>(dividers[i-1]??top))||
       !notes.some(n=>n.y>cut&&n.y<(dividers[i+1]??bottom)))continue;
    const base=Math.round(depthAt(cut)*20)/20;
    contacts.push({y:cut,entry:{base,why:"Estimated from a divider in the material description column and the depth ruler. Check the printed contact."}});
  }
  const entries=[...notes,...contacts].sort((a,b)=>a.y-b.y).map(e=>e.entry);
  return {first,last,step,entries,completed:!!end,heading,axis:left,rightAxis:right};
}

export function panelLayers(panels:DescriptionPanel[]):ReadLayer[]{
  const layers:ReadLayer[]=[];
  // A standalone continuation cannot establish the top of its first bed.
  let from:number|undefined=panels[0].first<=panels[0].step?0:undefined;
  let notes:Entry[]=[];
  for(const panel of panels)for(const entry of panel.entries){
    if(entry.base===undefined){notes.push(entry);continue}
    if(from!==undefined&&entry.base<=from)continue;
    if(from!==undefined&&notes.length){
      const src=notes.flatMap(n=>n.line?[n.line]:[]);
      if(entry.line&&!src.includes(entry.line))src.unshift(entry.line);
      layers.push({from,to:entry.base,description:notes.map(n=>n.text).join(" "),src,
        ...(entry.why?{flagged:true,why:entry.why}:{})});
    }
    from=entry.base;notes=[];
  }
  return layers;
}
