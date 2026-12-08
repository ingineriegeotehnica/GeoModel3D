import {describe,it,expect} from "vitest";
import {importFiles} from "../src/io";
import {parseKml,unzipKml,ringArea} from "../src/kml";
import {buildGeologicalModel,footprintArea} from "../src/model";

// An invented site: a 100 × 30 m plot with a building on it, two boreholes marked as placemarks.
const ring=(pts:number[][])=>pts.map(p=>p.join(",")+",0").join(" ");
const site=[[26.1000,44.4000],[26.1012,44.4000],[26.1012,44.40027],[26.1000,44.40027],[26.1000,44.4000]];
const block=[[26.1002,44.40007],[26.1010,44.40007],[26.1010,44.4002],[26.1002,44.4002],[26.1002,44.40007]];
const kml=`<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>
<Placemark><name>Amplasament</name><LineString><coordinates>${ring(site)}</coordinates></LineString></Placemark>
<Placemark><name>Bloc</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${ring(block)}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
<Placemark><name>F01</name><Point><coordinates>26.1003,44.40012,0</coordinates></Point></Placemark>
<Placemark><name>F 02</name><Point><coordinates>26.1009,44.40015,0</coordinates></Point></Placemark>
</Document></kml>`;
const logs=`hole_id,from,to,unit,description
F01,0,1.5,U,Umplutură
F01,1.5,6,A,Argilă prăfoasă
F01,6,15,N,Nisip
F02,0,0.5,U,Umplutură
F02,0.5,8,A,Argilă prăfoasă
F02,8,15,N,Nisip
`;

describe("Google Earth outlines",()=>{
  it("reads closed paths, polygons and placemarks",()=>{
    const c=parseKml(kml);
    expect(c.rings.map(r=>r.name)).toEqual(["Amplasament","Bloc"]);
    expect(c.rings[0].points).toHaveLength(4);
    expect(c.points.map(p=>p.name)).toEqual(["F01","F 02"]);
  });
  it("places the boreholes at their placemarks and cuts the model to the site boundary",()=>{
    const r=importFiles([{name:"logs.csv",text:logs},{name:"site.kml",text:kml}]);
    const p=r.project;
    expect(p.boreholes.map(b=>b.id)).toEqual(["F01","F02"]);
    expect(p.boreholes.every(b=>Number.isFinite(b.x)&&b.z===0)).toBe(true);
    expect(p.boundary).toHaveLength(4);
    expect(p.footprints?.map(f=>f.name)).toEqual(["Bloc"]);
    const site=ringArea(p.boundary!);
    expect(site).toBeGreaterThan(2500);
    const model=buildGeologicalModel(p);
    // The model covers the plot, not a frame around the two boreholes.
    expect(Math.abs(footprintArea(model)-site)/site).toBeLessThan(0.01);
    expect(model.warnings.some(w=>/Two boreholes/.test(w))).toBe(false);
  });
  it("unpacks a KMZ",async()=>{
    // A zip with one stored (uncompressed) entry, doc.kml.
    const data=new TextEncoder().encode(kml),name=new TextEncoder().encode("doc.kml");
    const local=new Uint8Array(30+name.length),central=new Uint8Array(46+name.length),end=new Uint8Array(22);
    const lv=new DataView(local.buffer),cv=new DataView(central.buffer),ev=new DataView(end.buffer);
    lv.setUint32(0,0x04034b50,true);lv.setUint32(18,data.length,true);lv.setUint32(22,data.length,true);lv.setUint16(26,name.length,true);local.set(name,30);
    cv.setUint32(0,0x02014b50,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,name.length,true);cv.setUint32(42,0,true);central.set(name,46);
    ev.setUint32(0,0x06054b50,true);ev.setUint16(8,1,true);ev.setUint16(10,1,true);ev.setUint32(12,central.length,true);ev.setUint32(16,local.length+data.length,true);
    const zip=new Uint8Array([...local,...data,...central,...end]);
    expect(await unzipKml(zip)).toBe(kml);
  });
});
