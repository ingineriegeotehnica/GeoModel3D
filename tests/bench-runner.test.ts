import {describe,it,expect} from "vitest";
import {loggedN} from "../bench/runner/spt";
import {sptN} from "../src/schema";

// The benchmark runner's N value for invented tests. The reader keeps a complete drive under a "(blows/ft)" heading as
// 30.5 cm (tests/docread.test.ts), and the review rounds it to 305 mm.
describe("benchmark runner N value",()=>{
  it("keeps the count of a one-foot drive",()=>{
    // 305 mm was scaled to 30 cm before, which scored a count of 33 as 32.
    expect(loggedN(33,305/10)).toBe(33);
    expect(loggedN(33,30.48)).toBe(33);
    expect(loggedN(12,30)).toBe(12);
  });
  it("scales a test stopped short to 30 cm",()=>{
    expect(loggedN(50,5)).toBe(300);
    expect(loggedN(50,12.7)).toBe(118);
  });
  it("gives the N the app gives, rounded",()=>{
    for(const [blows,mm] of [[12,300],[33,305],[3,457],[50,50],[50,127]] as const)
      expect(loggedN(blows,mm/10)).toBe(Math.round(sptN({depth:1,blows,penetration:mm})));
  });
  it("keeps the blows where no penetration is given, and gives no N without blows",()=>{
    expect(loggedN(17,null)).toBe(17);
    expect(loggedN(null,30)).toBeNull();
  });
});
