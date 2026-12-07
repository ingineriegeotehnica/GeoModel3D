// Kilic-Eye architecture: the pipeline (a) zooms into the network (b), whose output goes through the schema mask (c).
// Slide format (960 x 540 pt): read on the Hugging Face model card at ~800 px. Facts: docs/facts.md.
import * as D from '../engine/cs.js';
export const figure = { width: 338.7, height: 190.5, name: 'kilic_eye_architecture', format: 'slide' };

const K = {
  ink: '#2b2b2b', text: '#1a1a1a', mid: '#6b6b6b', light: '#bdbdbd', faint: '#ececec',
  blue: '#0072B2', blueTint: '#E6F0F8', red: '#D55E00', green: '#009E73',
  emb: '#F9D8DC', delta: '#D3EDE4', attn: '#FDDBB0', ffn: '#CFE3F3', norm: '#F2ECB0', paper: '#FAFAFA',
};
const S = { head: 19, label: 16, small: 14, panel: 22 };
const MONO = '"Liberation Mono", "DejaVu Sans Mono", "Courier New", monospace';
const LW = 1.1;

export default function draw(F, L) {
  L.STYLE.font.family = "'Liberation Sans', Arial, Helvetica, sans-serif";   // Arial is not installed here
  const T = (p, x, y, s, o = {}) => L.text(p, x, y, s, { size: S.label, valign: 'middle', ...o });
  const heading = (P, s, color) => T(P, 30, 13, s, { size: S.head, weight: 'bold', color: color ?? K.text });
  const link = (p, a, b, o = {}) => D.link(p, a, b, { F, outline: LW, width: LW, relate: true, ...o });

  // ---------------- a: Reading a log ----------------
  const a = F.panel('a', { x: 2, y: 2, w: 334, h: 72, labelSize: S.panel });
  heading(a, 'Reading a log');

  // log sheet (illustrative synthetic log)
  const ty0 = 66, sx = 6, sy = 66, sw = 84, sh = 88;
  L.rect(a, sx, sy, sw, sh, { fill: '#fff', stroke: K.ink, width: LW });
  L.rect(a, sx, sy, sw, 16, { fill: K.faint, stroke: K.ink, width: LW });
  L.line(a, [sx + 6, sy + 6], [sx + 50, sy + 6], { stroke: K.mid, width: 1.4 });
  L.line(a, [sx + 6, sy + 11], [sx + 34, sy + 11], { stroke: K.mid, width: 1.4 });
  const c1 = sx + 13, c2 = sx + 28, c3 = sx + 70, top = sy + 16, bot = sy + sh;
  [c1, c2, c3].forEach((x) => L.line(a, [x, top], [x, bot], { stroke: K.ink, width: 0.8 }));
  for (let y = top + 8; y < bot; y += 8) L.line(a, [sx, y], [sx + 4, y], { stroke: K.ink, width: 0.8 });
  const bnd = top + 30;   // clay over sand
  L.rect(a, c1, top, c2 - c1, bnd - top, { fill: '#E9E2D0' });
  L.rect(a, c1, bnd, c2 - c1, bot - bnd, { fill: '#F5E9B8' });
  for (let y = top + 5; y < bnd - 2; y += 6) for (let x = c1 + 2; x < c2 - 4; x += 6) L.line(a, [x, y], [x + 3.5, y], { stroke: '#7d6f52', width: 0.8 });
  for (let y = bnd + 4; y < bot - 2; y += 6) for (let x = c1 + 3 + ((y / 6) % 2) * 3; x < c2 - 2; x += 6) L.circle(a, x, y, 0.8, { fill: '#8a7440' });
  L.line(a, [c1, bnd], [c3, bnd], { stroke: K.ink, width: 0.8 });
  [[top + 8, 30], [top + 15, 22], [bnd + 8, 32], [bnd + 15, 26], [bnd + 22, 18]].forEach(([y, w]) => L.line(a, [c2 + 4, y], [c2 + 4 + w, y], { stroke: K.mid, width: 1.4 }));
  [[top + 12, 4], [top + 24, 6], [bnd + 10, 9], [bnd + 23, 11], [bnd + 36, 12]].forEach(([y, n]) => L.circle(a, c3 + 2 + n * 0.8, y, 1.6, { fill: K.ink }));
  F.anchor('sheet.right', a.node, sx + sw, sy + sh / 2);
  T(a, sx, ty0 - 12, 'Log page', { weight: 'bold' });

  // page text card
  const tx = 116, ty = 66, tw = 158, th = 86;
  L.rect(a, tx, ty, tw, th, { fill: K.paper, stroke: K.ink, width: LW, r: 3 });
  T(a, tx, ty - 12, 'Page text', { weight: 'bold' });
  ['BH-3  GL 12.40 m', '1.20  Soft CLAY', '4.50  Dense SAND'].forEach((s, i) =>
    T(a, tx + 8, ty + 20 + i * 23, s, { size: S.small, family: MONO }));
  F.anchor('text.left', a.node, tx, ty + th / 2); F.anchor('text.right', a.node, tx + tw, ty + th / 2);
  T(a, 104, sy + sh + 14, 'PDF text or PP-OCRv6', { anchor: 'middle', size: S.small, color: K.mid });
  link(a, 'sheet.right', 'text.left', { outline: 0 });

  // Kilic-Eye
  const kx = 300, ky = 70, kw = 126, kh = 78;
  D.box(a, kx, ky, kw, kh, { fill: K.blueTint, stroke: K.blue, width: 2.2, r: 5, F, name: 'ke' });
  T(a, kx + kw / 2, ky + 30, 'Kilic-Eye', { anchor: 'middle', size: 18, weight: 'bold', color: K.blue });
  T(a, kx + kw / 2, ky + 52, '0.8B', { anchor: 'middle', size: S.label, color: K.blue });
  D.flame(a, kx + kw - 13, ky + 14, 12);
  link(a, 'text.right', 'ke.left', { outline0: 0, outline: 2.2 });

  // JSON card
  const jx = 452, jy = 66, jw = 196, jh = 86;
  L.rect(a, jx, jy, jw, jh, { fill: K.paper, stroke: K.ink, width: LW, r: 3 });
  T(a, jx, jy - 12, 'JSON', { weight: 'bold' });
  ['"borehole\\_id": "BH-3"', '"depth\\_unit": "m"', '"base\\_depth": 1.2', '"material": "clay"'].forEach((s, i) =>
    T(a, jx + 8, jy + 15 + i * 19, s, { size: S.small, family: MONO }));
  F.anchor('json.left', a.node, jx, jy + jh / 2); F.anchor('json.right', a.node, jx + jw, jy + jh / 2);
  link(a, 'ke.right', 'json.left', { outline0: 2.2, outline: 0 });

  // validation
  const vx = 672, vy = 66, vw = 150, vh = 86;
  D.box(a, vx, vy, vw, vh, { fill: '#fff', stroke: K.ink, width: LW, r: 3, F, name: 'val' });
  T(a, vx, vy - 12, 'Validation', { weight: 'bold' });
  ['numbers on page', 'depths in order', 'position on map'].forEach((s, i) => {
    T(a, vx + 10, vy + 20 + i * 23, '✓', { size: S.small, weight: 'bold', color: K.green });
    T(a, vx + 26, vy + 20 + i * 23, s, { size: S.small });
  });
  link(a, 'json.right', 'val.left', { outline0: 0 });

  // outcomes
  D.box(a, 842, 66, 104, 40, { fill: '#fff', stroke: K.ink, width: LW, r: 3, F, name: 'gm' });
  T(a, 894, 78, 'GeoModel3D', { anchor: 'middle', size: S.small, weight: 'bold' });
  T(a, 894, 95, '3-D model', { anchor: 'middle', size: S.small });
  D.box(a, 842, 112, 104, 40, { fill: '#fff', stroke: K.mid, width: LW, r: 3, dash: '4 3', F, name: 'rev' });
  T(a, 894, 124, 'Manual', { anchor: 'middle', size: S.small }); T(a, 894, 141, 'review', { anchor: 'middle', size: S.small });
  link(a, [822, 86], 'gm.left', { relFrom: 'val.right', relTo: 'gm.left' });
  link(a, [822, 132], 'rev.left', { dash: '4 3', stroke: K.mid, relFrom: 'val.right', relTo: 'rev.left', kind: 'flags' });

  // guard: a page that is not a borehole log
  D.box(a, 190, 16, 130, 28, { fill: K.faint, stroke: K.mid, width: LW, r: 3, F, name: 'other' });
  T(a, 255, 30, 'Other document', { anchor: 'middle', size: S.small, color: K.mid });
  D.box(a, 452, 16, 196, 28, { fill: K.faint, stroke: K.mid, width: LW, r: 3, F, name: 'empty' });
  T(a, 462, 30, '{"boreholes": []}', { size: S.small, family: MONO, color: K.mid });
  D.route(a, [[320, 30], [340, 30], [340, 70]], { head: 'fill', stroke: K.mid, width: LW, F, relFrom: 'other', relTo: 'ke', relate: true, kind: 'guard' });
  D.route(a, [[386, 70], [386, 30], [452, 30]], { head: 'fill', stroke: K.mid, width: LW, F, relFrom: 'ke', relTo: 'empty', relate: true, kind: 'guard' });

  // ---------------- b: Inside Kilic-Eye ----------------
  const b = F.panel('b', { x: 2, y: 80, w: 222, h: 108, labelSize: S.panel });
  heading(b, 'Inside Kilic-Eye', K.blue);
  // zoom from the Kilic-Eye box
  L.rect(b, 2, 30, 614, 250, { fill: 'none', stroke: K.blue, width: 1.2, dash: '5 4', r: 6 });
  const zb = L.toLocal(F, b, F.at('ke.bl')), zr = L.toLocal(F, b, F.at('ke.br'));
  L.line(b, zb, [2, 30], { stroke: K.blue, width: 1, dash: '5 4', opacity: 0.7 });
  L.line(b, zr, [616, 30], { stroke: K.blue, width: 1, dash: '5 4', opacity: 0.7 });

  const cy = 160;
  // vision encoder: frozen, not on the text route
  D.box(b, 14, 48, 124, 50, { fill: '#f1f1f1', stroke: K.light, width: LW, r: 3, badge: 'lock', badgeAt: 'tr', badgeSize: 12, name: 'vis', F });
  T(b, 72, 64, 'Vision encoder', { anchor: 'middle', size: S.small, color: K.mid });
  T(b, 72, 82, 'not used', { anchor: 'middle', size: S.small, color: K.mid });
  // embedding
  D.box(b, 18, cy - 38, 104, 76, { fill: K.emb, stroke: K.ink, width: LW, r: 3, F, name: 'emb' });
  T(b, 70, cy - 10, 'Token', { anchor: 'middle' }); T(b, 70, cy + 10, 'embedding', { anchor: 'middle' });
  D.flame(b, 112, cy - 28, 12);
  // 6x frame with 3x DeltaNet group and the attention layer
  D.repeatFrame(b, 168, 52, 300, 204, { label: '6×', labelSide: 'left', size: S.label, r: 7, width: LW, fill: '#F4F4F4', labelAt: 0.12 });
  D.repeatFrame(b, 178, 70, 150, 172, { label: '3×', labelSide: 'right', size: S.label, r: 6, width: LW, fill: '#E9E9E9', labelAt: 0.08, labelGap: -26 });
  const bh = 120, by = cy - bh / 2;
  D.box(b, 186, by, 70, bh, { fill: K.delta, stroke: K.ink, width: LW, r: 3, F, name: 'dn' });
  T(b, 221, cy - 26, 'Gated', { anchor: 'middle' }); T(b, 221, cy - 8, 'DeltaNet', { anchor: 'middle' });
  T(b, 221, cy + 20, 'linear', { anchor: 'middle', size: S.small, color: K.mid }); T(b, 221, cy + 36, 'attention', { anchor: 'middle', size: S.small, color: K.mid });
  D.box(b, 270, by, 50, bh, { fill: K.ffn, stroke: K.ink, width: LW, r: 3, F, name: 'f1' });
  T(b, 295, cy - 8, 'FFN', { anchor: 'middle' });
  D.box(b, 340, by, 70, bh, { fill: K.attn, stroke: K.ink, width: LW, r: 3, F, name: 'ga' });
  T(b, 375, cy - 26, 'Gated', { anchor: 'middle' }); T(b, 375, cy - 8, 'Attention', { anchor: 'middle', size: 15 });
  T(b, 375, cy + 20, 'full', { anchor: 'middle', size: S.small, color: K.mid }); T(b, 375, cy + 36, 'attention', { anchor: 'middle', size: S.small, color: K.mid });
  D.box(b, 412 + 2, by, 46, bh, { fill: K.ffn, stroke: K.ink, width: LW, r: 3, F, name: 'f2' });
  T(b, 437, cy - 8, 'FFN', { anchor: 'middle' });
  D.flame(b, 456, 66, 12);
  link(b, 'emb.right', [168, cy], { relFrom: 'emb', relTo: 'dn' });
  link(b, 'dn.right', 'f1.left'); link(b, 'f1.right', 'ga.left'); link(b, 'ga.right', 'f2.left', { outline0: LW });
  // norm + head
  D.box(b, 492, cy - 50, 18, 100, { fill: K.norm, stroke: K.ink, width: LW, r: 2, F, name: 'nrm' });
  T(b, 501, cy + 64, 'RMSNorm', { anchor: 'middle', size: S.small });
  link(b, 'f2.right', 'nrm.left', { relFrom: 'f2', relTo: 'nrm' });
  D.box(b, 528, cy - 38, 72, 76, { fill: K.emb, stroke: K.ink, width: LW, r: 3, F, name: 'head' });
  T(b, 564, cy - 10, 'LM', { anchor: 'middle' }); T(b, 564, cy + 10, 'head', { anchor: 'middle' });
  link(b, 'nrm.right', 'head.left');
  // tied weights
  D.wire(b, 'emb.bottom', 'head.bottom', { F, via: [[70, 268], [564, 268]], dash: '4 3', stroke: K.mid, width: LW, relate: true, kind: 'tied' });
  T(b, 320, 268, 'tied weights', { anchor: 'middle', size: S.small, color: K.mid, halo: true });

  // legend for the badges
  D.flame(b, 492, 52, 12); T(b, 504, 52, 'fine-tuned', { size: S.small });
  D.lock(b, 492, 76, 9); T(b, 504, 76, 'frozen', { size: S.small });

  // ---------------- c: Constrained decoding ----------------
  const c = F.panel('c', { x: 228, y: 80, w: 108, h: 108, labelSize: S.panel });
  heading(c, 'Constrained decoding', K.red);
  T(c, 4, 46, 'Text so far', { size: S.small, color: K.mid });
  T(c, 4, 66, '"depth\\_unit": "', { size: S.small, family: MONO });
  L.rect(c, 142, 32, 162, 48, { fill: K.paper, stroke: K.ink, width: LW, r: 3 });
  T(c, 149, 46, 'schema.json', { size: S.small, weight: 'bold' });
  T(c, 149, 66, '"enum": ["m","ft"]', { size: S.small, family: MONO });
  const toks = [['metres', 0], ['m', 1], ['ft', 1], ['M', 0]];
  const chipX = 24, chipW = 84, y0 = 102, pitch = 34, mx = 160;
  T(c, chipX + chipW / 2, y0 - 12, 'Logits', { anchor: 'middle', size: S.small, color: K.mid });
  toks.forEach(([s, ok], i) => {
    const y = y0 + i * pitch;
    D.box(c, chipX, y, chipW, 26, { fill: ok ? '#fff' : K.faint, stroke: ok ? K.ink : K.light, width: LW, r: 4 });
    T(c, chipX + chipW / 2, y + 13, s, { anchor: 'middle', size: S.small, family: MONO, color: ok ? K.text : K.mid });
    L.line(c, [chipX + chipW, y + 13], [mx, y + 13], { stroke: ok ? K.ink : K.light, width: LW });
    if (!ok) {
      L.line(c, [chipX + 10, y + 13], [chipX + chipW - 10, y + 13], { stroke: K.mid, width: 1 });
      T(c, mx + 22, y + 13, '−∞', { size: S.small, color: K.red, weight: 'bold' });
    }
  });
  const ym = y0 + 1.5 * pitch + 13;   // between the two allowed rows
  [1, 2].forEach((i) => L.polyline(c, [[mx + 14, y0 + i * pitch + 13], [mx + 40, y0 + i * pitch + 13], [mx + 58, ym]], { stroke: K.ink, width: LW, fill: 'none' }));
  L.rect(c, mx, y0 - 6, 14, 4 * pitch + 4, { fill: K.red, r: 3 });
  T(c, mx + 7, y0 + 4 * pitch + 12, 'Schema mask', { anchor: 'middle', size: S.small, weight: 'bold', color: K.red });
  D.link(c, [mx + 7, 80], [mx + 7, y0 - 6], { width: LW, outline: 0 });
  D.box(c, 236, ym - 14, 60, 28, { fill: K.blue, stroke: K.blue, width: LW, r: 4, F, name: 'tok' });
  T(c, 266, ym, 'm', { anchor: 'middle', size: S.small, family: MONO, color: '#fff', weight: 'bold' });
  D.link(c, [mx + 58, ym], [236, ym], { width: LW, outline: LW });
  T(c, 266, ym - 46, 'highest', { anchor: 'middle', size: S.small }); T(c, 266, ym - 30, 'allowed', { anchor: 'middle', size: S.small });
  // logits in from b; loop back to the embedding
  const yIn = L.mm(80) + 160;
  link(F.root, 'head.right', [L.mm(228) + chipX - 10, yIn], { outline0: LW, outline: 0, relFrom: 'head', relTo: 'tok', kind: 'logits' });
  L.line(F.root, [L.mm(228) + chipX - 10, L.mm(80) + y0], [L.mm(228) + chipX - 10, L.mm(80) + y0 + 3 * pitch + 26], { stroke: K.ink, width: LW });
  const loopA = L.toLocal(F, F.root, F.at('tok.bottom'));
  const embB = F.at('emb.bottom'), yl = L.mm(80) + 296, xl = L.mm(2) + 36;
  D.route(F.root, [loopA, [loopA[0], yl], [xl, yl], [xl, embB.y]],
    { head: 'fill', stroke: K.blue, width: 1.4, radius: 8, F, relFrom: 'tok', relTo: 'emb', relate: true, kind: 'loop' });
  T(F.root, L.mm(228) + 60, yl, 'append, next step', { anchor: 'middle', size: S.small, color: K.blue, halo: true });
}
