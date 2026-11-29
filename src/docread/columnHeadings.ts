import type {TextLine} from "./reconstruct";
import {isVertical,xAt,type Rule} from "./ruling";

type Role="depth"|"material"|"measurement"|"elevation";
interface Heading {line:TextLine;role:Role;left:number;right:number;metric:boolean}

// Match column labels, including labels whose unit is on the next line. A
// geological description mentioning a test is still a description.
const depth=/^(?:(?:layer|stratum|base|bottom) depth|depths?(?: below (?:ground|surface|ground surface))?|from depth|to depth|derinlik|tiefe|diepte|profondeur|profundidad|深度)(?:\s*[([,]?\s*(?:m(?:et(?:er|re)s?)?|m\s*bgl|ft|feet)[)\]]?)?$/i;
const material=/^(?:(?:general|soil|rock|material|lithologic(?:al)?|geologic(?:al)?|strata) descriptions?|description(?: of (?:soil|strata|materials?|soil and rock))?|litholog(?:y|ie)|soil profile|soil type|zem[iİ]n tan[ıi]m[ıi]|beschrijving|omschrijving|beschreibung|土質区分|地質記事)$/iu;
const measurement=/^(?:(?:coeff(?:icient)?\.? of )?(?:permeability|hydraulic conductivity)(?: (?:coefficient|test|results?|values?))?|(?:applied |water |injection )?pressure|(?:water )?loss|lugeon(?:s| values?| units?)?|(?:rock quality designation|rqd|tcr|scr)|(?:core )?recovery|(?:spt|standard penetration|penetration)(?: test| blows?| n[- ]?values?)?|(?:blow counts?|n[- ]?values?)|(?:sample|test|water|groundwater) (?:no\.?|number|depth|interval)|(?:depth (?:of|to) (?:water|sample|test))|(?:layer )?thickness|coefficient)(?:\s*[(\[].*[)\]])?$/i;
const measurementUnit=/^[([]?\s*(?:%|(?:cm|mm|m)\s*\/\s*(?:s(?:ec)?|min|h|day)|(?:l|litres?|liters?)\s*\/\s*min(?:\s*\/\s*m)?|(?:k|m)?pa|bars?|kgf?\s*\/\s*cm[²2]|lu)\s*[)\]]?$/i;
const elevation=/^(?:elev(?:ation)?\.?|r\.?\s*l\.?|reduced level|標高)(?:\s*[(\[].*[)\]])?$/i;
const testGroup=/\b(?:permeability|hydraulic conductivity|lugeon|packer|penetration|spt|sampling|tests?)\b/i;
const metre=/\b(?:m|metres?|meters?)\b/i;

export function columnHeadings(lines:TextLine[],rules:Rule[]=[]){
  const headings:Heading[]=[];
  const vertical=rules.filter(isVertical);
  for(const line of lines){
    const t=line.text.trim().replace(/\s+/g," ").replace(/[:：]$/,"").trim();
    const unit=t.match(/[[(]([^()[\]]+)[)\]]$/)?.[1]??t.split(/\s+/).at(-1)??"";
    const test=measurement.test(t)||/^(?:(?:packer|laboratory|water pressure|in[- ]situ) tests?|tests?|sampling)$/i.test(t)||
      measurementUnit.test(t)||t.split(/\s+/).length<=6&&measurementUnit.test(unit);
    const role:Role|undefined=test?"measurement":depth.test(t)?"depth":
      material.test(t)?"material":elevation.test(t)?"elevation":undefined;
    if(!role)continue;
    const h=Math.max(1,line.y1-line.y0),pad=0.4*Math.min(h,line.x1-line.x0);
    let left=line.x0-pad,right=line.x1+pad;
    // A centred parent label can be narrower than its child columns. Use its
    // enclosing cell when the vertical dividers are visible at the label.
    const walls=vertical.filter(r=>Math.min(r.y0,r.y1)<=line.cy&&Math.max(r.y0,r.y1)>=line.cy).map(r=>xAt(r,line.cy));
    const x0=Math.max(-Infinity,...walls.filter(x=>x<=line.x0)),x1=Math.min(Infinity,...walls.filter(x=>x>=line.x1));
    if(x1-x0<Math.max(4*(line.x1-line.x0),6*h)){left=x0;right=x1}
    headings.push({line,role,left,right,metric:role==="depth"&&metre.test(t)});
  }
  // A metre unit may occupy its own line immediately below the depth heading.
  const metricUnits=lines.filter(l=>/^[([]?\s*(?:m|metres?|meters?)\s*[)\]]?$/i.test(l.text.trim()));
  for(const h of headings.filter(h=>h.role==="depth")){
    h.metric||=metricUnits.some(l=>l.cy>h.line.cy&&l.y0-h.line.y1<=2*(h.line.y1-h.line.y0)&&l.cx>=h.left&&l.cx<=h.right);
  }
  // A subheading like Depth inside a permeability test identifies the tested
  // interval. Even a value expressed in metres there is not a layer contact.
  for(const h of headings.filter(h=>h.role==="depth")){
    if(headings.some(p=>p.role==="measurement"&&testGroup.test(p.line.text)&&
      p.line.cy<h.line.cy&&h.line.y0-p.line.y1<5*Math.max(p.line.y1-p.line.y0,h.line.y1-h.line.y0)&&
      h.line.cx>=p.left&&h.line.cx<=p.right))h.role="measurement";
  }
  const cache=new Map<TextLine,Heading|undefined>();
  function above(line:TextLine){
    if(cache.has(line))return cache.get(line);
    const matches=headings.filter(h=>h.line.cy<line.y0&&line.cx>=h.left&&line.cx<=h.right);
    matches.sort((a,b)=>b.line.cy-a.line.cy||Math.abs(line.cx-a.line.cx)-Math.abs(line.cx-b.line.cx));
    const match=matches[0];
    cache.set(line,match);
    return match;
  }
  const materialAbove=(y:number)=>headings.filter(h=>h.role==="material"&&h.line.cy<y).map(h=>h.line);
  const labels=new Set(headings.map(h=>h.line));
  const permitted=(line:TextLine)=>{const role=above(line)?.role;return role!=="measurement"&&role!=="elevation"&&role!=="material"};
  return {above,permitted,materialAbove,labels,hasDepth:headings.some(h=>h.role==="depth")};
}
