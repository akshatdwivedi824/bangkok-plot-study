// Every number the engine uses, with its source clause. Zone Y.9 only.
export type Use = 'condo' | 'hotel' | 'office';
export type Klass = 'low' | 'high';
export type EdgeKind = 'road' | 'neighbour' | 'canal';
/** est: width is a map estimate. set: a person chose what this side faces. */
export interface Edge { kind: EdgeKind; width: number; name?: string; est?: boolean; set?: boolean }

export const Y9 = { far: 7, osr: 0.045, plantingShare: 0.5 };
export const HIGH = { height: 23, gfa: 10000, clear: 6, laneW: 6, access: 12, row: 10, rowBig: 18, gfaBig: 30000 };
export const USES: Record<Use, {
  label: string; openMin: number; f2f: number; f2fLow: number; ground: number; groundLow: number; depth: number; towerW: number[]; towerL: number; unit: string; eff: number;
}> = {
  condo: { label: 'Condominium', openMin: 0.3, f2f: 3.1, f2fLow: 2.86, ground: 4, groundLow: 2.9, depth: 18, towerW: [18, 20, 22, 24], towerL: 42, unit: 'units', eff: 0.75 },
  hotel: { label: 'Hotel', openMin: 0.1, f2f: 3.2, f2fLow: 3.1, ground: 5, groundLow: 4.2, depth: 18, towerW: [16, 18, 20], towerL: 48, unit: 'rooms', eff: 0.65 },
  office: { label: 'Office', openMin: 0.1, f2f: 4, f2fLow: 3.75, ground: 5, groundLow: 4.1, depth: 26, towerW: [24, 28, 32], towerL: 50, unit: 'm² net', eff: 0.78 },
};
export const PARK = { m2PerCar: 30, f2f: 2.9 };

/** BB44 cl.50: distance from the road edge. */
export const roadSetback = (row: number) => row < 10 ? Math.max(0, 6 - row / 2) : row <= 20 ? row / 10 : 2;
/** BB44 cl.54/55: openings to a private boundary. */
export const sideSetback = (top: number) => top <= 9 ? 2 : 3;
/** MR56 cl.40(2): planted strip beside a public canal. */
export const canalStrip = (w: number) => w < 10 ? 3 : 6;
/** BB44 cl.49 rearranged: distance from the road edge needed at height h. */
export const planeSetback = (h: number, row: number) => Math.max(0, h / 2 - row);
/** BB44 cl.5(101) */
export const isLarge = (gfa: number, h: number) => gfa > 2000 || (h >= 15 && gfa > 1000);

/** BB44 cl.83-85 */
export function carsFor(use: Use, gfa: number, h: number, usable: number, unitSize: number): number {
  const large = isLarge(gfa, h) ? Math.ceil(gfa / 120) : 0;
  if (use === 'condo') return Math.max(large, unitSize >= 60 ? unitsFor(use, usable, unitSize) : 0);
  if (use === 'office') return Math.max(large, usable >= 300 ? Math.ceil(usable / 60) : 0);
  const r = unitsFor(use, usable, unitSize); return Math.max(large, r ? 10 + Math.ceil(Math.max(0, Math.min(r, 100) - 30) / 5) + Math.ceil(Math.max(0, r - 100) / 10) : 0);
}
export const unitsFor = (use: Use, usable: number, unitSize: number) => use === 'office' ? 0 : Math.floor(usable * USES[use].eff / unitSize);

export type RuleId = 'far' | 'open' | 'planting' | 'roadSetback' | 'boundary' | 'plane' | 'klass' | 'access' | 'lane' | 'frontage' | 'use' | 'parking' | 'canal' | 'splay' | 'spacing' | 'sum' | 'inside' | 'street';
export const RULES: Record<RuleId, { title: string; cite: string; th?: string; plain: string }> = {
  far: { title: 'Floor area ratio', cite: 'MR 2556 cl.16(1)', th: 'อัตราส่วนพื้นที่อาคารรวมต่อพื้นที่ดิน', plain: 'Total floor area may not exceed 7 times the land. Parking floors inside the building count.' },
  open: { title: 'Open space', cite: 'MR 2556 cl.16(2) · BB44 cl.52', th: 'ที่ว่าง', plain: 'Uncovered ground: at least 4.5% of floor area, and never under 30% of the land for housing or 10% for hotels and offices. The larger one applies.' },
  planting: { title: 'Permeable planting', cite: 'MR 2556 cl.16(2)', th: 'พื้นที่น้ำซึมผ่านได้เพื่อปลูกต้นไม้', plain: 'Half of the required open space must be soil that drains, with planting. The fire lane does not count.' },
  roadSetback: { title: 'Road setback', cite: 'BB44 cl.50', th: 'ระยะร่นแนวอาคาร', plain: 'Under 10 m of road: 6 m from its centreline. 10 to 20 m: a tenth of its width. Wider: 2 m.' },
  boundary: { title: 'Distance to boundary', cite: 'MR33 cl.4 · BB44 cl.54–55', th: 'ระยะห่างจากเขตที่ดิน', plain: 'High-rise or extra-large: 6 m from every boundary. Otherwise 2 m up to 9 m high and 3 m above.' },
  plane: { title: 'Height plane', cite: 'BB44 cl.49', th: 'ความสูงไม่เกิน 2 เท่าของระยะราบ', plain: 'No point may be higher than twice its distance to the far side of the road. Wider road, taller building.' },
  klass: { title: 'High-rise law', cite: 'MR33 cl.1–2', th: 'อาคารสูง / อาคารขนาดใหญ่พิเศษ', plain: '23 m or taller, or 10,000 m² or more in one building, needs 12 m of frontage on a 10 m road. Above 30,000 m² the road must be 18 m.' },
  access: { title: 'Fire-engine access', cite: 'MR33 cl.2 para 3', th: 'ทางเข้าออกของรถดับเพลิง', plain: 'The land must stay at least 12 m wide from the road all the way to the building.' },
  lane: { title: 'Fire lane', cite: 'MR33 cl.3', th: 'ถนนโดยรอบอาคาร 6 เมตร', plain: 'A clear 6 m road all the way around the building, inside the plot.' },
  frontage: { title: 'Facing the road', cite: 'BB44 cl.52(6), 53', th: 'แนวอาคารด้านประชิดทางสาธารณะ', plain: 'More than 1/8 of the outline must face the road within 20 m. If not, 12 m of open space is needed in front, with a 6 m driveway.' },
  use: { title: 'Use allowed here', cite: 'MR 2556 cl.16(8), (10), 36–37', th: 'การใช้ประโยชน์ที่ดิน', plain: 'Condos: no limit. Hotels over 80 rooms: 12 m road. Offices over 10,000 m²: 16 m road. Or within 500 m of a station platform.' },
  parking: { title: 'Car parking', cite: 'BB44 cl.83–85', th: 'ที่จอดรถ', plain: 'The larger of the count for the use and, for large buildings, one car per 120 m² of floor area.' },
  canal: { title: 'Canal strip', cite: 'MR 2556 cl.40(2)', th: 'ที่ว่างริมแหล่งน้ำสาธารณะ', plain: 'Planted strip along a public canal: 3 m if the canal is under 10 m wide, otherwise 6 m.' },
  splay: { title: 'Corner cut-off', cite: 'BB44 cl.51', th: 'ปาดมุม', plain: 'Where two roads of 3 to 8 m meet at under 135°, the corner is cut back by 4 m.' },
  spacing: { title: 'Gap between buildings', cite: 'BB44 cl.55', th: 'ที่ว่างโดยรอบอาคาร', plain: 'Each building keeps its own clear space: 1 m each up to 15 m high, 2 m each above. We design for 6 m.' },
  inside: { title: 'Inside the plot', cite: 'Drawing check', plain: 'Every floor lies inside the plot outline.' },
  street: { title: 'Clear of public roads', cite: 'Mapped road check', plain: 'No part of the building stands on a mapped public road.' },
  sum: { title: 'Floor areas add up', cite: 'Drawing check', plain: 'Each floor is measured again from its drawn outline and added up.' },
};
