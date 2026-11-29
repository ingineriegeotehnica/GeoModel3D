import {describe,expect,it} from "vitest";
import {readDocument,textLine,type TextLine} from "../src/docread/reconstruct";

// Invented sheets with two matched borehole axes, a hydraulic test inside
// the frame and contacts printed in the ruled lithology column.
const line=(text:string,x:number,y:number,w:number)=>textLine(text,x,y-4,x+w,y+4);
function sheet(page:number,first:number,body:TextLine[],cuts:number[]=[],id?:string){
  const lines=[
    ...(id?[line("Borehole No: "+id,20,12,110),line("Final depth: 8.50 m",160,12,120)]:[]),
    line("Depth (m)",10,50,24),line("Depth (m)",430,50,24),line("Lithology",242,45,65),
    line("Permeability",55,32,80),line("Depth (m)",65,50,40),line("Water loss",135,50,55),
    ...[0,1,2,3].flatMap(i=>[line(String(first+i),15,100+i*40,10),line(String(first+i),435,100+i*40,10),
      line((0.2*(i+1)).toFixed(2),135,105+i*24,30)]),...body
  ];
  const rules=[200,340].map(x=>({x0:x,x1:x,y0:56,y1:238})).concat(cuts.map(y=>({x0:200,x1:340,y0:y,y1:y})));
  return {page,lines,rules,width:500,height:260};
}
describe("contacts printed in the material description column",()=>{
  it("reads printed contacts, joins open beds and stops at the stated completion",()=>{
    const first=sheet(1,1,[line("Sandy fill",202,70,70),line("1.25 m",315,107,22),
      line("Fine sand",202,118,74),line("trace clay to",202,145,70),line("2.4m",202,156,30),
      line("scattered shells 3.00",202,176,135),line("Grey shale",202,195,66)],[111,183],"Q7");
    const next=sheet(2,5,[line("with thin silt bands",202,66,100),line("5.50",313,117,24),
      line("Black clay",202,135,80),line("Borehole completed at 7.75 m",51,211,135)],[123]);
    const blank=sheet(3,9,[]);
    const result=readDocument([first,next,blank]);
    expect(result.logs).toHaveLength(1);
    const log=result.logs[0];
    expect(log.pages).toEqual([1,2]);
    expect(log.layers.map(l=>[l.from,l.to,l.description])).toEqual([
      [0,1.25,"Sandy fill"],[1.25,3,"Fine sand trace clay to 2.4m scattered shells"],
      [3,5.5,"Grey shale with thin silt bands"],[5.5,7.75,"Black clay"]]);
    expect(log.final).toBe(8.5);
    expect(log.layers[0].src.some(l=>l.text==="1.25 m")).toBe(true);
    expect(log.layers.flatMap(l=>l.src).some(l=>l.cx===150)).toBe(false);
    expect(result.unread.map(u=>u.page)).toContain(3);
  });
  it("keeps a sheet with no contacts when the following sheet closes its material",()=>{
    const r=readDocument([sheet(1,1,[line("Basalt",202,70,60)],[],"X7"),
      sheet(2,5,[line("fine grained",202,85,80),line("6.10m",310,140,27)],[146])]);
    expect(r.logs[0].layers).toMatchObject([{from:0,to:6.1,description:"Basalt fine grained"}]);
  });
  it("reads crowded printed depths at a divider and keeps a boxed structural note within its bed",()=>{
    const log=readDocument([sheet(1,1,[line("Weathered slate",202,73,80),line("0.80",337,88,18),
      line("Fresh slate",202,103,70),line("Broken core from 1.7 to 2.1m",202,136,115),
      line("slate with mica3.30",202,187,121)],[94,126,150,194])]).logs[0];
    expect(log.layers.map(l=>l.to)).toEqual([0.8,3.3]);
    expect(log.flagged).toEqual([]);
    expect(log.layers[1].description).toBe("Fresh slate Broken core from 1.7 to 2.1m slate with mica");
  });
  it("marks a contact taken from a material divider, and leaves an isolated continuation open above",()=>{
    const page=sheet(1,5,[line("Sandy gravel",202,80,72),line("Dark clay",202,119,65),
      line("6.75m",314,166,23)],[110,171]);
    const [log]=readDocument([page]).logs;
    expect(log.layers).toHaveLength(1);
    expect(log.layers[0].from).toBeGreaterThan(5);
    expect(log.layers[0].to).toBe(6.75);
    const first=sheet(1,1,[line("Sand",202,78,38),line("Shale",202,119,40),line("2.75m",313,167,24)],[110,171]);
    expect(readDocument([first]).logs[0].layers[0]).toMatchObject({flagged:true,description:"Sand"});
  });
  it("does not read an unused form as a log, or open a hole at zero on an isolated continuation",()=>{
    expect(readDocument([sheet(1,1,[])]).logs).toEqual([]);
    expect(readDocument([sheet(1,5,[line("Silt",202,75,30),line("6.75m",314,166,23)], [171])]).logs).toEqual([]);
  });
});
