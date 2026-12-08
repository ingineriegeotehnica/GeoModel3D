// Google Earth files: KML, and KMZ (a zip holding doc.kml). A site is drawn there as closed paths or polygons, and
// boreholes as placemarks. The largest closed outline is the site boundary the model is cut to; the others are
// footprints (buildings, excavations) drawn on the ground; placemarks named like boreholes give their positions.
export interface KmlRing { name:string; points:Array<{lon:number;lat:number}> }
export interface KmlPoint { name:string; lon:number; lat:number }
export interface KmlContent { rings:KmlRing[]; points:KmlPoint[] }

export const isKml=(name:string,text:string)=>/\.kml$/i.test(name)||/^\s*(<\?xml[^>]*>\s*)?<kml[\s>]/i.test(text);
export const isKmz=(name:string)=>/\.kmz$/i.test(name);

// The first .kml entry of a KMZ, unpacked with the browser's DecompressionStream (deflate) or stored as is.
export async function unzipKml(bytes:Uint8Array):Promise<string>{
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  // The end of central directory record, searched backwards past any comment.
  let eocd=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(view.getUint32(i,true)===0x06054b50){eocd=i;break}
  if(eocd<0)throw new Error("Not a KMZ: the zip directory was not found");
  const count=view.getUint16(eocd+10,true);
  let at=view.getUint32(eocd+16,true);
  const entries:Array<{name:string;method:number;size:number;local:number}>=[];
  for(let n=0;n<count;n++){
    if(view.getUint32(at,true)!==0x02014b50)throw new Error("Not a KMZ: damaged zip directory");
    const method=view.getUint16(at+10,true),size=view.getUint32(at+20,true),nameLength=view.getUint16(at+28,true);
    const extra=view.getUint16(at+30,true),comment=view.getUint16(at+32,true),local=view.getUint32(at+42,true);
    const name=new TextDecoder().decode(bytes.subarray(at+46,at+46+nameLength));
    entries.push({name,method,size,local});
    at+=46+nameLength+extra+comment;
  }
  const entry=entries.find(e=>/(^|\/)doc\.kml$/i.test(e.name))??entries.find(e=>/\.kml$/i.test(e.name));
  if(!entry)throw new Error("The KMZ holds no KML file");
  const start=entry.local+30+view.getUint16(entry.local+26,true)+view.getUint16(entry.local+28,true);
  const data=bytes.slice(start,start+entry.size);
  if(entry.method===0)return new TextDecoder().decode(data);
  if(entry.method!==8)throw new Error(`KMZ compression method ${entry.method} is not supported`);
  const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return await new Response(stream).text();
}

const decodeEntities=(s:string)=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,"&").trim();
function coordinates(block:string){
  return block.trim().split(/\s+/).map(t=>t.split(",").map(Number)).filter(c=>c.length>=2&&Number.isFinite(c[0])&&Number.isFinite(c[1])).map(c=>({lon:c[0],lat:c[1]}));
}
const closed=(p:Array<{lon:number;lat:number}>)=>p.length>=4&&Math.abs(p[0].lon-p[p.length-1].lon)<1e-9&&Math.abs(p[0].lat-p[p.length-1].lat)<1e-9;

// Placemarks: polygons (their outer ring), closed paths and points. Open paths are not outlines and are left out.
export function parseKml(text:string):KmlContent{
  const rings:KmlRing[]=[],points:KmlPoint[]=[];
  const marks=text.match(/<Placemark\b[\s\S]*?<\/Placemark>/gi)??[];
  marks.forEach((m,k)=>{
    const name=decodeEntities(m.match(/<name>([\s\S]*?)<\/name>/i)?.[1]??"");
    for(const poly of m.match(/<Polygon\b[\s\S]*?<\/Polygon>/gi)??[]){
      const outer=poly.match(/<outerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/i)?.[1];
      const pts=outer?coordinates(outer):[];
      if(pts.length>=3)rings.push({name:name||`Contur ${k+1}`,points:closed(pts)?pts.slice(0,-1):pts});
    }
    for(const line of m.match(/<(LineString|LinearRing)\b[\s\S]*?<\/\1>/gi)??[]){
      if(/<Polygon\b/i.test(m))continue;
      const c=line.match(/<coordinates>([\s\S]*?)<\/coordinates>/i)?.[1];
      const pts=c?coordinates(c):[];
      if(closed(pts))rings.push({name:name||`Contur ${k+1}`,points:pts.slice(0,-1)});
    }
    for(const pt of m.match(/<Point\b[\s\S]*?<\/Point>/gi)??[]){
      const c=pt.match(/<coordinates>([\s\S]*?)<\/coordinates>/i)?.[1];
      const p=c?coordinates(c)[0]:undefined;
      if(p)points.push({name:name||`Punct ${k+1}`,...p});
    }
  });
  return {rings,points};
}

export interface XYPoint { x:number; y:number }
export function ringArea(p:ReadonlyArray<XYPoint>){
  let s=0;
  for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];s+=a.x*b.y-b.x*a.y}
  return Math.abs(s)/2;
}
export function insideRing(p:ReadonlyArray<XYPoint>,q:XYPoint){
  let c=false;
  for(let i=0,j=p.length-1;i<p.length;j=i++){
    const a=p[i],b=p[j];
    if((a.y>q.y)!==(b.y>q.y)&&q.x<(b.x-a.x)*(q.y-a.y)/(b.y-a.y)+a.x)c=!c;
  }
  return c;
}
// Points along the ring about `step` apart, the vertices kept, so the model's edge follows it.
export function densifyRing(p:ReadonlyArray<XYPoint>,step:number):XYPoint[]{
  const out:XYPoint[]=[];
  for(let i=0;i<p.length;i++){
    const a=p[i],b=p[(i+1)%p.length],d=Math.hypot(b.x-a.x,b.y-a.y),n=Math.max(1,Math.ceil(d/step));
    for(let k=0;k<n;k++)out.push({x:a.x+(b.x-a.x)*k/n,y:a.y+(b.y-a.y)*k/n});
  }
  return out;
}
