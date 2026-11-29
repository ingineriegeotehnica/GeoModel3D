import {describe,expect,it} from "vitest";
import {panelQwenColumns,qwenColumnCandidates,validateQwenColumns} from "../src/docread/qwenColumnEvidence";
import {readColumns,textLine,type PageLines} from "../src/docread/reconstruct";

const line=(s:string,x:number,y:number,w:number)=>textLine(s,x,y,x+w,y+8);
function table(depths=["0.80","3.25","6.70"],materials=["Brown clay","Dense sand","Granite"],materialLabel="Observed matrix"):PageLines{
  const lines=[line("Boundary below surface (m)",24,30,110),line("Packer test",148,15,67),line("Depth (m)",155,30,48),
    line(materialLabel,280,30,110),...depths.flatMap((v,i)=>[line(v,52,62+20*i,23),line(String(i+1),165,62+20*i,12),
      ...(materials[i]?[line(materials[i],280,62+20*i,90)]:[])])];
  return {page:3,width:480,height:220,lines};
}
function choose(p:PageLines){
  const c=qwenColumnCandidates(p),depth=c.find(v=>v.headings.includes("Boundary below surface (m)"))!,material=c.find(v=>v.band.x0===280)!;
  return {c,depth,material,choice:{depth:depth.id,material:material.id}};
}
describe("local column evidence for Qwen",()=>{
  it("offers bounded source headings and examples while treating the metre subcolumn of a test as ineligible",()=>{
    const page=table(),{c,choice,depth,material}=choose(page);
    expect(depth).toMatchObject({canDepth:true,examples:["0.80","3.25","6.70"]});
    expect(material.canMaterial).toBe(true);
    const testDepth=c.find(v=>v.headings.includes("Packer test"))!;
    expect(testDepth).toMatchObject({canDepth:false,headings:["Packer test","Depth (m)"]});
    expect(validateQwenColumns(page,c,{...choice,depth:testDepth.id})).toBeNull();
    expect(validateQwenColumns({...page,page:4},c,choice)).toBeNull();
    const mapping=validateQwenColumns(page,c,choice)!;
    expect(mapping).toBeTruthy();
    expect(readColumns(page.lines,mapping,"mapped")?.layers.map(l=>[l.to,l.description])).toEqual([[0.8,"Brown clay"],[3.25,"Dense sand"],[6.7,"Granite"]]);
  });
  it("requires positive material evidence and source text on every depth row",()=>{
    const unrelated=table(undefined,["Checked","Completed","Recorded"],"Inspection remarks");
    const notes=choose(unrelated);
    expect(notes.material.canMaterial).toBe(false);
    expect(validateQwenColumns(unrelated,notes.c,notes.choice)).toBeNull();
    const missing=table(undefined,["Clay","","Sand"]);
    const partial=choose(missing);
    expect(validateQwenColumns(missing,partial.c,partial.choice)).toBeNull();
    const named=table(undefined,["Mylonitic phacosome","Blue kinzigite","Graphitic restite"],"Material description");
    const full=choose(named);
    expect(validateQwenColumns(named,full.c,full.choice)).toBeTruthy();
  });
  it("declines reversals, imperial depth and missing metric evidence",()=>{
    expect(choose(table(["1.00","0.90","5.30"])).depth.canDepth).toBe(false);
    const feet=table();feet.lines.push(line("All depths in feet",30,8,96));
    expect(qwenColumnCandidates(feet)).toEqual([]);
    const noUnit=table();noUnit.lines[0]=line("Boundary below surface",24,30,110);
    expect(qwenColumnCandidates(noUnit).some(v=>v.canDepth)).toBe(false);
  });
  it("exposes printed graphic contact labels alongside hydraulic depths exclusively for audit",()=>{
    const page:PageLines={page:9,width:500,height:265,lines:[line("Depth (m)",10,45,28),line("Depth (m)",440,45,28),
      line("Lithology",246,24,68),line("Permeability",82,24,65),line("From top",83,44,38),
      ...[1,2,3,4].flatMap((n,i)=>[line(String(n),18,97+40*i,11),line(String(n),446,97+40*i,11),line((n*.28).toFixed(2),91,92+i*40,20)]),
      line("Brown sand",205,75,64),line("1.25m",306,106,30),line("Shale",207,129,56),line("2.80m",306,166,30)],
      rules:[200,340].map(x=>({x0:x,x1:x,y0:55,y1:255}))};
    const audit=panelQwenColumns(page)!;
    expect(audit.candidates[audit.depth].examples).toEqual(["1.25m","2.80m"]);
    expect(audit.candidates[audit.material].examples).toEqual(["Brown sand","Shale"]);
    expect(audit.candidates.some(c=>c.headings.includes("Permeability")&&c.headings.includes("From top")&&!c.canDepth)).toBe(true);
    expect(qwenColumnCandidates(page)).toEqual([]);
    expect(validateQwenColumns(page,audit.candidates,audit)).toBeNull();
    const shifted:PageLines={...page,lines:page.lines.map(l=>l.text==="Permeability"||l.text==="From top"||l.x0===91?
      textLine(l.text,l.x0+265,l.y0,l.x1+265,l.y1):l)};
    const reordered=panelQwenColumns(shifted)!;
    expect(reordered.candidates.some(c=>c.headings.includes("Permeability")&&c.headings.includes("From top")&&
      c.band.x0>340&&!c.canDepth)).toBe(true);
  });
});
