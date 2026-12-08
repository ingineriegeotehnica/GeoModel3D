import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {importFiles} from "../src/io";
import {buildGeologicalModel} from "../src/model";
import {unitStatistics} from "../src/properties";

const file=(n:string)=>({name:n,text:readFileSync(new URL(`../docs/templates/ro/${n}`,import.meta.url),"utf8")});

describe("Romanian templates",()=>{
  it("read with Stereo 70 axes, units, parameters and laboratory results",()=>{
    const r=importFiles(["foraje.csv","straturi.csv","strate.csv","laborator.csv"].map(file));
    const p=r.project;
    const f1=p.boreholes.find(b=>b.id==="F1")!;
    expect(f1.x).toBeCloseTo(580120.5,1);
    expect(f1.y).toBeCloseTo(320450.2,1);
    expect(f1.water?.[0]?.depth).toBeCloseTo(4.2,2);
    const s2=p.units.find(u=>u.id==="S2")!;
    expect(s2.name).toBe("Argilă PUCM");
    expect(s2.params?.cCU).toBe(18);
    const keys=new Set(f1.tests!.map(t=>t.property));
    for(const k of ["clay","silt","sand","w","LL","PL","PI","IC","gamma","e0","Eoed","phiCU","cCU"])expect(keys.has(k),k).toBe(true);
    expect(f1.tests!.find(t=>t.property==="Eoed")!.value).toBeCloseTo(6.5,3);
    const stats=unitStatistics(p.boreholes,p.units);
    expect(stats.get("S2")!.get("IC")!.n).toBe(3);
    const model=buildGeologicalModel(p);
    expect(model.triangles.length).toBeGreaterThan(0);
  });
  it("groups Romanian descriptions without unit codes",()=>{
    // Without the Strat column, the descriptions are grouped by the Romanian rules.
    const logs=file("straturi.csv").text.replace("Strat,","").replace(/,S\d,/g,",");
    const r=importFiles([file("foraje.csv"),{name:"straturi.csv",text:logs}]);
    expect(r.project.units.map(u=>u.name)).toEqual(expect.arrayContaining(["Umplutură","Argilă PUCM","Nisip"]));
  });
});
