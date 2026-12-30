import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Gesture } from '../coach/coach';
import { breatheAll } from './atmosphere';
import { loadModel } from './assets';
import { clamp, mix, smooth } from './noise';
import { lifelike } from './skin';

const V = THREE.Vector3, Q = THREE.Quaternion;
type Vec = THREE.Vector3;
const X = new V(1, 0, 0), Y = new V(0, 1, 0), Z = new V(0, 0, 1);

/** Bones that poses drive, parents first. */
const CHAIN = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase'] as const;
type BoneName = (typeof CHAIN)[number];
interface Bone { bone: THREE.Bone; parent?: BoneName; bindPos: Vec; bindRot: THREE.Quaternion; bindParentRot: THREE.Quaternion; pos: Vec; delta: THREE.Quaternion }

/**
 * A pose in the character's own space (metres, +z forward, +y up, +x to the character's left).
 * Feet are given by the ball of the foot, because that is what touches a pedal.
 */
export interface Pose {
  hips: Vec; pelvis: number; torso: number; head: number; sway?: number; twist?: number;
  hands: [Vec, Vec]; handPitch: number; handRoll?: number; elbow: Vec;
  feet: [Vec, Vec]; footPitch: [number, number]; kneeOut?: number; grip: number;
}

export interface Dims { thigh: number; shin: number; arm: number; forearm: number; hipHeight: number; hipHalf: number; shoulderHeight: number; shoulderHalf: number; ballUp: number; height: number }

export class Human {
  readonly root = new THREE.Group();
  readonly dims: Dims;
  private b = {} as Record<BoneName, Bone>;
  private fingers: { bone: THREE.Bone; rest: THREE.Quaternion; axis: Vec; k: number }[] = [];
  private mixer: THREE.AnimationMixer;
  private actions: Record<string, THREE.AnimationAction> = {};
  private faces: { mesh: THREE.Mesh; idx: Record<string, number> }[] = [];
  private blinkAt = 2; private clock = Math.random() * 10; private mouth = 0; private look = new V(); private lookK = 0;
  private gesture?: { action: THREE.AnimationAction; left: number };
  private helmet?: THREE.Object3D;
  private posed = false;
  talking = false;

  private skins(model: THREE.Object3D) { const out: THREE.MeshStandardMaterial[] = []; model.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial; if (m) out.push(m); }); return out; }
  static async load(name: string, detailed = false) { const { scene, animations } = await loadModel(name); return new Human(SkeletonUtils.clone(scene) as THREE.Group, animations, detailed); }

  private constructor(readonly model: THREE.Group, clips: THREE.AnimationClip[], detailed: boolean) {
    this.root.add(model); model.updateMatrixWorld(true);
    model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
      const mat = (m.material = (m.material as THREE.MeshStandardMaterial).clone()) as THREE.MeshStandardMaterial;
      if (mat.transparent) { mat.transparent = false; mat.alphaTest = 0.42; mat.alphaToCoverage = true; mat.depthWrite = true; }
      mat.envMapIntensity = 0.95;
      if (m.morphTargetDictionary) this.faces.push({ mesh: m, idx: m.morphTargetDictionary });
    });
    breatheAll(model);
    if (detailed) { const all = [...new Set(this.skins(model))], skin = all.find((m) => m.name === 'Skin'); if (skin) { let metres = 1; model.traverse((o) => { const g = (o as THREE.Mesh).geometry; if ((o as THREE.Mesh).material === skin) { g.computeBoundingBox(); metres = 1.75 / (g.boundingBox!.max.y - g.boundingBox!.min.y); } }); for (const m of all) lifelike(m, metres); } }
    const find = (n: string) => { const o = model.getObjectByName(n); if (!o) throw new Error(`Manca l'osso ${n}`); return o as THREE.Bone; };
    for (const n of CHAIN) {
      const bone = find(n), p = bone.parent!, parent = (CHAIN as readonly string[]).includes(p.name) ? (p.name as BoneName) : undefined;
      this.b[n] = { bone, parent, bindPos: bone.getWorldPosition(new V()), bindRot: bone.getWorldQuaternion(new Q()), bindParentRot: p.getWorldQuaternion(new Q()), pos: new V(), delta: new Q() };
    }
    const at = (n: BoneName) => this.b[n].bindPos, d = (a: BoneName, b: BoneName) => at(a).distanceTo(at(b));
    this.dims = {
      thigh: d('LeftUpLeg', 'LeftLeg'), shin: d('LeftLeg', 'LeftFoot'), arm: d('LeftArm', 'LeftForeArm'), forearm: d('LeftForeArm', 'LeftHand'), hipHeight: at('LeftUpLeg').y, hipHalf: Math.abs(at('LeftUpLeg').x),
      shoulderHeight: at('LeftArm').y, shoulderHalf: Math.abs(at('LeftArm').x), ballUp: at('LeftToeBase').y, height: new THREE.Box3().setFromObject(model).max.y,
    };
    for (const s of ['Left', 'Right'] as const) {
      const w = (n: string) => find(`${s}Hand${n}`).getWorldPosition(new V());
      const across = w('Pinky1').sub(w('Index1')).normalize(); // knuckle line: the axis fingers curl around
      if (s === 'Right') across.negate();
      for (const f of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']) for (const i of [1, 2, 3]) {
        const bone = find(`${s}Hand${f}${i}`), inv = bone.getWorldQuaternion(new Q()).invert();
        this.fingers.push({ bone, rest: bone.quaternion.clone(), axis: across.clone().applyQuaternion(inv), k: (f === 'Thumb' ? 0.35 : i === 1 ? 1.0 : 1.25) * (s === 'Left' ? -1 : 1) });
      }
    }
    this.mixer = new THREE.AnimationMixer(model);
    for (const c of clips) { const a = this.mixer.clipAction(c); this.actions[c.name] = a; }
  }

  wearHelmet(color: number) {
    if (this.helmet) return;
    const g = new THREE.Group(), shell = new THREE.SphereGeometry(1, 120, 72, 0, Math.PI * 2, 0, Math.PI * 0.55), p = shell.getAttribute('position'), tint = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { // a road helmet: long tail, channels from front to back cut through by a few bridges
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), lane = x / (0.27 * (1 - 0.22 * Math.abs(z))), off = Math.abs(lane - Math.round(lane)), bridge = Math.max(smooth(0.09, 0.03, Math.abs(z - 0.34)), smooth(0.09, 0.03, Math.abs(z + 0.38)));
      const slot = smooth(0.33, 0.2, off) * smooth(0.22, 0.42, y) * smooth(2.7, 2.3, Math.abs(lane)) * smooth(0.93, 0.84, Math.abs(z)) * (1 - bridge), rib = 1 + 0.03 * Math.cos(lane * Math.PI * 2 + Math.PI) * smooth(0.1, 0.5, y) - slot * 0.17;
      p.setXYZ(i, x * 0.099 * rib, y * 0.104 * rib - (z > 0.4 ? 0.02 * (z - 0.4) : 0) - (z < -0.5 ? 0.03 * (-z - 0.5) : 0), z * (z < 0 ? 0.152 : 0.126) * rib);
      const k = 1 - 0.97 * smooth(0.25, 0.7, slot); tint.set([k, k, k], i * 3);
    }
    shell.computeVertexNormals(); shell.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    const m = new THREE.Mesh(shell, new THREE.MeshPhysicalMaterial({ color, vertexColors: true, roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.15, side: THREE.DoubleSide })); m.castShadow = true; g.add(m);
    const strap = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9 });
    for (const k of [-1, 1]) for (const z of [0.05, -0.045]) {
      const c = new THREE.CatmullRomCurve3([new V(k * 0.088, -0.012, z), new V(k * 0.083, -0.07, 0.008 + z * 0.45), new V(k * 0.068, -0.125, 0.022), new V(k * 0.03, -0.163, 0.045), new V(0, -0.169, 0.052)]), t = new THREE.Mesh(new THREE.TubeGeometry(c, 24, 0.0035, 6), strap); g.add(t);
    }
    const head = this.b.Head, eye = this.model.getObjectByName('LeftEye')!.getWorldPosition(new V()), box = new V(0, eye.y + 0.038, eye.z - 0.076);
    g.scale.setScalar(this.dims.height > 1.72 ? 1.04 : 1);
    breatheAll(g); this.root.updateMatrixWorld(true);
    const inv = head.bindRot.clone().invert(); g.position.copy(box.sub(head.bindPos).applyQuaternion(inv)); g.quaternion.copy(inv);
    head.bone.add(g); this.helmet = g;
  }

  /** Walks or runs from motion capture, with steps in time with the machine. */
  gait(dt: number, speedKmh: number, stepsPerMinute: number) {
    if (this.posed) { this.reset(); this.posed = false; }
    const run = smooth(6.6, 8.2, speedKmh), move = smooth(0.2, 1.6, speedKmh);
    const w: Record<string, number> = { idle: 1 - move, walk: move * (1 - run), run: move * run };
    for (const n of ['idle', 'walk', 'run']) {
      const a = this.actions[n]; if (!a.isRunning()) a.play();
      a.setEffectiveWeight(w[n] * (this.gesture ? 1 - this.gesture.action.getEffectiveWeight() * 0.9 : 1));
      if (n !== 'idle') a.setEffectiveTimeScale(clamp((stepsPerMinute / 120) * a.getClip().duration, 0.4, 1.9));
    }
    this.stepGesture(dt); this.mixer.update(dt);
    this.face(dt); this.turnHead(dt);
  }
  /** Standing gestures of the instructor, in the studio and between blocks. */
  play(g: Gesture) {
    const a = this.actions[g]; if (!a) return;
    this.gesture?.action.stop(); a.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(0).play();
    this.gesture = { action: a, left: Math.max(2.2, Math.min(4.5, a.getClip().duration * 2)) };
  }
  private stepGesture(dt: number) {
    const g = this.gesture; if (!g) return;
    g.left -= dt; const a = g.action, w = a.getEffectiveWeight(); a.setEffectiveWeight(clamp(w + (g.left > 0.4 ? dt * 3 : -dt * 3)));
    if (g.left <= 0 && w <= 0.02) { a.stop(); this.gesture = undefined; }
  }
  private reset() { for (const n of CHAIN) { const b = this.b[n]; b.bone.quaternion.copy(b.bindParentRot).invert().multiply(b.bindRot); } for (const f of this.fingers) f.bone.quaternion.copy(f.rest); }

  /** Poses the body on a machine with two-bone inverse kinematics. */
  pose(p: Pose, dt: number) {
    this.mixer.stopAllAction(); this.gesture = undefined; this.posed = true;
    const t = Q0, D = (n: BoneName) => this.b[n].delta, sway = p.sway ?? 0, twist = p.twist ?? 0;
    D('Hips').setFromAxisAngle(X, p.pelvis).premultiply(t.setFromAxisAngle(Z, sway)).premultiply(Q1.setFromAxisAngle(Y, twist * 0.6));
    const lean = p.torso - p.pelvis;
    (['Spine', 'Spine1', 'Spine2'] as const).forEach((n, i) => D(n).setFromAxisAngle(X, p.pelvis + (lean * (i + 1)) / 3).premultiply(t.setFromAxisAngle(Z, sway * (1 - (i + 1) / 2.6))).premultiply(Q1.setFromAxisAngle(Y, twist * (0.6 - i * 0.4))));
    D('Neck').setFromAxisAngle(X, mix(p.torso, p.head, 0.45)); D('Head').setFromAxisAngle(X, p.head);
    const hipMid = V0.addVectors(this.b.LeftUpLeg.bindPos, this.b.RightUpLeg.bindPos).multiplyScalar(0.5).sub(this.b.Hips.bindPos).applyQuaternion(D('Hips'));
    this.b.Hips.pos.copy(p.hips).sub(hipMid);
    for (const n of CHAIN) {
      if (n === 'Hips') continue;
      const b = this.b[n], par = this.b[b.parent!];
      b.pos.copy(b.bindPos).sub(par.bindPos).applyQuaternion(par.delta).add(par.pos);
      if (n.endsWith('Shoulder')) b.delta.copy(D('Spine2'));
    }
    for (const [i, s] of (['Left', 'Right'] as const).entries()) {
      const side = i ? -1 : 1, foot = this.b[`${s}Foot`], toe = this.b[`${s}ToeBase`];
      foot.delta.setFromAxisAngle(X, p.footPitch[i]); toe.delta.setFromAxisAngle(X, p.footPitch[i] * 0.7);
      const ankle = V1.copy(toe.bindPos).sub(foot.bindPos).applyQuaternion(foot.delta).negate().add(p.feet[i]);
      this.limb(`${s}UpLeg`, `${s}Leg`, `${s}Foot`, ankle, V2.set(side * (p.kneeOut ?? 0.12), 0.25, 1).normalize(), Z);
      this.limb(`${s}Arm`, `${s}ForeArm`, `${s}Hand`, p.hands[i], V2.copy(p.elbow).setX(p.elbow.x * side).normalize(), V3.set(0, 0, -1));
      const hand = this.b[`${s}Hand`], aim = V4.set(side * -0.08, -Math.sin(p.handPitch), Math.cos(p.handPitch)).normalize();
      const own = V5.copy(hand.bindPos).sub(this.b[`${s}ForeArm`].bindPos).normalize();
      hand.delta.setFromUnitVectors(own, aim).premultiply(t.setFromAxisAngle(aim, side * (p.handRoll ?? 0)));
    }
    for (const n of CHAIN) {
      const b = this.b[n]; const pr = b.parent ? this.b[b.parent].delta : Q2.identity();
      // local = (parent delta · parent bind)⁻¹ · delta · bind
      b.bone.quaternion.copy(t.copy(pr).multiply(b.bindParentRot).invert()).multiply(Q1.copy(b.delta).multiply(b.bindRot));
    }
    const h = this.b.Hips; h.bone.position.copy(h.bone.parent!.worldToLocal(this.root.localToWorld(V0.copy(h.pos))));
    for (const f of this.fingers) f.bone.quaternion.copy(f.rest).multiply(Q1.setFromAxisAngle(f.axis, f.k * p.grip));
    this.face(dt); this.turnHead(dt);
  }

  private limb(a: BoneName, b: BoneName, c: BoneName, target: Vec, pole: Vec, bindFront: Vec) {
    const A = this.b[a], B = this.b[b], C = this.b[c];
    const l1 = A.bindPos.distanceTo(B.bindPos), l2 = B.bindPos.distanceTo(C.bindPos), dir = new V().copy(target).sub(A.pos), d = clamp(dir.length(), 0.05, (l1 + l2) * 0.998);
    dir.normalize();
    const bend = new V().copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize(), cos = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const knee = new V().copy(A.pos).addScaledVector(dir, l1 * cos).addScaledVector(bend, l1 * Math.sqrt(1 - cos * cos)), end = new V().copy(A.pos).addScaledVector(dir, d);
    const aim = (o: Bone, next: Bone, to: Vec) => {
      const bindDir = new V().copy(next.bindPos).sub(o.bindPos).normalize(), now = new V().copy(to).sub(o.pos).normalize();
      o.delta.setFromUnitVectors(bindDir, now);
      // Remove the arbitrary roll: the joint must fold towards the pole.
      const front = new V().copy(bindFront).addScaledVector(bindDir, -bindFront.dot(bindDir)).normalize().applyQuaternion(o.delta), want = new V().copy(bend).addScaledVector(now, -bend.dot(now)).normalize();
      o.delta.premultiply(new Q().setFromAxisAngle(now, Math.atan2(new V().crossVectors(front, want).dot(now), front.dot(want))));
    };
    B.pos.copy(knee); C.pos.copy(end); aim(A, B, knee); aim(B, C, end);
  }

  /** World point to look at, or undefined to look ahead. */
  lookAt(p?: Vec) { if (p) this.look.copy(p); this.lookGoal = p ? 1 : 0; }
  private lookGoal = 0;
  private turnHead(dt: number) {
    this.lookK += (this.lookGoal - this.lookK) * Math.min(1, dt * 4);
    if (this.lookK < 0.01) return;
    this.root.updateMatrixWorld(true);
    const head = this.b.Head.bone, local = this.root.worldToLocal(V0.copy(this.look)), from = this.root.worldToLocal(head.getWorldPosition(V1));
    local.sub(from); const yaw = clamp(Math.atan2(local.x, local.z), -1.15, 1.15) * this.lookK;
    for (const [n, k] of [['Neck', 0.42], ['Head', 0.58]] as const) {
      const o = this.b[n].bone, up = V2.copy(Y).applyQuaternion(this.root.getWorldQuaternion(Q0)).applyQuaternion(o.getWorldQuaternion(Q1).invert()).normalize();
      o.quaternion.multiply(Q2.setFromAxisAngle(up, yaw * k)); o.updateMatrixWorld(true);
    }
  }
  private face(dt: number) {
    this.clock += dt; this.blinkAt -= dt; if (this.blinkAt < -0.16) this.blinkAt = 1.6 + Math.random() * 3.6;
    const blink = this.blinkAt < 0 ? Math.sin((-this.blinkAt / 0.16) * Math.PI) : 0, c = this.clock;
    const want = this.talking ? clamp(0.16 + 0.26 * Math.sin(c * 17) * Math.sin(c * 6.3 + 1) + 0.12 * Math.sin(c * 29)) : 0;
    this.mouth += (want - this.mouth) * Math.min(1, dt * 22);
    for (const { mesh, idx } of this.faces) { const w = mesh.morphTargetInfluences!; w[idx.eyeBlinkLeft] = w[idx.eyeBlinkRight] = blink; w[idx.jawOpen] = this.mouth; w[idx.mouthSmile] = this.talking ? 0.5 : 0.36; }
  }
  head(out = new V()) { return this.b.Head.bone.getWorldPosition(out); }
  /** In first person the head would block the view. */
  hideHead(on: boolean) { this.b.Head.bone.scale.setScalar(on ? 0.001 : 1); }
  dispose() { this.mixer.stopAllAction(); this.model.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) { m.skeleton.dispose(); (m.material as THREE.Material).dispose(); } }); }
}
const Q0 = new Q(), Q1 = new Q(), Q2 = new Q(), V0 = new V(), V1 = new V(), V2 = new V(), V3 = new V(), V4 = new V(), V5 = new V();
