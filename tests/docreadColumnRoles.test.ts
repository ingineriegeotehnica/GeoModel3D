import {describe,expect,it} from "vitest";
import {depthScale,laidOutTable,readDocument,rebuildTable,textLine,type TextLine} from "../src/docread/reconstruct";
import type {Rule} from "../src/docread/ruling";

const label=(text:string,x:number,y:number,width=60)=>textLine(text,x-width/2,y-5,x+width/2,y+5);
const page=(lines:TextLine[],rules:Rule[]=[])=>({page:1,width:800,height:1100,lines,rules});
const strata=["Ash","Clay","Peat","Till"];

describe("column headings in automatic depth extraction",()=>{
  it.each([[80,240],[240,80]])("reads whole-metre layer bases beside an increasing permeability series at either side", (xDepth,xResult)=>{
    const lines=[label("Base depth",xDepth,40),label("(m)",xDepth,53),label("Permeability",xResult,40),label("Material description",410,40,125),label("Laboratory notes",650,40,115)];
    for(const [i,name] of strata.entries()){
      const y=100+i*55;
      lines.push(label(String([1,4,6,11][i]),xDepth,y,15),label((0.12+i/7).toFixed(2),xResult,y,25),
        label(name,410,y,32),label("Replicate measurement in laboratory",650,y,185));
    }
    const [log]=readDocument([page(lines)]).logs;
    expect(log?.layers.map(l=>[l.to,l.description])).toEqual([[1,"Ash"],[4,"Clay"],[6,"Peat"],[11,"Till"]]);
  });

  it.each(["Hydraulic conductivity","m/s","RQD (%)","Water pressure (kPa)","Sample depth (m)","Void fraction (%)"])("does not build layers from a column headed %s",heading=>{
    const lines=[label(heading,120,40,115),label("Soil description",410,40,125),
      ...strata.flatMap((name,i)=>[label((0.15+0.65*i).toFixed(2),120,150+i*65,28),label(name,410,150+i*65,32)])];
    expect(readDocument([page(lines)]).logs).toEqual([]);
  });

  it("keeps a depth subheading within its ruled permeability panel out of ruler and boundary candidates",()=>{
    const lines=[label("Permeability test",370,25,110),label("Depth (m)",295,48,60),label("Depth (m)",85,48,60)];
    const rules=[260,475].map(x=>({x0:x,x1:x,y0:10,y1:38}));
    for(let i=1;i<=9;i++)lines.push(label(String(i),295,100+40*i,14),label(i.toFixed(2),390,100+40*i,28));
    for(let d=1;d<=4;d++)lines.push(label(String(d),85,120+80*d,14));
    const result=readDocument([page([...lines,label("Borehole log A1",450,8,100),
      label("Material description",600,48,110),label("Clay",600,155),label("Sand",600,320),
      label("2.00",95,280,22),label("4.00",95,440,22)],rules)]);
    expect(result.logs[0]?.layers.map(l=>l.to)).toEqual([2,4]);
    // Without the true axis only the test interval and its measurements remain.
    const nested=lines.filter(l=>l.cx!==85);
    expect(laidOutTable([...nested,label("Material description",600,48,110),
      ...strata.map((name,i)=>label(name,600,140+40*i))],rules)).toBeNull();
  });

  it("does not interpret the From/To subcolumns of a hydraulic test as a stratigraphic table",()=>{
    const rules=[100,250].map(x=>({x0:x,x1:x,y0:20,y1:50}));
    const lines=[label("Permeability",175,35,70),label("From",135,63,30),label("To",215,63,24),
      label("Material description",425,63,110),...strata.flatMap((name,i)=>[
        label(i.toFixed(2),135,120+40*i,25),label((i+1).toFixed(2),215,120+40*i,25),label(name,425,120+40*i,32)])];
    expect(rebuildTable(lines,800,rules).layers).toEqual([]);
    expect(laidOutTable(lines,rules)).toBeNull();
  });

  it("leaves competing unlabelled table columns unresolved when their intervals conflict",()=>{
    const rows=strata.flatMap((name,i)=>[label((1.2+i*1.5).toFixed(2),100,100+60*i,25),
      label((3.2+i*2.1).toFixed(2),220,100+60*i,25),label(name,430,100+60*i)]);
    expect(laidOutTable(rows)).toBeNull();
  });

  it("does not discard a reversed printed depth to produce a plausible-looking sequence",()=>{
    const rows=strata.flatMap((name,i)=>[label([1.5,4.5,3.5,6.5][i].toFixed(2),100,100+60*i,25),label(name,430,100+60*i)]);
    expect(laidOutTable([label("Depth (m)",100,40),label("Description",430,40),...rows])).toBeNull();
  });

  it("uses the printed depth ruler even when another column has more matching readings",()=>{
    const lines=[label("Depth (m)",85,30),label("Pressure",300,30),label("kPa",400,30)];
    for(let d=1;d<=4;d++)lines.push(label(String(d),85,120+80*d,15));
    for(let n=1;n<=9;n++)lines.push(label(String(n),300,100+30*n,15),label(n.toFixed(2),400,100+30*n,24));
    expect(depthScale(lines,800)?.depthAt(360)).toBeCloseTo(3);
  });
});
