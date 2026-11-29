// The N value of a penetration test as a log prints it, from its blows and the penetration of its drive in cm: the blows
// of a complete drive, else the blows scaled to 30 cm where the test stopped short. A drive of 29.5 cm or more is
// complete, as the app counts 300 mm or more (sptN, src/schema.ts): a one-foot drive (12 in, which the reader keeps as
// 30.5 cm) is the standard test, and its count is not scaled down. The same 29.5 cm parts complete tests from refusals.
export const loggedN=(blows:number|null,penetrationCm:number|null)=>
  blows===null?null:penetrationCm===null||penetrationCm>=29.5?blows:Math.round(blows*30/penetrationCm);
