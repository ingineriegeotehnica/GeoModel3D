import {test,expect,type Browser} from "@playwright/test";
import {prepare,openInput,saved,downloadJson} from "./helpers";
import type {GeoProject} from "../../src/schema";
import {makePdf,print} from "../fixtures/synthetic-log-pdf";

// Create a native-text PDF in Chromium. The schedule and log have no shared page
// and the only geographic link is the printed hole identifier.
async function mixedReport(browser:Browser,duplicate:boolean){
  const sheet=await browser.newPage();
  try{
    await sheet.setContent(`<style>
      @page{size:A4;margin:20mm}body{font:12pt Arial}section{break-after:page}section:last-child{break-after:auto}
      table{width:100%;border-collapse:collapse}td,th{padding:6px;text-align:left}
      </style><section><h1>Executive summary</h1><p>Site investigation for an approach road. The field records follow.</p></section>
      <section><h2>Borehole location schedule</h2><table>
      <tr><th>Borehole ID</th><th>Easting (m)</th><th>Northing (m)</th><th>Ground level (m)</th></tr>
      <tr><td>BH-04</td><td>432100</td><td>5867100</td><td>42.5</td></tr>
      ${duplicate?"<tr><td>BH-04</td><td>432208</td><td>5867105</td><td>41.8</td></tr>":""}
      </table></section><section><h2>Borehole log</h2><p>Borehole No: BH-04</p>
      <table><colgroup><col style="width:11%"><col style="width:11%"><col></colgroup>
      <tr><th>From (m)</th><th>To (m)</th><th>Description</th></tr>
      <tr><td>0.00</td><td>2.00</td><td>Soft brown clay</td></tr><tr><td>2.00</td><td>6.00</td><td>Dense sand</td></tr></table></section>`);
    return await sheet.pdf({preferCSSPageSize:true});
  }finally{await sheet.close()}
}

for(const duplicate of [false,true])test(duplicate?"conflicting survey rows require a decision":"joins a schedule and log from separate source pages",async({browser,page})=>{
  test.setTimeout(90_000);
  const pdf=await mixedReport(browser,duplicate);
  await prepare(page);await page.goto("/?backend=webgl#input");await openInput(page);
  await page.locator(".pdf-file").setInputFiles({name:"investigation.pdf",mimeType:"application/pdf",buffer:pdf});
  await page.getByRole("button",{name:"Agree",exact:true}).click();
  const review=page.getByRole("dialog",{name:"Borehole logs read from documents"});
  await review.getByRole("button",{name:"Clear selection"}).click();
  await review.getByLabel("Read page 2",{exact:true}).check();
  await review.getByLabel("Read page 3",{exact:true}).check();
  await review.getByRole("button",{name:"Read selected pages"}).click();
  await expect(review.locator("#dr-f-id")).toHaveValue("BH-04");
  await expect(review.locator("#dr-f-x")).toHaveValue("");
  const schedule=review.getByRole("region",{name:"Collar schedule"});
  await expect(schedule.locator("[data-schedule-use]")).toHaveCount(duplicate?2:1);
  if(duplicate){
    await review.locator(".dr-use").click();
    await expect(review).toBeVisible();
    await expect(review.locator("#dr-f-x")).toHaveValue("");
  }
  const choice=duplicate?"1":"0";
  await schedule.locator(`[data-schedule-view="${choice}"]`).click();
  await expect(review.locator(".dr-pageno")).toContainText("Page 2");
  await schedule.locator(`[data-schedule-use="${choice}"]`).click();
  await expect(review.locator("#dr-f-x")).toHaveValue(duplicate?"432208":"432100");
  await review.locator(".dr-use").click();
  await expect(review).toHaveCount(0);
  await saved(page);
  const project=await downloadJson<GeoProject>(page,".ws-json");
  expect(project.boreholes).toHaveLength(1);
  const [hole]=project.boreholes;
  expect(hole).toMatchObject({id:"BH-04",x:duplicate?432208:432100,y:duplicate?5867105:5867100,z:duplicate?41.8:42.5});
  expect(hole.intervals.map(i=>[i.from,i.to])).toEqual([[0,2],[2,6]]);
  const evidence=project.evidence!;
  const fields=evidence.records.find(r=>r.id===hole.evidenceId)!.fields;
  expect(fields.id.boxes.map(b=>b.page)).toContain(3);
  expect(fields.x.boxes.map(b=>b.page)).toContain(2);
  expect(evidence.sources[0].pages.map(p=>p.page).sort()).toEqual([2,3]);
});

test("Qwen column review abstains, cancels on navigation and applies only to the reviewed sheet",async({page})=>{
  test.setTimeout(90_000);
  const beds=["Ochre sandy clay","Fine grey sand","Angular gravel","Blue clay"];
  const bases=["1.25","2.62","4.18","6.35"];
  const sheet=(name:string)=>[print(name,65,32),print("Boundary below surface (m)",55,100),print("Instrument output",265,100),print("Stratum description",475,100),
    ...beds.flatMap((bed,i)=>[print(bases[i],60,165+i*56),print(["0.09","0.15","0.32","0.61"][i],270,165+i*56),print(bed,480,165+i*56)])];
  const pdf=makePdf([sheet("Field record North"),sheet("Field record South")]);
  await prepare(page);
  // Run the application and its PDF worker normally. Only the model response
  // is controlled, so this regression runs in CI without downloading weights.
  await page.addInitScript(()=>{
    let calls=0;
    const stopped:number[]=[];
    Object.assign(window,{columnChecksStopped:stopped});
    window.Worker=new Proxy(window.Worker,{
      construct(original,args){
        if(!String(args[0]).includes("reportQwen.worker"))return Reflect.construct(original,args);
        const attempt=++calls;
        return {
          onmessage:null as ((event:{data:unknown})=>void)|null,
          postMessage(this:{onmessage:((event:{data:unknown})=>void)|null},request:{columns:{examples:string[]}[]}){
            this.onmessage?.({data:{progress:"Evaluating fixture columns"}});
            if(attempt===2)return;
            const column=(sample:string)=>{
              const i=request.columns.findIndex(c=>c.examples.includes(sample));
              if(i<0)throw new Error("Missing source example: "+sample);
              return "ABCDEFGH"[i];
            };
            this.onmessage?.({data:{columns:attempt===1?{depth:"X",material:"X"}:{depth:column("1.25"),material:column("Ochre sandy clay")}}});
          },
          terminate(){stopped.push(attempt)}
        };
      }
    });
  });
  await page.goto("/?backend=webgl#input");await openInput(page);
  await page.locator(".pdf-file").setInputFiles({name:"field-records.pdf",mimeType:"application/pdf",buffer:Buffer.from(pdf)});
  await page.getByRole("button",{name:"Agree",exact:true}).click();
  const review=page.getByRole("dialog",{name:"Borehole logs read from documents"});
  await review.getByRole("button",{name:"Read selected pages"}).click();
  await expect(review.getByText("No borehole log was read.",{exact:true})).toBeVisible();
  const check=review.getByText("Check columns with Qwen",{exact:true});
  const run=review.getByRole("button",{name:"Check this page"}),accept=review.getByRole("button",{name:"Use suggested columns on this page"});
  await check.click();await run.click();
  await expect(review.getByText(/Qwen could not distinguish both columns/)).toBeVisible();
  await expect(accept).toBeHidden();
  await run.click();
  await expect(review.getByText("Evaluating fixture columns")).toBeVisible();
  await review.getByRole("button",{name:"Next page"}).click();
  await expect(review.locator(".dr-pageno")).toHaveText("Page 2 of 2");
  expect(await page.evaluate(()=>(window as unknown as {columnChecksStopped:number[]}).columnChecksStopped)).toContain(2);
  await check.click();
  await expect(run).toBeEnabled();await expect(accept).toBeHidden();
  await review.getByRole("button",{name:"Previous page"}).click();
  await check.click();await run.click();
  await expect(review.locator(".dr-column-evidence")).toContainText("1.25");
  await expect(review.locator(".dr-column-evidence")).toContainText("Ochre sandy clay");
  await expect(review.getByText("No borehole log was read.",{exact:true})).toBeVisible();
  await accept.click();
  await expect(review.getByLabel("Layer 4, To (m)",{exact:true})).toHaveValue("6.35");
  await expect(review.getByLabel("Layer 1, description",{exact:true})).toHaveValue("Ochre sandy clay");
  await expect(review.getByRole("tab")).toHaveCount(1);
  await review.getByRole("button",{name:"Next page"}).click();
  await expect(review.locator(".dr-pageno")).toHaveText("Page 2 of 2");
  await expect(review.locator(".dr-map")).toBeVisible();
});
