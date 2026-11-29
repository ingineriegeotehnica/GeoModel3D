import {columnHeadings} from "./columnHeadings";
import type {TextLine} from "./reconstruct";

// Daily drilling records tabulate progress, water levels and test intervals.
// Their From/To pairs refer to measurements even when remarks mention soil or rock.
export function isDrillingSchedule(lines:TextLine[]){
  const dates=lines.filter(l=>/^(?:drilling\s+)?date$/i.test(l.text.trim()));
  for(const date of dates){
    const h=Math.max(1,date.y1-date.y0);
    const band=lines.filter(l=>Math.abs(l.cy-date.cy)<=2.5*h);
    const has=(pattern:RegExp)=>band.some(l=>pattern.test(l.text.trim()));
    const dailyAdvance=has(/^(?:daily|drilling)\s+(?:advance|progress)$/i)||band.some(l=>
      /^daily$/i.test(l.text.trim())&&band.some(b=>/^(?:advance|progress)$/i.test(b.text.trim())&&
        b.cy>l.cy&&b.x0<l.x1&&b.x1>l.x0));
    if(!dailyAdvance||!has(/\b(?:water(?:\s+(?:table|level))?|casing|lugeon|lugion|penetration|permeability)\b/i))continue;
    return !columnHeadings(lines).materialAbove(Infinity).length;
  }
  return false;
}
