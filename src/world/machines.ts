import * as THREE from 'three';
import type { MachineKind } from '../core/types';
import { breatheAll } from './atmosphere';
import type { Dims, Pose } from './human';
import { clamp, mix, smooth } from './noise';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
type Vec = THREE.Vector3;
const TAU = Math.PI * 2;

/** A machine built around one body: contact points come from the rider's proportions, so hands and feet always meet it. */
export interface Rig {
  object: THREE.Group;
  /** Advances the moving parts. `phase` counts crank turns, strides or strokes; `travel` is metres covered. */
  update(phase: number, travel: number, effort: number): void;
  pose?(phase: number, effort: number, time: number, reach: number): Pose;
}

const mat = {
  frame: (c: number) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.42, metalness: 0.2, clearcoat: 0.25, clearcoatRoughness: 0.4, specularIntensity: 0.5 }),
  black: () => new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.55, metalness: 0.2 }),
  rubber: () => new THREE.MeshStandardMaterial({ color: 0x131313, roughness: 0.92 }),
  steel: () => new THREE.MeshStandardMaterial({ color: 0xc4c8cc, roughness: 0.26, metalness: 1 }),
  dark: () => new THREE.MeshStandardMaterial({ color: 0x3a3e43, roughness: 0.38, metalness: 0.85 }),
};
type Mat = THREE.Material;
const finish = (g: THREE.Group) => { g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } }); breatheAll(g); return g; };

function tube(a: Vec, b: Vec, r1: number, m: Mat, r2 = r1, flat = 1) {
  const g = new THREE.CylinderGeometry(r2, r1, 1, 18), q = new THREE.Mesh(g, m), d = b.clone().sub(a);
  q.scale.set(flat, d.length(), 1); q.position.copy(a).add(b).multiplyScalar(0.5); q.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); return q;
}
function curve(pts: Vec[], r: number, m: Mat, seg = 40) { return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, 10), m); }
function box(w: number, h: number, d: number, p: Vec, m: Mat, bevel = 0.012) {
  const s = new THREE.Shape(), r = Math.min(bevel, w / 2.1, h / 2.1), x = w / 2 - r, y = h / 2 - r;
  s.absarc(x, y, r, 0, Math.PI / 2); s.absarc(-x, y, r, Math.PI / 2, Math.PI); s.absarc(-x, -y, r, Math.PI, Math.PI * 1.5); s.absarc(x, -y, r, Math.PI * 1.5, TAU);
  const q = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - r), bevelSize: r / 2, bevelThickness: r / 2, bevelSegments: 2, curveSegments: 5 }).translate(0, 0, -(d - r) / 2), m); q.position.copy(p); return q;
}
const axleX = (g: THREE.BufferGeometry) => g.rotateZ(Math.PI / 2);

function wheel(radius: number, spokes: number, rim: Mat, depth = 0.032) {
  const g = new THREE.Group(), st = mat.steel();
  g.add(new THREE.Mesh(new THREE.TorusGeometry(radius - 0.013, 0.0145, 14, 72).rotateY(Math.PI / 2), mat.rubber()));
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(radius - 0.024, radius - 0.024, 0.021, 72, 1, true).rotateZ(Math.PI / 2), rim));
  const prof = [new THREE.Vector2(radius - 0.024, -0.0105), new THREE.Vector2(radius - 0.024 - depth, -0.004), new THREE.Vector2(radius - 0.024 - depth, 0.004), new THREE.Vector2(radius - 0.024, 0.0105)];
  g.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 72).rotateZ(Math.PI / 2), rim));
  g.add(new THREE.Mesh(axleX(new THREE.CylinderGeometry(0.018, 0.018, 0.09, 20)), mat.dark()));
  const sp = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0011, 0.0011, 1, 4), st, spokes), o = new THREE.Object3D();
  for (let i = 0; i < spokes; i++) { const a = (i / spokes) * TAU, a2 = a + (i % 4 < 2 ? 0.55 : -0.55), s = i % 2 ? 1 : -1, p = V(s * 0.035, Math.cos(a2) * 0.018, Math.sin(a2) * 0.018), q = V(0, Math.cos(a) * (radius - 0.03 - depth), Math.sin(a) * (radius - 0.03 - depth)), d = q.clone().sub(p); o.position.copy(p).add(q).multiplyScalar(0.5); o.scale.set(1, d.length(), 1); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); o.updateMatrix(); sp.setMatrixAt(i, o.matrix); }
  g.add(sp); return g;
}

function saddle(m: Mat) {
  const g = new THREE.SphereGeometry(1, 28, 16), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), w = mix(0.074, 0.02, smooth(-0.55, 0.45, z)); p.setXYZ(i, x * w, y * 0.024 + (z < -0.5 ? 0.008 : 0) - x * x * 0.012, z * 0.135); }
  g.computeVertexNormals(); return new THREE.Mesh(g, m);
}
const CRANK = 0.1725;
/** Foot angle through the pedal stroke: toes down at the top, level when pushing. */
const ankling = (a: number) => 0.2 + 0.2 * Math.cos(a + 2.5);
const pedalAt = (bb: Vec, a: number, side: number, half: number) => V(side * half, bb.y + Math.cos(a) * CRANK, bb.z + Math.sin(a) * CRANK);

/** Shared by the road bike and the indoor bike: where the saddle and the handlebar must be for this body. */
function fit(d: Dims, bb: Vec, lean: number, reachK: number) {
  const leg = d.thigh + d.shin, hip = V(0, bb.y - CRANK + leg * 0.955 + 0.085, bb.z - 0.215 * (leg / 0.85));
  const torso = d.shoulderHeight - d.hipHeight, sh = V(0, hip.y + Math.cos(lean) * torso, hip.z + Math.sin(lean) * torso), arm = (d.arm + d.forearm) * reachK, drop = 0.93;
  return { hip, hands: V(0, sh.y - Math.sin(drop) * arm, sh.z + Math.cos(drop) * arm), lean };
}
function cyclePose(d: Dims, bb: Vec, f: ReturnType<typeof fit>, hand: Vec, half: number) {
  return (phase: number, effort: number, time: number, reach: number): Pose => {
    const a = phase * TAU, e = clamp(effort - 0.6, 0, 0.7), breath = Math.sin(time * 1.9) * 0.006, foot = (s: number, k: number) => pedalAt(bb, a + k, s, half).add(V(0, 0.018 + d.ballUp, 0));
    const right = V(-hand.x, hand.y, hand.z).lerp(V(-0.3, f.hip.y + 0.62, f.hip.z + 0.55), reach);
    return {
      hips: V(Math.sin(a) * (0.006 + e * 0.012), f.hip.y + Math.cos(a * 2) * 0.003, f.hip.z), pelvis: f.lean * 0.62, torso: f.lean + breath + e * 0.06, head: 0.12, sway: Math.sin(a) * (0.012 + e * 0.045), twist: Math.sin(a) * 0.02,
      hands: [hand.clone(), right], handPitch: mix(0.42, -0.2, reach), handRoll: 0.55, elbow: V(0.42, -0.75, -0.35), feet: [foot(1, 0), foot(-1, Math.PI)], footPitch: [ankling(a), ankling(a + Math.PI)], kneeOut: 0.04, grip: mix(0.72, 0.1, reach * 0.5),
    };
  };
}
function crankset(bb: Vec, half: number, ring: Mat) {
  const g = new THREE.Group(), arm = mat.black(), pedals: THREE.Group[] = [];
  g.position.copy(bb);
  const chainring = new THREE.Mesh(axleX(new THREE.CylinderGeometry(0.1, 0.1, 0.004, 64)), ring), hole = new THREE.Mesh(axleX(new THREE.TorusGeometry(0.098, 0.005, 8, 64).rotateX(Math.PI / 2)), mat.steel()); chainring.position.x = hole.position.x = -0.05; chainring.scale.setScalar(0.62); g.add(chainring, hole);
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU, s = tube(V(-0.05, 0, 0), V(-0.05, Math.cos(a) * 0.096, Math.sin(a) * 0.096), 0.009, arm); g.add(s); }
  for (const [i, s] of [1, -1].entries()) {
    const k = i ? -1 : 1, x = s * (half - 0.05); g.add(tube(V(s * 0.055, 0, 0), V(x, k * CRANK, 0), 0.016, arm, 0.011));
    const p = new THREE.Group(); p.position.set(s * half, k * CRANK, 0); p.add(box(0.09, 0.016, 0.066, V(0, 0, 0), mat.dark(), 0.006), tube(V(-s * 0.055, 0, 0), V(0, 0, 0), 0.007, mat.steel())); g.add(p); pedals.push(p);
  }
  return { g, turn(a: number) { g.rotation.x = a; pedals.forEach((p, i) => (p.rotation.x = -a + ankling(a + i * Math.PI) * 0.8)); } };
}

export function roadBike(d: Dims, color: number): Rig {
  const g = new THREE.Group(), fr = mat.frame(color), bl = mat.black(), R = 0.338, bb = V(0, 0.272, 0), rear = V(0, R, -0.408), front = V(0, R, 0.592), f = fit(d, bb, 0.78, 0.9), carbon = new THREE.MeshPhysicalMaterial({ color: 0x17191c, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  const hood = V(0.205, f.hands.y, f.hands.z), headB = V(0, R + 0.4, 0.545), headT = V(0, Math.max(headB.y + 0.1, Math.min(hood.y - 0.055, headB.y + 0.21)), 0.545 - 0.05), seatTop = V(0, f.hip.y - 0.105, f.hip.z + 0.005), seatDir = seatTop.clone().sub(bb).normalize(), cluster = bb.clone().addScaledVector(seatDir, 0.47);
  g.add(tube(bb, cluster, 0.0165, fr), tube(cluster, seatTop, 0.0135, carbon), tube(cluster, headT.clone().add(V(0, -0.015, 0)), 0.0155, fr, 0.018), tube(bb, headB.clone().add(V(0, 0.02, 0)), 0.026, fr, 0.022, 0.85), tube(headB, headT, 0.0205, fr));
  for (const s of [1, -1]) {
    g.add(tube(bb.clone().add(V(s * 0.03, 0, 0)), rear.clone().add(V(s * 0.062, 0, 0)), 0.0115, fr, 0.008), tube(cluster.clone().add(V(s * 0.012, -0.035, 0)), rear.clone().add(V(s * 0.062, 0, 0)), 0.0075, fr, 0.0065));
    g.add(curve([headB.clone().add(V(s * 0.018, 0.01, 0)), headB.clone().add(V(s * 0.04, -0.06, 0.008)), V(s * 0.05, R + 0.12, 0.56), front.clone().add(V(s * 0.053, 0, 0))], 0.0095, carbon, 24));
  }
  const bar = V(0, hood.y - 0.03, hood.z - 0.085), tape = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.85 });
  g.add(tube(headT, V(0, bar.y, bar.z - 0.045), 0.014, carbon), tube(V(0, bar.y, bar.z - 0.05), bar, 0.015, carbon), tube(V(-0.12, bar.y, bar.z), V(0.12, bar.y, bar.z), 0.0135, carbon));
  for (const s of [1, -1]) {
    g.add(curve([V(s * 0.12, bar.y, bar.z), V(s * 0.19, bar.y, bar.z), V(s * 0.204, bar.y, bar.z + 0.035), V(s * 0.205, bar.y - 0.012, bar.z + 0.078), V(s * 0.208, bar.y - 0.065, bar.z + 0.088), V(s * 0.21, bar.y - 0.118, bar.z + 0.045), V(s * 0.212, bar.y - 0.126, bar.z - 0.035)], 0.0155, tape, 48));
    g.add(curve([V(s * 0.205, bar.y + 0.002, bar.z + 0.062), V(s * 0.205, bar.y + 0.022, bar.z + 0.1), V(s * 0.205, bar.y + 0.052, bar.z + 0.128)], 0.0165, bl, 16), curve([V(s * 0.205, bar.y + 0.03, bar.z + 0.125), V(s * 0.207, bar.y - 0.03, bar.z + 0.128), V(s * 0.21, bar.y - 0.085, bar.z + 0.105)], 0.0058, mat.dark(), 16));
  }
  const sd = saddle(bl); sd.position.copy(seatTop).add(V(0, 0.028, 0.012)); g.add(sd);
  const w1 = wheel(R, 24, carbon, 0.045), w2 = wheel(R, 20, carbon, 0.045); w1.position.copy(rear); w2.position.copy(front); g.add(w1, w2);
  for (const [w, x] of [[rear, 0.045], [front, 0.045]] as const) { const disc = new THREE.Mesh(axleX(new THREE.RingGeometry(0.05, 0.08, 40).rotateX(-Math.PI / 2)), new THREE.MeshStandardMaterial({ color: 0xb9bdc1, metalness: 1, roughness: 0.3, side: THREE.DoubleSide })); disc.position.copy(w).x = x; g.add(disc); }
  const cass = new THREE.Mesh(axleX(new THREE.CylinderGeometry(0.03, 0.055, 0.035, 32)), mat.steel()); cass.position.copy(rear).x = -0.035; g.add(cass);
  for (const [y1, y2] of [[0.062, 0.045], [-0.062, -0.052]]) g.add(tube(V(-0.05, bb.y + y1 * 1.55, bb.z), V(-0.04, rear.y + y2, rear.z), 0.0035, mat.dark()));
  g.add(tube(rear.clone().add(V(-0.045, -0.02, 0)), rear.clone().add(V(-0.045, -0.115, 0.03)), 0.009, bl));
  const bottle = tube(bb.clone().lerp(headB, 0.3).add(V(0, 0.045, 0)), bb.clone().lerp(headB, 0.62).add(V(0, 0.047, 0)), 0.035, new THREE.MeshStandardMaterial({ color: 0xf1efe8, roughness: 0.5 })); g.add(bottle);
  const half = 0.13, c = crankset(bb, half, bl); g.add(c.g); finish(g);
  return { object: g, update(phase, travel) { c.turn(phase * TAU); w1.rotation.x = w2.rotation.x = (travel / R) % TAU; }, pose: cyclePose(d, bb, f, V(hood.x, hood.y + 0.012, hood.z - 0.035), half) };
}

export function spinBike(d: Dims, color: number): Rig {
  const g = new THREE.Group(), fr = mat.black(), ac = mat.frame(color), st = mat.steel(), bb = V(0, 0.33, 0), f = fit(d, bb, 0.56, 0.9), fly = V(0, 0.36, 0.5), seat = V(0, f.hip.y - 0.105, f.hip.z), half = 0.135;
  g.add(box(0.56, 0.055, 0.07, V(0, 0.045, 0.68), fr), box(0.56, 0.055, 0.07, V(0, 0.045, -0.56), fr), tube(V(0, 0.06, -0.55), V(0, 0.07, 0.68), 0.035, fr));
  const seatFoot = V(0, 0.1, f.hip.z * 0.35 - 0.05), st2 = seat.clone().sub(seatFoot).normalize();
  g.add(tube(seatFoot, seatFoot.clone().addScaledVector(st2, 0.5), 0.037, fr), tube(seatFoot, seat, 0.022, st), box(0.05, 0.04, 0.24, seat.clone().add(V(0, -0.012, 0)), ac));
  const hand = V(0.2, f.hands.y, f.hands.z), bf = V(0, 0.12, 0.6), bt = V(0, hand.y - 0.07, hand.z - 0.1);
  g.add(tube(bf, bf.clone().lerp(bt, 0.62), 0.037, fr), tube(bf, bt, 0.022, st), tube(seatFoot.clone().addScaledVector(st2, 0.4), bf.clone().lerp(bt, 0.45), 0.032, ac), box(0.05, 0.04, 0.18, bt.clone().add(V(0, 0.01, 0.02)), ac));
  const tp = new THREE.MeshStandardMaterial({ color: 0x222427, roughness: 0.88 });
  g.add(tube(V(-0.2, hand.y - 0.012, hand.z - 0.05), V(0.2, hand.y - 0.012, hand.z - 0.05), 0.016, tp));
  for (const s of [1, -1]) g.add(curve([V(s * 0.2, hand.y - 0.012, hand.z - 0.09), V(s * 0.2, hand.y - 0.012, hand.z), V(s * 0.195, hand.y + 0.01, hand.z + 0.1), V(s * 0.17, hand.y + 0.06, hand.z + 0.15)], 0.0165, tp));
  const wh = new THREE.Group(); wh.position.copy(fly);
  wh.add(new THREE.Mesh(new THREE.LatheGeometry([[0.03, -0.011], [0.19, -0.011], [0.2, -0.021], [0.232, -0.021], [0.232, 0.021], [0.2, 0.021], [0.19, 0.011], [0.03, 0.011]].map(([x, y]) => new THREE.Vector2(x, y)), 80).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 1, roughness: 0.22, side: THREE.DoubleSide })));
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU, h = new THREE.Mesh(axleX(new THREE.CylinderGeometry(0.03, 0.03, 0.026, 24)), new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.8 })); h.position.set(0, Math.cos(a) * 0.12, Math.sin(a) * 0.12); wh.add(h); }
  g.add(wh); for (const s of [1, -1]) g.add(tube(V(s * 0.045, 0.09, 0.62), fly.clone().add(V(s * 0.045, 0, 0)), 0.016, fr));
  const cover = new THREE.Shape(); cover.absarc(0, 0, 0.135, Math.PI * 0.5, Math.PI * 1.5); cover.absarc(0.5, 0.03, 0.075, Math.PI * 1.5, Math.PI * 0.5);
  const cv = new THREE.Mesh(new THREE.ExtrudeGeometry(cover, { depth: 0.035, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 3, curveSegments: 32 }).rotateY(-Math.PI / 2), mat.frame(0x1d2024)); cv.position.set(-0.038, bb.y, 0); g.add(cv);
  g.add(console3d(V(0, hand.y + 0.16, hand.z + 0.13), 0.24, 0.15, -0.35));
  const sd = saddle(fr); sd.position.copy(seat).add(V(0, 0.03, 0.01)); g.add(sd);
  const c = crankset(bb, half, fr); g.add(c.g); finish(g);
  return { object: g, update(phase) { c.turn(phase * TAU); wh.rotation.x = (phase * TAU * 3.6) % TAU; }, pose: cyclePose(d, bb, f, V(hand.x, hand.y + 0.025, hand.z - 0.05), half) };
}

function console3d(p: Vec, w: number, h: number, tilt: number) {
  const g = new THREE.Group(), c = document.createElement('canvas'); c.width = 256; c.height = 160; const x = c.getContext('2d')!;
  x.fillStyle = '#0c1114'; x.fillRect(0, 0, 256, 160); x.fillStyle = '#ff6a45'; for (let i = 0; i < 22; i++) { const k = 18 + 44 * Math.abs(Math.sin(i * 0.7)); x.fillRect(16 + i * 10.4, 140 - k, 7, k); } x.fillStyle = '#f4f3ef'; x.font = '700 46px sans-serif'; x.fillText('24:16', 16, 58);
  const t = new THREE.CanvasTexture(c); t.userData = { own: true }; t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.92, h * 0.88), new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.25 })); s.rotation.y = Math.PI; s.position.z = -0.0135;
  g.add(box(w, h, 0.022, V(0, 0, 0), mat.black(), 0.01), s); g.position.copy(p); g.rotation.x = -tilt; return g;
}

/** Foot path shared by the outdoor and indoor elliptical: a flat ellipse, half a turn apart. */
function ellipticalFeet(d: Dims, base: number) {
  const w = 0.24 * (d.hipHeight / 0.9), h = 0.085;
  return { w, h, at: (a: number, s: number) => V(s * 0.115, base + h + Math.cos(a) * h, Math.sin(a) * w + 0.05), pitch: (a: number) => 0.16 + 0.24 * Math.sin(a + 2.4) };
}
function standPose(d: Dims, feet: ReturnType<typeof ellipticalFeet>, hands: (a: number, s: number) => Vec, handPitch: number) {
  const leg = d.thigh + d.shin;
  return (phase: number, effort: number, time: number, reach: number): Pose => {
    const a = phase * TAU, f = [feet.at(a, 1), feet.at(a + Math.PI, -1)] as [Vec, Vec]; f.forEach((p) => (p.y += 0.02 + d.ballUp));
    // The hips ride as high as the lower, further foot allows with a soft knee.
    const hz = -0.02, top = Math.min(...f.map((p) => p.y - d.ballUp + 0.085 + Math.sqrt(Math.max(0.1, (leg * 0.965) ** 2 - (p.z - 0.11 - hz) ** 2))));
    const rh = hands(a + Math.PI, -1).lerp(V(-0.3, top + 0.5, 0.5), reach);
    return {
      hips: V(Math.sin(a) * 0.014, top - 0.012, hz), pelvis: 0.1, torso: 0.13 + clamp(effort - 0.6, 0, 0.6) * 0.14 + Math.sin(time * 1.8) * 0.006, head: 0.03, sway: Math.sin(a) * 0.03, twist: Math.sin(a) * 0.09,
      hands: [hands(a, 1), rh], handPitch, handRoll: 0.9, elbow: V(0.5, -0.8, -0.3), feet: f, footPitch: [feet.pitch(a), feet.pitch(a + Math.PI)], kneeOut: 0.06, grip: mix(1.05, 0.1, reach * 0.5),
    };
  };
}

export function ellipticalBike(d: Dims, color: number): Rig {
  const g = new THREE.Group(), fr = mat.frame(color), bl = mat.black(), R1 = 0.2, R2 = 0.255, rear = V(0, R1, -0.72), front = V(0, R2, 0.92), feet = ellipticalFeet(d, 0.2), stemTop = V(0, d.shoulderHeight * 0.92, 0.52), crank = V(0, 0.29, -0.5);
  g.add(curve([rear.clone().add(V(0, 0.09, 0)), V(0, 0.33, -0.5), V(0, 0.2, -0.1), V(0, 0.2, 0.35), V(0, 0.42, 0.68), V(0, 0.56, 0.78)], 0.031, fr, 60), tube(V(0, 0.5, 0.79), V(0, 0.7, 0.74), 0.026, fr), tube(V(0, 0.62, 0.76), stemTop, 0.018, bl));
  for (const s of [1, -1]) g.add(curve([V(s * 0.02, 0.54, 0.79), V(s * 0.06, 0.45, 0.83), front.clone().add(V(s * 0.062, 0, 0))], 0.011, bl, 20), tube(V(s * 0.03, 0.33, -0.5), rear.clone().add(V(s * 0.06, 0, 0)), 0.013, fr));
  const gripAt = (s: number) => V(s * 0.23, stemTop.y + 0.02, stemTop.z - 0.02);
  g.add(tube(stemTop, stemTop.clone().add(V(0, 0.02, 0.05)), 0.016, bl), curve([gripAt(-1).add(V(0, 0, -0.06)), V(-0.18, stemTop.y + 0.02, stemTop.z + 0.05), V(0.18, stemTop.y + 0.02, stemTop.z + 0.05), gripAt(1).add(V(0, 0, -0.06))], 0.0145, new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.85 })));
  const w1 = wheel(R1, 16, bl, 0.02), w2 = wheel(R2, 18, bl, 0.02); w1.position.copy(rear); w2.position.copy(front); g.add(w1, w2);
  const arms = [1, -1].map((s) => { const q = new THREE.Group(); q.add(box(0.1, 0.018, 0.34, V(0, -0.008, -0.02), bl, 0.008), box(0.07, 0.035, 1, V(0, -0.028, 0), mat.rubber(), 0.01), new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.05, 16).rotateZ(Math.PI / 2), mat.dark())); g.add(q); return { q, s }; });
  const cr = new THREE.Group(); cr.position.copy(crank); cr.add(new THREE.Mesh(axleX(new THREE.CylinderGeometry(0.075, 0.075, 0.006, 48)), mat.dark())); g.add(cr);
  finish(g);
  return {
    object: g, pose: standPose(d, feet, (_a, s) => gripAt(s).add(V(0, 0.012, -0.02)), 0.25),
    update(phase, travel) {
      const a = phase * TAU; cr.rotation.x = a; w1.rotation.x = (travel / R1) % TAU; w2.rotation.x = (travel / R2) % TAU;
      arms.forEach(({ q, s }, i) => { const p = feet.at(a + i * Math.PI, s); q.position.copy(p).add(V(0, 0.0, -0.02)); const back = V(p.x, crank.y + Math.cos(a + i * Math.PI) * 0.09, crank.z), dz = p.z - back.z; q.rotation.x = -Math.atan2(p.y - back.y, dz) * 0.6; q.children[1].scale.z = 0.62; q.children[1].position.z = -0.12; });
    },
  };
}

export function ellipticalMachine(d: Dims, color: number): Rig {
  const g = new THREE.Group(), fr = mat.black(), ac = mat.frame(color), feet = ellipticalFeet(d, 0.24), pivot = V(0, d.hipHeight * 1.02, 0.62), gripY = d.shoulderHeight * 0.93;
  g.add(box(0.6, 0.06, 0.09, V(0, 0.04, 0.86), fr), box(0.6, 0.06, 0.09, V(0, 0.04, -0.95), fr), box(0.09, 0.07, 1.8, V(0, 0.07, -0.05), fr), tube(V(0, 0.08, 0.8), V(0, d.shoulderHeight * 0.98, 0.6), 0.042, fr, 0.034));
  const cover = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.13, 64).rotateZ(Math.PI / 2), ac); cover.position.set(0, 0.36, -0.86); g.add(cover, new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.136, 64).rotateZ(Math.PI / 2).translate(0, 0.36, -0.86), fr));
  g.add(console3d(V(0, d.shoulderHeight * 1.03, 0.6), 0.32, 0.2, -0.3));
  const at = (a: number, s: number) => { const swing = -Math.sin(a) * 0.3; return V(s * 0.27, pivot.y + Math.cos(swing) * (gripY - pivot.y), pivot.z - 0.16 + Math.sin(swing) * (gripY - pivot.y) * 1.25 - 0.08); };
  const parts = [1, -1].map((s) => {
    const deck = new THREE.Group(); deck.add(box(0.14, 0.03, 0.38, V(0, -0.015, -0.01), fr, 0.012), box(0.05, 0.045, 1.05, V(0, -0.045, 0.05), ac, 0.012)); g.add(deck);
    const lever = new THREE.Group(); lever.position.set(s * 0.27, pivot.y, pivot.z - 0.05); lever.add(tube(V(0, -pivot.y + 0.3, 0.02), V(0, 0, 0), 0.02, fr), tube(V(0, 0, 0), V(0, gripY - pivot.y - 0.1, -0.12), 0.019, fr), tube(V(0, gripY - pivot.y - 0.12, -0.125), V(0, gripY - pivot.y + 0.1, -0.15), 0.021, new THREE.MeshStandardMaterial({ color: 0x232528, roughness: 0.9 }))); g.add(lever);
    return { deck, lever, s };
  });
  finish(g);
  return {
    object: g, pose: standPose(d, feet, (a, s) => at(a, s), 0.35),
    update(phase) { const a = phase * TAU; parts.forEach(({ deck, lever, s }, i) => { const q = a + i * Math.PI; deck.position.copy(feet.at(q, s)); deck.rotation.x = 0.12 * Math.sin(q + 2.4); lever.rotation.x = -Math.sin(q) * 0.3 * 0.9; }); },
  };
}

export function treadmill(d: Dims, color: number): Rig & { deck: number } {
  const g = new THREE.Group(), fr = mat.black(), ac = mat.frame(color), deck = 0.2;
  const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d')!; x.fillStyle = '#1a1b1d'; x.fillRect(0, 0, 64, 256); for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.06})`; x.fillRect(Math.random() * 64, Math.random() * 256, 1, 1); } x.fillStyle = 'rgba(255,255,255,.09)'; x.fillRect(0, 0, 64, 2);
  const t = new THREE.CanvasTexture(c); t.userData = { own: true }; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); t.colorSpace = THREE.SRGBColorSpace;
  const belt = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 1.62).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 })); belt.position.y = deck; belt.receiveShadow = true;
  g.add(belt, box(0.78, 0.1, 1.72, V(0, deck - 0.055, 0), fr, 0.03), box(0.86, 0.17, 0.42, V(0, deck - 0.03, 0.95), ac, 0.05));
  for (const s of [1, -1]) { g.add(box(0.105, 0.03, 1.72, V(s * 0.335, deck + 0.006, 0), new THREE.MeshStandardMaterial({ color: 0x8d9296, metalness: 0.7, roughness: 0.4 }), 0.01), curve([V(s * 0.4, deck, 0.9), V(s * 0.41, deck + 0.7, 0.8), V(s * 0.4, deck + d.hipHeight * 1.12, 0.62)], 0.036, fr), curve([V(s * 0.4, deck + d.hipHeight * 1.12, 0.62), V(s * 0.38, deck + d.hipHeight * 1.13, 0.4), V(s * 0.37, deck + d.hipHeight * 1.08, 0.16)], 0.021, fr)); }
  g.add(box(0.82, 0.05, 0.1, V(0, deck + d.hipHeight * 1.14, 0.63), fr, 0.02), console3d(V(0, deck + d.hipHeight * 1.32, 0.68), 0.62, 0.36, -0.22)); finish(g); belt.castShadow = false;
  return { object: g, deck, update(_p, travel) { t.offset.y = -(travel / 0.81) % 1; } };
}

/** One rowing stroke: 38% drive, 62% recovery. Values run 0 (catch) to 1 (finish). */
function stroke(phase: number) {
  const p = ((phase % 1) + 1) % 1, drive = p < 0.38, u = drive ? p / 0.38 : 1 - (p - 0.38) / 0.62;
  return { drive, legs: drive ? smooth(0, 0.68, u) : smooth(0, 0.62, u), back: drive ? smooth(0.3, 0.86, u) : smooth(0.55, 0.85, u), arms: drive ? smooth(0.62, 1, u) : smooth(0.72, 1, u), p };
}
function rowPose(seatY: number, footX: number, foot: Vec, handX: number, handle: (z: number, s: ReturnType<typeof stroke>) => number, seatAt: (k: number) => number, handZ: (s: ReturnType<typeof stroke>) => number) {
  return (phase: number, _e: number, _t: number, reach: number): Pose => {
    const s = stroke(phase), lean = mix(0.42, -0.36, s.back), z = seatAt(s.legs), hz = handZ(s), y = handle(hz, s), lift = mix(0.3, 0, smooth(0, 0.35, s.legs));
    const ft = (k: number) => foot.clone().add(V(k * footX, 0, 0));
    return {
      hips: V(0, seatY + 0.095, z), pelvis: lean * 0.75, torso: lean + 0.07, head: 0.05 + lean * 0.25, hands: [V(handX, y, hz), V(-handX, y, hz).lerp(V(-0.35, seatY + 0.75, z + 0.4), reach)], handPitch: 0.05 + 0.15 * s.arms, handRoll: 0.0,
      elbow: V(0.35, -0.75 + s.arms * 0.2, -0.75), feet: [ft(1), ft(-1)], footPitch: [-0.72 + lift, -0.72 + lift], kneeOut: 0.14, grip: 1.05,
    };
  };
}
function rowGeometry(d: Dims) {
  const leg = d.thigh + d.shin, footZ = 0.42, seatFull = footZ - leg * 0.93, seatCatch = footZ - leg * 0.44, torso = d.shoulderHeight - d.hipHeight, arm = d.arm + d.forearm;
  const seatAt = (k: number) => mix(seatCatch, seatFull, k), shoulder = (s: ReturnType<typeof stroke>) => seatAt(s.legs) + Math.sin(mix(0.42, -0.36, s.back) + 0.07) * torso;
  return { footZ, seatAt, handZ: (s: ReturnType<typeof stroke>) => shoulder(s) + mix(arm * 0.93, 0.19, s.arms), seatFull };
}

export function rowingMachine(d: Dims, color: number): Rig {
  const g = new THREE.Group(), fr = mat.black(), ac = mat.frame(color), G = rowGeometry(d), seatY = 0.36, chain = V(0, 0.52, 0.78);
  g.add(box(0.075, 0.09, 2.05, V(0, 0.27, -0.4), new THREE.MeshStandardMaterial({ color: 0xb7bbbf, metalness: 0.9, roughness: 0.3 }), 0.012), box(0.5, 0.05, 0.07, V(0, 0.03, -1.38), fr), tube(V(0, 0.05, -1.38), V(0, 0.24, -1.36), 0.03, fr), box(0.62, 0.05, 0.08, V(0, 0.03, 0.95), fr), tube(V(0, 0.05, 0.95), V(0, 0.4, 0.86), 0.04, fr));
  const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.17, 64).rotateZ(Math.PI / 2), fr); cage.position.set(0, 0.42, 1.02); g.add(cage, new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.02, 12, 64).rotateY(Math.PI / 2).translate(0, 0.42, 1.02), ac));
  g.add(tube(V(0, 0.6, 0.95), V(0, 1.08, 0.72), 0.017, fr), console3d(V(0, 1.12, 0.7), 0.26, 0.19, -0.15));
  const seat = new THREE.Group(); seat.add(box(0.26, 0.05, 0.25, V(0, 0, 0), fr, 0.022)); g.add(seat);
  for (const s of [1, -1]) { const p = box(0.12, 0.022, 0.32, V(s * 0.105, 0.278, G.footZ + 0.07), ac, 0.01); p.rotation.x = -0.75; g.add(p); }
  const handle = new THREE.Group(); handle.add(tube(V(-0.25, 0, 0), V(0.25, 0, 0), 0.0165, new THREE.MeshStandardMaterial({ color: 0x2a2320, roughness: 0.8 }))); g.add(handle);
  const cord = tube(V(0, 0, 0), V(0, 1, 0), 0.0045, mat.steel()); g.add(cord); finish(g);
  const hy = (z: number) => seatY + mix(0.34, 0.42, clamp((0.6 - z) / 1.2));
  return {
    object: g, pose: rowPose(seatY, 0.105, V(0, 0.32 + d.ballUp * 0.6, G.footZ + 0.05), 0.16, hy, G.seatAt, G.handZ),
    update(phase) { const s = stroke(phase), z = G.handZ(s) + 0.055, h = V(0, hy(z - 0.055), z), dv = chain.clone().sub(h); seat.position.set(0, seatY - 0.01, G.seatAt(s.legs)); handle.position.copy(h); cord.position.copy(h).add(chain).multiplyScalar(0.5); cord.scale.set(1, dv.length(), 1); cord.quaternion.setFromUnitVectors(V(0, 1, 0), dv.normalize()); },
  };
}

/** Single scull. The rower faces the stern, so the boat travels towards the rower's back: the world turns this rig round. */
export function scull(d: Dims, color: number): Rig {
  const g = new THREE.Group(), hull = mat.frame(color), wood = new THREE.MeshStandardMaterial({ color: 0xd9d5ca, roughness: 0.62 }), bl = mat.black(), G = rowGeometry(d), seatY = 0.2, L = 3.9;
  const geo = new THREE.CylinderGeometry(1, 1, 2 * L, 28, 90, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(-Math.PI / 2), p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) { const z = p.getZ(i) / L, w = Math.pow(Math.max(0, 1 - Math.abs(z) ** 2.3), 0.8); p.setXYZ(i, p.getX(i) * 0.15 * w, p.getY(i) * (0.05 + 0.115 * w) + 0.1, p.getZ(i)); }
  geo.computeVertexNormals(); (hull as THREE.MeshPhysicalMaterial).side = THREE.DoubleSide; g.add(new THREE.Mesh(geo, hull));
  const deck = (a: number, b: number) => { const n = 30, pos: number[] = [], ix: number[] = []; for (let i = 0; i <= n; i++) { const z = mix(a, b, i / n), w = 0.15 * Math.pow(Math.max(0, 1 - Math.abs(z / L) ** 2.3), 0.8); pos.push(-w, 0.1, z, 0, 0.1 + w * 0.35, z, w, 0.1, z); if (i < n) { const q = i * 3; ix.push(q, q + 3, q + 1, q + 1, q + 3, q + 4, q + 1, q + 4, q + 2, q + 2, q + 4, q + 5); } } const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setIndex(ix); q.computeVertexNormals(); const m = wood.clone(); m.side = THREE.DoubleSide; g.add(new THREE.Mesh(q, m)); };
  deck(-L, -1.15); deck(0.75, L);
  g.add(box(0.05, 0.02, 1.35, V(0.07, 0.12, -0.25), mat.steel(), 0.004), box(0.05, 0.02, 1.35, V(-0.07, 0.12, -0.25), mat.steel(), 0.004)); for (const s of [1, -1]) g.add(box(0.02, 0.06, 1.95, V(s * 0.155, 0.14, -0.2), wood, 0.006));
  const seat = box(0.25, 0.035, 0.22, V(0, 0, 0), bl, 0.014); g.add(seat);
  for (const s of [1, -1]) { const q = box(0.1, 0.02, 0.29, V(s * 0.07, 0.17, G.footZ + 0.05), bl, 0.008); q.rotation.x = -0.72; g.add(q); }
  const lockZ = 0.1, lock = (s: number) => V(s * 0.8, 0.3, lockZ), oars = [1, -1].map((s) => {
    g.add(tube(V(s * 0.15, 0.16, lockZ + 0.3), lock(s).add(V(0, -0.04, 0)), 0.012, bl), tube(V(s * 0.15, 0.16, lockZ - 0.3), lock(s).add(V(0, -0.04, 0)), 0.012, bl), tube(lock(s).add(V(0, -0.05, 0)), lock(s).add(V(0, 0.05, 0)), 0.009, mat.steel()));
    const o = new THREE.Group(), roll = new THREE.Group(); o.position.copy(lock(s)); o.add(roll); const sh = new THREE.MeshPhysicalMaterial({ color: 0x1a1c1f, roughness: 0.35, clearcoat: 0.6 });
    roll.add(tube(V(-0.72, 0, 0), V(1.62, 0, 0), 0.019, sh, 0.016), tube(V(-0.76, 0, 0), V(-0.62, 0, 0), 0.0185, new THREE.MeshStandardMaterial({ color: 0x2f7d6b, roughness: 0.8 })));
    const bs = new THREE.Shape(); bs.moveTo(0, -0.02); bs.quadraticCurveTo(0.12, -0.12, 0.44, -0.125); bs.lineTo(0.46, 0.1); bs.quadraticCurveTo(0.15, 0.09, 0, 0.02); const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(bs, { depth: 0.006, bevelEnabled: false }), mat.frame(color)); blade.position.x = 1.58; roll.add(blade);
    g.add(o); return { o, roll, s };
  });
  finish(g);
  // The hands follow the end of the oar, which turns round its lock: wide at the catch, close together in the middle.
  const GRIP = 0.69, hand = (s: ReturnType<typeof stroke>, side: number, y: number) => { const dy = y - 0.3, dz = clamp(G.handZ(s) + 0.06 - lockZ, -0.6, 0.6); return V(side * (0.8 - Math.sqrt(GRIP * GRIP - dz * dz - dy * dy)), y, lockZ + dz); };
  const handX = 0.17, hy = (_z: number, s: ReturnType<typeof stroke>) => seatY + (s.drive ? 0.33 : 0.245) + 0.02 * Math.sin(s.p * TAU);
  const pose = rowPose(seatY, 0.07, V(0, 0.19 + d.ballUp * 0.6, G.footZ + 0.05), handX, hy, G.seatAt, G.handZ);
  let y = 0.33;
  return {
    object: g,
    pose: (ph, e, t, r) => { const q = pose(ph, e, t, r); const s = stroke(ph), w = q.hands[1].clone(); [1, -1].forEach((k, i) => { q.hands[i].copy(hand(s, k, seatY + y)); q.hands[i].z -= 0.06; }); if (r > 0.01) q.hands[1].lerp(V(-0.35, seatY + 0.75, w.z), r); q.grip = 1.05; return q; },
    update(phase) {
      const s = stroke(phase), k = s.drive ? 1 : 0; y += ((k ? 0.335 : 0.25) - y) * 0.35;
      seat.position.set(0, seatY - 0.02, G.seatAt(s.legs));
      for (const { o, roll, s: side } of oars) {
        const h = hand(s, side, seatY + y), dir = lock(side).sub(h).normalize();
        o.quaternion.setFromUnitVectors(V(1, 0, 0), dir); roll.rotation.x += ((s.drive ? 0 : Math.PI / 2) - roll.rotation.x) * 0.3;
      }
    },
  };
}

export const outdoorRig = (k: MachineKind, d: Dims, color: number): Rig | undefined => (k === 'bike' ? roadBike(d, color) : k === 'elliptical' ? ellipticalBike(d, color) : k === 'rower' ? scull(d, color) : undefined);
export const indoorRig = (k: MachineKind, d: Dims, color: number): Rig => (k === 'bike' ? spinBike(d, color) : k === 'elliptical' ? ellipticalMachine(d, color) : k === 'rower' ? rowingMachine(d, color) : treadmill(d, color));
