import {describe,it,expect} from "vitest";
import {textLine,readDocument,mapPages,type TextLine,type ColumnMapping} from "../src/docread/reconstruct";
import {draftHoles,checkDraft} from "../src/docread/draft";

// Invented logs in the words of no rule: what makes them logs is their layout.
const L=(text:string,x:number,y:number,w=7*text.length,h=12)=>textLine(text,x,y-h/2,x+w,y+h/2);
const page=(n:number,lines:TextLine[],width=1000)=>({page:n,width,height:1400,lines});
const layers=(r:ReturnType<typeof readDocument>,k=0)=>r.logs[k]?.layers.map(l=>[l.from,l.to,l.description]);
const BEDS:Array<[number,string]>=[[0.4,"Bitkisel toprak, koyu kahverengi, kökçüklü"],[2.1,"Kahverengi, katı, az kumlu KİL"],[4.8,"Kahverengi, orta sıkı, killi KUM"],
  [7.5,"Gri, katı, siltli KİL, kavkı parçalı"],[9.2,"Kahverengi, sıkı, kumlu ÇAKIL"],[12,"Gri, ayrışmış KİLTAŞI"]];

// A drawn log: a ruler of whole metres, boundary depths at the bases of the layers, descriptions under their tops.
function drawn(beds=BEDS){
  const y=(d:number)=>200+80*d;
  return [L("SONDAJ LOGU",40,40),L("Sondaj No: SK-1",40,70),L("Derinlik (m)",60,170),L("ZEMİN TANIMI",200,170),
    ...Array.from({length:12},(_,d)=>L(String(d+1),40,y(d+1),10)),
    ...beds.map(([to])=>L(to.toFixed(2),70,y(to),28)),
    ...beds.map(([,text],k)=>L(text,200,y(k?beds[k-1][0]:0)+14))];
}
// A table of base depths (German Schichtenverzeichnis), decimal commas, with other columns beside the descriptions.
function bases(rows:Array<[number,string]>,top=300,head=true){
  return [...(head?[L("Schichtenverzeichnis",40,40),L("Bohrung: BK 1",40,70),L("Bis ... m unter Ansatzpunkt",50,240),L("Benennung der Bodenart",140,240)]:[]),
    ...rows.flatMap(([to,text],k)=>[L(to.toFixed(2).replace(".",","),60,top+60*k,32),L(text,140,top+60*k),L("GP "+(k+1),700,top+60*k)])];
}

describe("logs read by their layout",()=>{
  it("reads a drawn log in words no rule knows, by its ruler and the descriptions beside it",()=>{
    const r=readDocument([page(1,drawn())]);
    expect(layers(r)).toEqual(BEDS.map(([to,text],k)=>[k?BEDS[k-1][0]:0,to,text]));
    expect(r.logs[0].layout).toBe("found");
    const [hole]=draftHoles(0,"sk-1.pdf",r.logs);
    expect(hole.layout).toBe("found");
    expect(checkDraft([hole]).some(c=>c.text.startsWith("Read by its layout"))).toBe(true);
  });

  it("leaves a ruler with only a couple of labels beside it, as on a chart",()=>{
    const r=readDocument([page(1,drawn(BEDS.slice(0,2)).filter(e=>!/^\d+\.\d\d$/.test(e.text)||+e.text<2.2))]);
    expect(r.logs).toEqual([]);
  });

  it("reads a table of base depths with decimal commas, row by row",()=>{
    const r=readDocument([page(1,bases([[0.4,"Mutterboden, Schluff, humos"],[2.1,"Schluff, tonig, steif"],[4.8,"Mittelsand, schwach kiesig"],[7.5,"Ton, schluffig"]]))]);
    expect(layers(r)).toEqual([[0,0.4,"Mutterboden, Schluff, humos"],[0.4,2.1,"Schluff, tonig, steif"],[2.1,4.8,"Mittelsand, schwach kiesig"],[4.8,7.5,"Ton, schluffig"]]);
    expect(r.logs[0]).toMatchObject({kind:"table",layout:"found"});
  });

  it("reads From and To columns under headings no rule knows",()=>{
    const rows:Array<[number,number,string]>=[[0,0.3,"Nasyp niekontrolowany"],[0.3,2.4,"Glina piaszczysta, twardoplastyczna"],[2.4,5.1,"Piasek drobny, średnio zagęszczony"],[5.1,7.2,"Ił pylasty"]];
    const lines=[L("Od [m]",60,240),L("Do [m]",130,240),L("Opis gruntu",220,240),
      ...rows.flatMap(([a,b,t],k)=>[L(a.toFixed(2),60,300+50*k,32),L(b.toFixed(2),130,300+50*k,32),L(t,220,300+50*k)])];
    expect(layers(readDocument([page(1,lines)]))).toEqual(rows.map(([a,b,t])=>[a,b,t]));
  });

  it("takes neither a table of contents nor a table of test results for a log",()=>{
    const contents=[["1.1","Introduction","3"],["1.2","Scope of the investigation","4"],["2.1","Site description","6"],["2.2","Geology","7"],["3.1","Fieldwork","9"]]
      .flatMap(([n,t,p],k)=>[L(n,60,300+40*k,21),L(t,120,300+40*k),L(p,800,300+40*k,8)]);
    const results=[["1.00","24","48","22"],["2.50","31","55","25"],["4.00","19","40","18"],["5.50","27","51","23"]]
      .flatMap((row,k)=>row.map((v,c)=>L(v,60+120*c,300+40*k,28)));
    expect(readDocument([page(1,[L("Contents",40,40),...contents])]).logs).toEqual([]);
    expect(readDocument([page(1,[L("w LL PL",180,250),...results])]).logs).toEqual([]);
  });

  it("carries a table on to the next sheet, where its depths carry on, with no ID on it",()=>{
    const r=readDocument([page(1,bases([[0.4,"Mutterboden, humos"],[2.1,"Schluff, steif"],[4.8,"Mittelsand"],[6,"Ton, schluffig"]])),
      page(2,bases([[7.5,"Kies, sandig"],[9.2,"Ton, halbfest"],[12,"Tonstein, verwittert"]],120,false))]);
    expect(r.logs).toHaveLength(1);
    expect(r.logs[0].pages).toEqual([1,2]);
    expect(layers(r)!.slice(3)).toEqual([[4.8,6,"Ton, schluffig"],[6,7.5,"Kies, sandig"],[7.5,9.2,"Ton, halbfest"],[9.2,12,"Tonstein, verwittert"]]);
  });
});

describe("columns pointed out by a reviewer",()=>{
  // Whole-metre depths, as some forms print them: not taken for depths without a reviewer.
  const form=(n:number,width=1000,f=1)=>page(n,[L("Profundidad",60*f,240),L("Descripción del suelo",200*f,240),
    ...[[1,"Relleno antrópico"],[3,"Arcilla limosa marrón"],[7,"Arena fina densa"]].flatMap(([d,t],k)=>[L(String(d),70*f,300+60*k,10),L(String(t),200*f,300+60*k)])],width);
  const mapping:ColumnMapping={depth:{x0:70,x1:80},text:{x0:200,x1:340},width:1000};

  it("reads a page with the two columns tapped, and the same columns on pages laid out alike",()=>{
    expect(readDocument([form(1)]).logs).toEqual([]);
    const r=readDocument([form(1)],{mappings:new Map([[1,mapping]])});
    expect(layers(r)).toEqual([[0,1,"Relleno antrópico"],[1,3,"Arcilla limosa marrón"],[3,7,"Arena fina densa"]]);
    expect(r.logs[0].layout).toBe("mapped");
    // A second sheet drawn twice as wide is read with the columns scaled to it; a page laid out otherwise is left.
    const found=mapPages([form(2,2000,2),page(3,[L("Plan of the site",40,40)])],mapping);
    expect([...found.keys()]).toEqual([2]);
    expect(found.get(2)!.depth).toEqual({x0:140,x1:160});
  });
});
