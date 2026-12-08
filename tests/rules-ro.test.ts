import {it,expect} from "vitest";
import {lithologyRules,rulePattern} from "../src/rules";
const unit=(d:string)=>lithologyRules.find(r=>rulePattern(r.match).test(d))?.unit;
it("ro",()=>{
  expect(unit("Umplutură constituită din argilă nisipoasă")).toBe("Umplutură");
  expect(unit("Dală de beton.")).toBe("Umplutură");
  expect(unit("Argilă prăfoasă, cenușiu-negricioasă, cu umflări și contracții mari (PUCM), plastic vârtoasă")).toBe("Argilă PUCM");
  expect(unit("Argilă și argilă prăfoasă, cenușie, cu aspect marnos, tare")).toBe("Argilă marnoasă");
  expect(unit("Praf argilos loessoid gălbui, macroporic, sensibil la umezire")).toBe("Praf loessoid (PSU)");
  expect(unit("Argilă prăfoasă, maronie, cu rar concrețiuni calcaroase, tare")).toBe("Argilă");
  expect(unit("Nisip și nisip prăfos, maroniu, saturat")).toBe("Nisip");
  expect(unit("Nisip cu pietriș, maroniu, saturat")).toBe("Nisip");
  expect(unit("Pietriș cu nisip și bolovăniș")).toBe("Pietriș");
  expect(unit("Firm grey slightly sandy CLAY with gravel")).toBe("Clay");
  expect(unit("Sable argileux")).toBe("Sand");
});
it("leaves French and Portuguese clays to their own rules",()=>{
  expect(unit("Argile sableuse grise")).toBe("Clay");
  expect(unit("Argila arenosa, cinzenta")).toBe("Clay");
  expect(unit("Argila prafoasa, cenusie, plastic consistenta")).toBe("Argilă");
});
