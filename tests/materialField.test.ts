import {describe,it,expect} from "vitest";
import {buildMaterialField,materialAt,materialColumn,materialFramework,modelMaterials,type FieldMode,type MaterialLog} from "../src/materialField";
import {buildGeologicalModel} from "../src/model";
import {computeSection} from "../src/section";
import {sectionSvg} from "../src/sectionSvg";
import {inferUnitOrder} from "../src/io";
import {rng} from "./helpers";

// A log from its sequence of [base depth, material], from the collar down.
const log=(id:string,x:number,y:number,z:number,layers:Array<[number,string]>):MaterialLog=>
  ({id,x,y,z,intervals:layers.map(([to,material],k)=>({from:k?layers[k-1][0]:0,to,material}))});
// The material-name layer-cake the PDF import builds today, for comparison.
const layerCake=(logs:MaterialLog[])=>{
  const boreholes=logs.map(l=>({id:l.id,x:l.x,y:l.y,z:l.z,intervals:l.intervals.map(i=>({from:i.from,to:i.to,unit:i.material}))}));
  return buildGeologicalModel({name:"",units:inferUnitOrder(boreholes).order.map(u=>({id:u,name:u,color:""})),boreholes});
};
// Every logged interval, sampled at its middle and near both ends, against the field at its own borehole.
function misses(logs:MaterialLog[],mode:FieldMode){
  const field=buildMaterialField(logs,{mode}),out:string[]=[];
  for(const l of logs)for(const i of l.intervals)for(const d of [i.from+0.01,(i.from+i.to)/2,i.to-0.01]){
    const m=materialAt(field,l.x,l.y,l.z-d)?.material;
    if(m!==i.material)out.push(`${l.id} ${d.toFixed(2)} m: ${m} for ${i.material}`);
  }
  return out;
}
// An invented log that repeats its materials, as alluvial logs do.
const repeating=log("R-1",0,0,50,[[3.5,"Fill"],[5.2,"Clay"],[6,"Sand"],[9,"Clay"],[11,"Gravel"],[12.5,"Sand"],[17,"Gravel"],
  [18.5,"Clay"],[22,"Gravel"],[22.6,"Clay"],[32,"Gravel"],[33.2,"Volcanic ash"],[34.5,"Gravel"],[35,"Clay"],[40,"Gravel"]]);

describe("material framework",()=>{
  it("joins materials that lie above one another both ways and keeps the others in order",()=>{
    const f=materialFramework([
      log("A",0,0,10,[[1,"Fill"],[3,"Sand"],[5,"Clay"],[7,"Sand"],[10,"Rock"]]),
      log("B",50,0,10,[[0.5,"Fill"],[4,"Clay"],[8,"Rock"]])
    ]);
    // Clay (5.5 m logged) before Sand (4 m) in the name of their unit.
    expect(f.units.map(u=>u.name)).toEqual(["Fill","Clay / Sand","Rock"]);
    expect(f.unitOf.get("Sand")).toBe("Clay / Sand");
    expect(f.unitOf.get("Rock")).toBe("Rock");
  });

  it("joins materials whose order differs between logs, though no log repeats them",()=>{
    const f=materialFramework([log("A",0,0,10,[[2,"Sand"],[6,"Clay"]]),log("B",50,0,10,[[3,"Clay"],[6,"Sand"]])]);
    expect(f.units.map(u=>u.name)).toEqual(["Clay / Sand"]);
  });
});

describe("material field",()=>{
  it("models a single log that repeats its materials, where the layer-cake shows the log only",()=>{
    expect(layerCake([repeating]).logOnlyReason).toBeDefined();
    const field=buildMaterialField([repeating]);
    expect(field.model.logOnlyReason).toBeUndefined();
    expect(field.model.simplifiedIntervals).toBeUndefined();
    expect(field.framework.units.map(u=>u.name)).toEqual(["Fill","Gravel / Clay / Sand / Volcanic ash"]);
    expect(misses([repeating],"proportional")).toEqual([]);
  });

  it("keeps every logged interval at its own borehole, in every mode, where the layer-cake models repeats as others",()=>{
    const r=rng(7),materials=["Clay","Sand","Silt","Gravel","Peat"],logs:MaterialLog[]=[];
    for(let n=0;n<14;n++){
      const layers:Array<[number,string]>=[[0.3+r(),"Fill"]];
      while(layers[layers.length-1][0]<15)layers.push([+(layers[layers.length-1][0]+0.3+3*r()).toFixed(2),materials[Math.floor(r()*materials.length)]]);
      logs.push(log(`L${n}`,300*r(),200*r(),10+4*r(),layers));
    }
    expect(layerCake(logs).simplifiedIntervals).toBeGreaterThan(0);
    for(const mode of ["proportional","top","elevation"] as FieldMode[])expect(misses(logs,mode)).toEqual([]);
    expect(buildMaterialField(logs).model.simplifiedIntervals).toBeUndefined();
  });

  it("is voted by the logs around a point: the nearer log wins, with a smaller share",()=>{
    const logs=[log("W",0,0,10,[[4,"Clay"],[10,"Sand"]]),log("E",100,0,10,[[6,"Sand"],[10,"Clay"]])];
    const field=buildMaterialField(logs,{mode:"elevation"});
    const near=materialAt(field,30,0,8)!,at=materialAt(field,0,0,8)!;
    expect(near.material).toBe("Clay");
    expect(near.share).toBeGreaterThan(0.5);
    expect(near.share).toBeLessThan(1);
    expect(at).toMatchObject({material:"Clay",share:1});
    expect(materialAt(field,70,0,8)!.material).toBe("Sand");
    // Above the ground and below the base, nothing.
    expect(materialAt(field,30,0,11)).toBeNull();
    expect(materialAt(field,30,0,-1)).toBeNull();
  });

  it("joins the column into bands and follows the project's own framework where it has one",()=>{
    const units=[{id:"Holocene",name:"Holocene",color:""},{id:"Pleistocene",name:"Pleistocene",color:""}];
    const tag=(l:MaterialLog,base:number)=>({...l,intervals:l.intervals.map(i=>({...i,unit:i.to<=base?"Holocene":"Pleistocene"}))});
    const logs=[tag(log("A",0,0,5,[[2,"Sand"],[6,"Clay"],[9,"Sand"],[14,"Gravel"]]),9),tag(log("B",80,10,5,[[3,"Sand"],[7,"Clay"],[8,"Sand"],[15,"Sand"]]),8)];
    const field=buildMaterialField(logs,{units});
    expect(field.framework.units.map(u=>[u.id,u.materials])).toEqual([["Holocene",["Clay","Sand"]],["Pleistocene",["Gravel","Sand"]]]);
    // The last logged material extends to the model base (-10 m, the deepest end of hole), as in the layer-cake.
    const column=materialColumn(field,0,0);
    expect(column.map(b=>[+b.top.toFixed(2),+b.base.toFixed(2),b.material])).toEqual([[5,3,"Sand"],[3,-1,"Clay"],[-1,-4,"Sand"],[-4,-10,"Gravel"]]);
    expect(column.every(b=>b.share===1)).toBe(true);
  });
});

describe("logged materials in the section view",()=>{
  // The PDF import's project: one unit per material name, in the order inferred from the logs.
  const logs=[log("A",0,0,10,[[1,"Fill"],[4,"Sand"],[6,"Clay"],[9,"Sand"],[12,"Clay"]]),log("B",60,0,10.5,[[1,"Fill"],[3,"Clay"],[7,"Sand"],[12,"Clay"]]),
    log("C",30,40,9.8,[[0.5,"Fill"],[5,"Sand"],[8,"Clay"],[12,"Sand"]])];
  const colors:Record<string,string>={Fill:"#9a5b4f",Sand:"#d9b871",Clay:"#9c7a5b"};
  const boreholes=logs.map(l=>({id:l.id,x:l.x,y:l.y,z:l.z,intervals:l.intervals.map(i=>({from:i.from,to:i.to,unit:i.material}))}));
  const model=buildGeologicalModel({name:"PDF logs",units:inferUnitOrder(boreholes).order.map(u=>({id:u,name:u,color:colors[u]})),boreholes});

  it("draws each material in its unit's colour, with the framework's surfaces instead of the layer-cake's contacts",()=>{
    expect(model.simplifiedIntervals).toBeGreaterThan(0);
    const m=modelMaterials(model)!;
    expect(Object.fromEntries(m.colors)).toEqual(colors);
    expect(m.field.framework.units.map(u=>u.name)).toEqual(["Fill","Sand / Clay"]);
    const section=computeSection(model,{azimuth:90,offset:0}),svg=sectionSvg(model,section,{width:800,height:400,theme:"light",legend:true,materials:m});
    expect(svg).toContain("materials-clip-");
    for(const c of Object.values(colors))expect(svg).toContain(`fill="${c}"`);
    expect(svg).toContain("pale = logs disagree");
    expect(svg).toContain("<title>Top of Sand / Clay</title>");
    // The same section without the materials draws the layer-cake as before.
    expect(sectionSvg(model,section,{width:800,height:400,theme:"light"})).not.toContain("materials-clip-");
  });
});
