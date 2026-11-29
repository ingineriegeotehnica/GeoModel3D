import {expect,it} from "vitest";
import {readDocument,textLine} from "../src/docread/reconstruct";
import {isDrillingSchedule} from "../src/docread/drillingSchedule";

const line=(s:string,x:number,y:number)=>textLine(s,x,y,x+6*s.length,y+12);
const heading=[line("Boring No.",30,30),line("BH-12",105,30),line("Date",30,110),
  line("daily",110,102),line("advance",108,118),line("water table",180,110),
  line("Lugeon Test",270,110),line("From",260,140),line("To",320,140),line("Remarks",410,110)];
const values=[["0.00","2.50","Water returned with fine sand"],["2.50","5.00","No visible return"],
  ["5.00","7.50","Pressure dropped"]].flatMap((row,i)=>row.map((s,j)=>line(s,[260,320,410][j],170+i*28)));

it("keeps dated test intervals out of the ground model, including layout fallback",()=>{
  const lines=[...heading,...values];
  const result=readDocument([{page:4,width:850,height:1050,lines}]);
  expect(result.logs).toEqual([]);
  expect(result.unread).toContainEqual(expect.objectContaining({page:4,log:false,error:"a daily drilling and test record"}));
});

it("retains a measured log with a material column beside daily drilling and testing data",()=>{
  const lines=[...heading,...values,line("General description",500,110),line("Clay",500,170),line("Sand",500,198)];
  expect(isDrillingSchedule(lines)).toBe(false);
});
