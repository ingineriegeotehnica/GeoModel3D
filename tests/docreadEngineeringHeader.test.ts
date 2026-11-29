import {expect,it} from "vitest";
import {header,textLine} from "../src/docread/reconstruct";

const line=(text:string,x:number,y:number)=>textLine(text,x,y,x+text.length*5,y+10);

it("reads the printed borehole number, collar elevation and grouped metric coordinates with their sources",()=>{
  const id=line("B.H No.: RK 07",420,24),x=line("X-COORDINATE :246,810.125m",30,56);
  const y=line("Y-COORDINATE :1,357,902.750m",30,76),ground=line("ELEVATION (COLLAR) :−12.45m",30,96);
  const h=header([line("BOREHOLE LOG FOR ENGINEERING PURPOSES",100,6),id,x,y,ground,
    line("ELEVATION (BOTTOM) :−32.45m",30,116),line("FINAL DEPTH :20.00m",30,136)]);
  expect(h).toMatchObject({id:"RK 07",x:246810.125,y:1357902.75,ground:-12.45,final:20});
  expect(h.src).toMatchObject({id,x,y,ground});
  expect(h.lat).toBeUndefined();
  expect(h.lon).toBeUndefined();
});

it("keeps the same labelled number on a continuation sheet with no collar data",()=>{
  const value=line("QZ- 9'",175,22);
  const h=header([line("B.H. No.",105,22),value,line("Page 2 of 3",435,22)]);
  expect(h).toMatchObject({id:"QZ- 9'",sheet:[2,3],src:{id:value}});
  expect(h.ground).toBeUndefined();
  expect(h.x).toBeUndefined();
});

it("leaves empty or ambiguous fields unresolved and keeps ordinary numbered log titles",()=>{
  const h=header([line("LOG OF BOREHOLE FOR DESIGN",30,10),line("BH No:",30,32),line("Page 2 of 3",110,32),
    line("ELEVATION (COLLAR):",30,60),line("ELEVATION (BOTTOM): -41.25m",30,74),
    line("X-COORDINATE: 234,572m",30,95),line("Y-COORDINATE: 12,59.40m",30,110)]);
  expect([h.id,h.ground,h.x,h.y]).toEqual([undefined,undefined,undefined,undefined]);
  expect(header([line("BOREHOLE LOG BH-27",30,10)]).id).toBe("BH-27");
});
