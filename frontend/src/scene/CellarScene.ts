/**
 * The 3D cellar. Racks are built from their real dimensions, so every slot is
 * an object that can be tapped, which a raw scan would not give us.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { SparkRenderer, SplatMesh } from "@sparkjsdev/spark";
import { api } from "../api";
import { inPolygon, isUnknown } from "../lib/groups";
import { type Look, wineLooks } from "../lib/looks";
import { isMissing, rackSize, slotCentre } from "../lib/rack";
import type { Bottle, Cellar, Rack, Slot, Wine } from "../types";
import {
  BOTTLE_LENGTH, BOTTLE_RADIUS, CABINET_DEPTH, CAPSULE, capsuleGeometry, CLAY_DEPTH, clayGeometry, demijohnGeometry, GLASS,
  glassGeometry, labelGeometry,
  labelTexture, pastedLabel, RACK_DEPTH,
} from "./models";

const BOARD = 0.012;
const DIMMED = 0.22;
/** How far a fridge shelf comes out: enough to see whole bottles. */
const DRAWER = 0.32;
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
/** Base towards the room instead of the neck. */
const FLIPPED = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const STANDING = new THREE.Quaternion();
const LYING = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

interface Placed {
  bottle: Bottle;
  /** Undefined until the bottle is identified. */
  wine?: Wine;
  /** Colours of this bottle, or those most bottles of its wine have. */
  look: Look;
  matrix: THREE.Matrix4;
  /** Where it is with its shelf pushed in. */
  home: THREE.Matrix4;
  standing: boolean;
}
/** Where a bottle shows on the screen, in pixels. */
export interface Spot {
  id: number;
  x: number;
  y: number;
  radius: number;
  /** False behind our back or outside of the screen: x and y then only tell which way to turn. */
  seen: boolean;
}
interface Focus {
  slot: Slot;
  rack: Rack;
}
interface Pose {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

const glassOf = (look: Look, wine?: Wine) => look.glass ?? (wine ? GLASS[wine.colour] : "#1c2b22");
const capsuleOf = (look: Look, wine?: Wine) => look.capsule ?? (wine ? CAPSULE[wine.colour] : "#6d746f");
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

export class CellarScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.05, 40);
  private readonly controls: OrbitControls;
  private readonly resizeObserver: ResizeObserver;
  private readonly glass = glassGeometry();
  private readonly capsule = capsuleGeometry();
  private readonly label = labelGeometry();
  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly cell = clayGeometry();
  private readonly clay = new THREE.MeshStandardMaterial({ color: "#c8784a", roughness: 0.95 });
  private readonly concrete = new THREE.MeshStandardMaterial({ color: "#777973", roughness: 1 });
  private readonly lamp = new THREE.PointLight("#ffe2b0", 9, 0, 1.6);
  private readonly wood = new THREE.MeshStandardMaterial({ color: "#7d6a55", roughness: 0.85 });
  private readonly beech = new THREE.MeshStandardMaterial({ color: "#d2b48c", roughness: 0.7 });
  private readonly black = new THREE.MeshStandardMaterial({ color: "#1b1d1f", roughness: 0.45 });
  private readonly ring = new THREE.TorusGeometry(0.036, 0.0017, 6, 28);
  /** Around the bottles still to register. */
  private readonly pale = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  private watched: { ids: Set<number>; tell: (spots: Spot[]) => void } | null = null;
  private readonly glow = new THREE.MeshBasicMaterial({ color: "#f2d23a" });
  private readonly reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** Everything rebuilt when the cellar changes. */
  private content = new THREE.Group();
  private placed: Placed[] = [];
  private slots: Slot[] = [];
  private slotPlates?: THREE.InstancedMesh;
  private plates: THREE.Matrix4[] = [];
  /** Fridge shelves that are out, and by how much right now. */
  private drawers = new Map<number, { out: number; stop?: () => void }>();
  private bodies?: THREE.InstancedMesh;
  private capsules?: THREE.InstancedMesh;
  private cellar?: Cellar;
  private cellarKey = "";

  /** The scan of the real room, loaded the first time it is shown. */
  private scan?: { version: string; mesh: SplatMesh; ready: boolean };
  private spark?: SparkRenderer;
  private wantScan = false;
  private disposed = false;
  private removeLasso = () => {};

  private blocked = new Set<number>();
  private highlighted: Set<number> | null = null;
  /** Bottles picked by hand, or null outside of the selection mode. */
  private picked: Set<number> | null = null;
  private pulled?: { id: number; group: THREE.Group; stop: () => void };
  private focused: Focus | null = null;
  /** The rack we stand in front of. Whatever is behind our back is hidden. */
  private facing: Rack | null = null;
  private inset = 0;
  private frame = 0;
  private animations = new Set<(now: number) => boolean>();

  constructor(
    private readonly container: HTMLElement,
    private readonly onTap: (slot: Slot, bottleId: number | null) => void,
    /** Bottles circled with a finger, in selection mode. */
    private readonly onCircle: (bottleIds: number[]) => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.append(this.renderer.domElement);

    this.scene.background = new THREE.Color("#26302c");
    this.scene.fog = new THREE.Fog("#26302c", 5, 14);
    const environment = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = environment.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    environment.dispose();
    this.lamp.position.set(0, 2.3, 1.8);
    this.scene.add(this.lamp, new THREE.HemisphereLight("#dfe8e2", "#3a3f38", 0.9), this.content);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.maxPolarAngle = Math.PI * 0.54;
    this.controls.minDistance = 0.35;
    this.controls.maxDistance = 9;
    this.controls.addEventListener("change", () => {
      this.stayInside();
      this.invalidate();
    });
    // A finger on the scene takes over from any camera flight.
    this.controls.addEventListener("start", () => (this.flight = 0));

    this.listenForTaps();
    this.listenForCircles();
    // The first framing needs the real screen shape, before the observer fires.
    this.resize();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.scan?.mesh.dispose();
    this.spark?.dispose();
    this.resizeObserver.disconnect();
    this.putBack();
    this.clear();
    this.controls.dispose();
    this.clay.map?.dispose();
    for (const item of [
      this.glass, this.capsule, this.label, this.box, this.wood, this.glow, this.cell, this.clay,
      this.concrete, this.beech, this.black, this.ring, this.pale,
    ])
      item.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.removeLasso();
  }

  /** Screen height hidden by the sheet, so the pulled bottle stays in view above it. */
  setInset(pixels: number) {
    if (pixels === this.inset) return;
    this.inset = pixels;
    this.resize();
    if (this.focused) this.fly(this.closeUp(this.focused));
  }

  setCellar(cellar: Cellar) {
    const layout = (c?: Cellar) => JSON.stringify([c?.racks, c?.room]);
    if (this.facing) this.facing = cellar.racks.find((r) => r.id === this.facing!.id) ?? null;
    const racksChanged = layout(this.cellar) !== layout(cellar);
    const key = JSON.stringify([
      cellar.racks,
      cellar.room,
      cellar.bottles.map((b) => [b.id, b.rack_id, b.row, b.col, b.opened_at, b.wine_id, b.empty]),
      cellar.wines.map((w) => [w.id, w.colour, w.label?.version]),
    ]);
    this.cellar = cellar;
    if (key === this.cellarKey) return;
    this.cellarKey = key;
    this.build(cellar);
    if (racksChanged) {
      // Inside a room we stand close, so we need a wider view, like the phone's own camera.
      this.camera.fov = cellar.room ? 62 : 42;
      this.camera.updateProjectionMatrix();
      const home = this.rest();
      this.camera.position.copy(home.position);
      this.controls.target.copy(home.target);
      this.controls.update();
    }
  }

  /** Switch between the scan of the real room and the model. Rejects if the scan cannot load. */
  async showScan(on: boolean): Promise<void> {
    this.wantScan = on;
    const version = this.cellar?.room?.scan;
    if (on && version && this.scan?.version !== version) {
      this.scan?.mesh.removeFromParent();
      this.scan?.mesh.dispose();
      this.scan = undefined;
      // A heavy library: only fetched by those who have a scan.
      const { SparkRenderer, SplatMesh } = await import("@sparkjsdev/spark");
      if (this.disposed) return;
      if (!this.spark) {
        this.spark = new SparkRenderer({ renderer: this.renderer, onDirty: () => this.invalidate() });
        this.scene.add(this.spark);
      }
      const mesh = new SplatMesh({ url: api.scanUrl(version) });
      const scan = { version, mesh, ready: false };
      this.scan = scan;
      await mesh.initialized;
      if (this.disposed || this.scan !== scan) return mesh.dispose();
      scan.ready = true;
      this.scene.add(mesh);
    }
    this.paint();
  }

  private get scanned() {
    return this.wantScan && !!this.scan?.ready && this.scan.version === this.cellar?.room?.scan;
  }

  /** Light up some bottles and dim the others. Null shows everything normally. */
  setHighlight(ids: Set<number> | null) {
    this.highlighted = ids;
    this.paint();
  }

  /** Follow some bottles on the screen, after every drawing. */
  watch(ids: number[], tell: ((spots: Spot[]) => void) | null) {
    this.watched = tell && { ids: new Set(ids), tell };
    this.invalidate();
  }

  private spots(ids: Set<number>): Spot[] {
    const { clientWidth, clientHeight } = this.renderer.domElement;
    const scale = clientHeight / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return this.placed.flatMap(({ bottle, matrix, standing }) => {
      if (!ids.has(bottle.id) || this.blocked.has(bottle.rack_id!)) return [];
      const end = standing ? BOTTLE_LENGTH * 0.72 : bottle.flipped ? 0 : BOTTLE_LENGTH;
      const at = new THREE.Vector3(0, end, 0).applyMatrix4(matrix);
      const depth = -at.clone().applyMatrix4(this.camera.matrixWorldInverse).z;
      at.project(this.camera);
      const behind = depth < this.camera.near;
      // Behind us, the projection comes out mirrored.
      const side = behind ? -1 : 1;
      return [{
        id: bottle.id,
        x: ((at.x * side + 1) / 2) * clientWidth,
        y: ((1 - at.y * side) / 2) * clientHeight,
        radius: behind ? 0 : (0.041 / depth) * scale,
        seen: !behind && Math.abs(at.x) < 1 && Math.abs(at.y) < 1,
      }];
    });
  }

  /** In selection mode one finger circles bottles, and two still move the camera. */
  setPicked(ids: Set<number> | null) {
    this.picked = ids;
    this.controls.touches.ONE = ids ? null : THREE.TOUCH.ROTATE;
    this.controls.mouseButtons.LEFT = ids ? null : THREE.MOUSE.ROTATE;
    this.paint();
  }

  /** Bottles whose visible end is inside an outline drawn on the screen, in pixels. */
  private circled(outline: { x: number; y: number }[]): number[] {
    const { clientWidth, clientHeight } = this.renderer.domElement;
    const racks = new Map(this.cellar?.racks.map((r) => [r.id, r]));
    return this.placed.flatMap(({ bottle, matrix, standing }) => {
      const rack = racks.get(bottle.rack_id!);
      if (!rack || this.blocked.has(rack.id)) return [];
      // Facing a wall, the side walls are seen edge on: nobody circles those on purpose.
      const turn = this.facing ? THREE.MathUtils.degToRad(rack.rotation - this.facing.rotation) : 0;
      if (Math.cos(turn) < 0.7) return [];
      const end = standing ? BOTTLE_LENGTH / 2 : bottle.flipped ? 0 : BOTTLE_LENGTH;
      const at = new THREE.Vector3(0, end, 0).applyMatrix4(matrix).project(this.camera);
      if (Math.abs(at.z) > 1) return [];
      const point = { x: ((at.x + 1) / 2) * clientWidth, y: ((1 - at.y) / 2) * clientHeight };
      return inPolygon(point, outline) ? [bottle.id] : [];
    });
  }

  /** Stand in front of one rack, or go back to the whole cellar with null. */
  face(rackId: number | null) {
    const rack = this.cellar?.racks.find((r) => r.id === rackId) ?? null;
    if (rack?.id === this.facing?.id) {
      this.facing = rack;
      return;
    }
    this.facing = rack;
    this.paint();
    this.slide();
    if (!this.focused) this.fly(this.rest());
  }

  /** Where the camera waits when no slot is selected. */
  private rest(): Pose {
    if (!this.facing) return this.home();
    const { width, height } = rackSize(this.facing);
    const [w, h] = [width / 1000, height / 1000];
    const target = new THREE.Vector3(0, h / 2, 0).applyMatrix4(this.rackMatrix(this.facing));
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.rackTurn(this.facing));
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    if (this.facing.material === "cabinet") {
      // The shelf is out: look down on whole bottles.
      target.addScaledVector(forward, DRAWER / 2);
      const away = (w + 0.14) / 2 / half / Math.min(1, this.camera.aspect);
      const position = target.clone().addScaledVector(forward, away * 0.72);
      position.y += away * 0.7;
      return { position, target };
    }
    // The buttons at the bottom hide part of the view, hence the extra height.
    const distance = Math.max(((h + 0.72) / 2) / half, (w + 0.12) / 2 / half / this.camera.aspect);
    target.y -= 0.2;
    return { position: target.clone().addScaledVector(forward, distance), target };
  }

  /** Racks turned towards the one we face would stand between it and us. */
  private inTheWay(rack: Rack) {
    if (!this.facing || rack.id === this.facing.id) return false;
    const angle = THREE.MathUtils.degToRad(rack.rotation - this.facing.rotation);
    return Math.cos(angle) < -0.3;
  }

  /** Fly to a slot and pull its bottle out, or fly back home. */
  focus(slot: Slot | null, bottleId: number | null) {
    if (this.pulled && this.pulled.id !== bottleId) this.putBack();
    const rack = slot && this.cellar?.racks.find((r) => r.id === slot.rack_id);
    const before = this.focused;
    this.focused = slot && rack ? { slot, rack } : null;
    this.slide();
    if (!this.focused) {
      // News from the server is no reason to move someone who is looking around.
      if (before) this.fly(this.rest());
      return;
    }
    if (!before || before.slot.rack_id !== slot!.rack_id || before.slot.row !== slot!.row || before.slot.col !== slot!.col)
      this.fly(this.closeUp(this.focused));
    const placed = this.placed.find((p) => p.bottle.id === bottleId);
    if (placed && this.pulled?.id !== bottleId) this.pull(placed, this.focused);
  }

  /** The shelf we look at comes out like a drawer, and the others go back in. */
  private slide() {
    const rack = this.focused?.rack ?? this.facing;
    const wanted = rack?.material === "cabinet" ? rack.id : null;
    for (const { id, material } of this.cellar?.racks ?? []) {
      if (material !== "cabinet") continue;
      const drawer = this.drawers.get(id) ?? { out: 0 };
      const to = id === wanted ? DRAWER : 0;
      drawer.stop?.();
      const from = drawer.out;
      if (from === to) continue;
      this.drawers.set(id, drawer);
      drawer.stop = this.animate(520, (t) => {
        drawer.out = THREE.MathUtils.lerp(from, to, ease(t));
        this.moveDrawers();
      });
    }
  }

  private moveDrawers() {
    const racks = new Map(this.cellar?.racks.map((r) => [r.id, r]));
    const push = (rackId: number) => {
      const rack = racks.get(rackId);
      const out = this.drawers.get(rackId)?.out;
      if (!rack || out === undefined) return null;
      const { x, y, z } = new THREE.Vector3(0, 0, out).applyQuaternion(this.rackTurn(rack));
      return new THREE.Matrix4().makeTranslation(x, y, z);
    };
    const moves = new Map([...this.drawers.keys()].map((id) => [id, push(id)]));
    for (const placed of this.placed) {
      const move = moves.get(placed.bottle.rack_id!);
      if (move) placed.matrix.multiplyMatrices(move, placed.home);
    }
    this.slots.forEach(({ rack_id }, i) => {
      const move = moves.get(rack_id);
      if (move) this.slotPlates!.setMatrixAt(i, move.clone().multiply(this.plates[i]));
    });
    if (this.slotPlates) this.slotPlates.instanceMatrix.needsUpdate = true;
    for (const child of this.content.children) {
      const { drawer, home } = child.userData;
      const move = moves.get(drawer);
      if (move) child.position.copy(home).applyMatrix4(move);
    }
    this.paint();
    // Taps are tested against these, and they are only worked out once.
    for (const mesh of [this.bodies, this.capsules, this.slotPlates]) mesh?.computeBoundingSphere();
  }

  /** The spot just in front of a slot, where a pulled bottle stands. */
  private inFront({ slot, rack }: Focus) {
    const place = this.slotMatrix(rack, slot.row, slot.col);
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.rackTurn(rack));
    const stand = new THREE.Vector3().setFromMatrixPosition(place)
      .addScaledVector(forward, this.reach() + (rack.material === "cabinet" ? DRAWER : 0));
    return { stand, forward };
  }

  /** Rooms can be narrow: keep the bottle close to its wall to leave space for the camera. */
  private reach = () => (this.cellar?.room ? 0.2 : 0.36);

  /** Far enough to fit a whole bottle in the part of the screen left free. */
  private closeUp(focus: Focus): Pose {
    const { stand, forward } = this.inFront(focus);
    const free = Math.max(0.3, 1 - this.inset / (this.container.clientHeight || 1));
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const distance = (BOTTLE_LENGTH * 0.62) / (half * free);
    const position = stand.clone().addScaledVector(forward, distance);
    position.y += distance * 0.1;
    return { position, target: stand };
  }

  /* Building --------------------------------------------------------------- */

  private rackTurn(rack: Rack) {
    const angle = THREE.MathUtils.degToRad(rack.rotation);
    return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
  }

  private rackMatrix(rack: Rack) {
    return new THREE.Matrix4().compose(
      new THREE.Vector3(rack.x, rack.y, rack.z), this.rackTurn(rack), new THREE.Vector3(1, 1, 1),
    );
  }

  /** Centre of a slot on the front face of its rack, in the world. */
  private slotMatrix(rack: Rack, row: number, col: number) {
    const { width, height } = rackSize(rack);
    const centre = slotCentre(rack, row, col);
    const local = new THREE.Matrix4().makeTranslation(
      (centre.x - width / 2) / 1000, (height - centre.y) / 1000 + BOARD, 0,
    );
    return this.rackMatrix(rack).multiply(local);
  }

  private clear() {
    this.scene.remove(this.content);
    this.content.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      if (object instanceof THREE.InstancedMesh) object.dispose();
      if (object.userData.own || object.userData.halo) object.geometry.dispose();
      if (object.userData.own || object.userData.ownMaterial)
        this.discard(object.material as THREE.MeshStandardMaterial);
    });
    this.content = new THREE.Group();
    this.scene.add(this.content);
  }

  private discard(material: THREE.MeshStandardMaterial) {
    material.map?.dispose();
    material.dispose();
  }

  private build(cellar: Cellar) {
    this.putBack();
    this.clear();
    this.buildRoom();
    this.slots = [];
    const slotMatrices: THREE.Matrix4[] = [];
    const boards: THREE.Matrix4[] = [];
    for (const rack of cellar.racks) {
      if (rack.material === "terracotta") this.buildClay(rack);
      else if (rack.material === "wood") boards.push(...this.boards(rack));
      const size = new THREE.Matrix4().makeScale(rack.slot_w_mm / 1000, rack.slot_h_mm / 1000, 1);
      for (let row = 0; row < rack.rows; row++)
        for (let col = 0; col < rack.cols; col++) {
          if (isMissing(rack, row, col)) continue;
          this.slots.push({ rack_id: rack.id, row, col });
          slotMatrices.push(this.slotMatrix(rack, row, col).multiply(size));
        }
    }
    this.buildCabinet(cellar.racks.filter((r) => r.material === "cabinet"));
    const boardMesh = this.instances(this.box, this.wood, boards);

    // Invisible plates in front of the slots catch the taps, even on empty ones.
    const plate = new THREE.PlaneGeometry(1, 1).translate(0, 0, 0.03);
    const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.slotPlates = this.instances(plate, unseen, slotMatrices);
    this.slotPlates.userData.own = true;
    this.plates = slotMatrices;

    const wines = new Map(cellar.wines.map((w) => [w.id, w]));
    const looks = wineLooks(cellar.bottles);
    const racks = new Map(cellar.racks.map((r) => [r.id, r]));
    this.placed = cellar.bottles.flatMap((bottle): Placed[] => {
      const rack = bottle.rack_id === null ? undefined : racks.get(bottle.rack_id);
      const wine = wines.get(bottle.wine_id ?? -1);
      if (!rack || bottle.opened_at) return [];
      const own = { capsule: bottle.look.capsule ?? undefined, glass: bottle.look.glass ?? undefined };
      const look = looks.get(bottle.wine_id ?? -1) ?? own;
      const clay = rack.material === "terracotta" || rack.material === "pile";
      const standing = rack.material === "shelf";
      if (standing) {
        const upright = new THREE.Matrix4().compose(
          new THREE.Vector3(0, -rack.slot_h_mm / 2000, -0.07), STANDING, new THREE.Vector3(1, 1, 1),
        );
        const matrix = this.slotMatrix(rack, bottle.row!, bottle.col!).multiply(upright);
        return [{ bottle, wine, look, matrix, home: matrix.clone(), standing }];
      }
      const rest = clay
        ? BOTTLE_RADIUS - Math.min(rack.slot_w_mm, rack.slot_h_mm) * 0.000445
        : -rack.slot_h_mm / 2000 + BOTTLE_RADIUS + BOARD / 2 + 0.001;
      // In a fridge, bottles lie head to tail, and those neck first are at the back.
      const neck = clay ? 0.09 : rack.material === "cabinet" ? -0.08 : 0.035;
      const front = bottle.flipped ? 0.015 : neck - BOTTLE_LENGTH;
      const lying = new THREE.Matrix4().compose(
        new THREE.Vector3(0, rest, front), bottle.flipped ? FLIPPED : LYING, new THREE.Vector3(1, 1, 1),
      );
      const matrix = this.slotMatrix(rack, bottle.row!, bottle.col!).multiply(lying);
      return [{ bottle, wine, look, matrix, home: matrix.clone(), standing }];
    });
    const matrices = this.placed.map((p) => p.matrix);
    const shiny = (roughness: number) =>
      new THREE.MeshStandardMaterial({ roughness, metalness: 0.1 });
    this.bodies = this.instances(this.glass, shiny(0.18), matrices);
    this.capsules = this.instances(this.capsule, shiny(0.45), matrices);
    this.bodies.userData.ownMaterial = this.capsules.userData.ownMaterial = true;
    this.stickLabels();
    this.content.add(boardMesh, this.slotPlates, this.bodies, this.capsules);
    if (this.drawers.size) this.moveDrawers();
    else this.paint();
  }

  /** Standing bottles show their label to the room. The others only once pulled out. */
  private stickLabels() {
    const { content } = this;
    for (const { bottle, wine, matrix, standing } of this.placed) {
      if (!standing || !wine?.label) continue;
      const map = pastedLabel(api.labelUrl(wine.label), (picture, ratio) => {
        if (this.content !== content) return picture.dispose();
        const paper = new THREE.Mesh(
          labelGeometry(ratio), new THREE.MeshStandardMaterial({ map, roughness: 0.8 }),
        );
        paper.applyMatrix4(matrix);
        paper.userData = { own: true, rackId: bottle.rack_id, bottleId: bottle.id };
        content.add(paper);
        this.paint();
      });
    }
  }

  private instances(
    geometry: THREE.BufferGeometry, material: THREE.Material, matrices: THREE.Matrix4[],
  ) {
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.frustumCulled = false;
    return mesh;
  }

  private buildRoom() {
    const own = (mesh: THREE.Mesh) => {
      mesh.userData.own = true;
      this.content.add(mesh);
    };
    const room = this.cellar?.room;
    this.clay.map?.dispose();
    this.clay.map = null;
    this.clay.color.set("#c8784a");
    if (room) {
      const picture = (name: "floor" | "ceiling" | "terracotta", plain: string) => {
        const material = new THREE.MeshStandardMaterial({ color: plain, roughness: 1 });
        const version = room.surfaces[name];
        if (version) this.dress(material, api.surfaceUrl(name, version));
        return material;
      };
      const plane = new THREE.PlaneGeometry(room.width, room.depth);
      const middle = room.depth / 2;
      const ground = new THREE.Mesh(plane.clone().rotateX(-Math.PI / 2), picture("floor", "#5d6159"));
      ground.position.set(0, 0.001, middle);
      own(ground);
      // The vault rests on the walls, behind the racks.
      const vault = new THREE.Mesh(
        plane.scale(1.4, 1.2, 1).rotateX(Math.PI / 2), picture("ceiling", "#a9a99f"),
      );
      vault.position.set(0, room.height, middle);
      own(vault);
      const shell = new THREE.Mesh(
        new THREE.BoxGeometry(room.width + 0.6, room.height + 0.02, room.depth + 0.4),
        new THREE.MeshStandardMaterial({ color: "#6b4a34", roughness: 1, side: THREE.BackSide }),
      );
      shell.position.set(0, room.height / 2, middle - 0.1);
      own(shell);
      for (const { kind, x, z, height } of room.decor) {
        const wicker = kind === "wicker";
        const jar = new THREE.Mesh(
          demijohnGeometry(),
          new THREE.MeshStandardMaterial({
            color: wicker ? "#9c7a4e" : "#3f6455", roughness: wicker ? 0.9 : 0.12,
            transparent: !wicker, opacity: wicker ? 1 : 0.85,
          }),
        );
        jar.position.set(x, 0, z);
        jar.scale.setScalar(height);
        jar.userData.decor = true;
        own(jar);
      }
      if (room.surfaces.terracotta) this.dress(this.clay, api.surfaceUrl("terracotta", room.surfaces.terracotta));
      this.lamp.position.set(0, room.height * 0.8, room.depth * 0.75);
      this.lamp.intensity = 2.6;
      return;
    }
    this.lamp.position.set(0, 2.3, 1.8);
    this.lamp.intensity = 9;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: "#5d6159", roughness: 1 }),
    );
    own(floor);
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 6),
      new THREE.MeshStandardMaterial({ color: "#8d948a", roughness: 1 }),
    );
    const back = Math.min(0, ...(this.cellar?.racks.map((r) => r.z) ?? []));
    const deep = this.cellar?.racks.some((r) => r.material === "cabinet") ? CABINET_DEPTH : RACK_DEPTH;
    wall.position.set(0, 3, back - deep - 0.05);
    own(wall);
  }

  private dress(material: THREE.MeshStandardMaterial, url: string) {
    new THREE.TextureLoader().load(url, (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = 8;
      material.map = texture;
      material.color.set("#ffffff");
      material.needsUpdate = true;
      this.invalidate();
    });
  }

  private buildClay(rack: Rack) {
    const cells: THREE.Matrix4[] = [];
    const size = new THREE.Matrix4().makeScale(rack.slot_w_mm / 1000, rack.slot_h_mm / 1000, CLAY_DEPTH);
    for (let row = 0; row < rack.rows; row++)
      for (let col = 0; col < rack.cols; col++)
        if (!isMissing(rack, row, col)) cells.push(this.slotMatrix(rack, row, col).multiply(size));
    const mesh = this.instances(this.cell, this.clay, cells);
    // Fired clay is never even. The same block keeps the same shade.
    const shade = new THREE.Color();
    cells.forEach((_, i) => {
      const noise = Math.abs(Math.sin((i + 1) * 12.9898 + rack.id * 78.233) * 43758.5453) % 1;
      mesh.setColorAt(i, shade.setScalar(0.86 + noise * 0.14));
    });
    const { width, height } = rackSize(rack);
    const [w, h] = [width / 1000, height / 1000];
    const slab = (y: number, tall: number, z: number, deep: number) => {
      const block = new THREE.Mesh(this.box, this.concrete);
      block.applyMatrix4(
        this.rackMatrix(rack).multiply(
          new THREE.Matrix4().compose(
            new THREE.Vector3(0, y, z), new THREE.Quaternion(), new THREE.Vector3(w, tall, deep),
          ),
        ),
      );
      block.userData.rackId = rack.id;
      this.content.add(block);
    };
    mesh.userData.rackId = rack.id;
    slab(h / 2 + BOARD, h, -CLAY_DEPTH - 0.01, 0.02);
    // Rows near the floor rest on hollow concrete blocks. Higher ones rest on other clay.
    if (rack.y > 0.05 && rack.y < 0.6) this.buildBlocks(rack, w);
    this.content.add(mesh);
  }

  /** One fridge around all its shelves. A gap between two shelves is the control panel. */
  private buildCabinet(racks: Rack[]) {
    if (!racks.length) return;
    const shelves = [...racks].sort((a, b) => a.y - b.y);
    const inner = Math.max(...racks.map((r) => rackSize(r).width)) / 1000 + 0.03;
    const top = (r: Rack) => r.y + rackSize(r).height / 1000;
    const low = shelves[0].y;
    const high = Math.max(...racks.map(top)) + 0.03;
    const base = this.rackMatrix({ ...shelves[0], y: 0 });
    const part = (material: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, drawer?: Rack, floor = false) => {
      const mesh = new THREE.Mesh(this.box, material);
      mesh.applyMatrix4(
        base.clone().multiply(
          new THREE.Matrix4().compose(
            new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz),
          ),
        ),
      );
      if (drawer) mesh.userData = { drawer: drawer.id, floor, home: mesh.position.clone() };
      this.content.add(mesh);
    };
    const side = 0.03;
    const middle = -CABINET_DEPTH / 2 + 0.02;
    for (const s of [-1, 1]) part(this.black, s * (inner + side) / 2, high / 2, middle, side, high, CABINET_DEPTH);
    part(this.black, 0, high + side / 2, middle, inner + side * 2, side, CABINET_DEPTH);
    part(this.black, 0, low / 2, middle, inner, low, CABINET_DEPTH);
    part(this.black, 0, high / 2, -CABINET_DEPTH + 0.025, inner, high, 0.01);
    shelves.forEach((shelf, i) => {
      const under = i ? top(shelves[i - 1]) : shelf.y;
      const gap = shelf.y - under;
      if (gap > 0.03) part(this.black, 0, under + gap / 2, middle, inner, gap, CABINET_DEPTH);
      // The lowest shelf of each compartment is its floor: its wood only shows once it is out.
      const floor = !i || gap > 0.03;
      part(this.beech, 0, shelf.y + 0.004, 0.032, inner - 0.01, 0.03, 0.014, shelf, floor);
      const { cols, slot_w_mm } = shelf;
      for (let col = 0; col <= cols; col++)
        part(this.beech, ((col - cols / 2) * slot_w_mm) / 1000, shelf.y + 0.006, middle, 0.012, 0.01, CABINET_DEPTH - 0.04, shelf, floor);
    });
  }

  /** Hollow blocks lying on their side, about half a metre each. */
  private buildBlocks(rack: Rack, width: number) {
    const count = Math.max(1, Math.round(width / 0.5));
    const long = width / count;
    const wall = 0.035;
    const tall = rack.y + BOARD;
    const base = this.rackMatrix(rack);
    const part = (x: number, y: number, sx: number, sy: number, z = -CLAY_DEPTH / 2 - 0.01, sz = CLAY_DEPTH) => {
      const mesh = new THREE.Mesh(this.box, this.concrete);
      mesh.applyMatrix4(
        base.clone().multiply(
          new THREE.Matrix4().compose(
            new THREE.Vector3(x, y - rack.y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz),
          ),
        ),
      );
      mesh.userData.rackId = rack.id;
      this.content.add(mesh);
    };
    for (let i = 0; i < count; i++) {
      const x = -width / 2 + long * (i + 0.5);
      part(x, tall - wall / 2, long, wall);
      part(x, wall / 2, long, wall);
      for (const side of [-1, 1]) part(x + side * (long / 2 - wall / 2), tall / 2, wall, tall);
      part(x, tall / 2, long, tall, -CLAY_DEPTH, 0.02);
    }
  }

  private boards(rack: Rack): THREE.Matrix4[] {
    const { width, height } = rackSize(rack);
    const [w, h] = [width / 1000, height / 1000];
    const base = this.rackMatrix(rack);
    const board = (x: number, y: number, sx: number, sy: number) =>
      base.clone().multiply(
        new THREE.Matrix4().compose(
          new THREE.Vector3(x, y, -RACK_DEPTH / 2),
          new THREE.Quaternion(),
          new THREE.Vector3(sx, sy, RACK_DEPTH),
        ),
      );
    const out: THREE.Matrix4[] = [];
    for (let row = 0; row <= rack.rows; row++)
      out.push(board(0, (row * rack.slot_h_mm) / 1000 + BOARD, w + BOARD, BOARD));
    const uprights = rack.staggered ? [0, w] : [];
    if (!rack.staggered)
      for (let col = 0; col <= rack.cols; col++) uprights.push((col * rack.slot_w_mm) / 1000);
    for (const x of uprights) out.push(board(x - w / 2, h / 2 + BOARD, BOARD, h));
    return out;
  }

  private paint() {
    if (!this.bodies || !this.capsules) return;
    const colour = new THREE.Color();
    for (const ring of this.content.children.filter((c) => c.userData.halo)) {
      this.content.remove(ring);
      (ring as THREE.Mesh).geometry.dispose();
    }
    for (const rings of this.content.children.filter((c) => c.userData.waiting)) {
      this.content.remove(rings);
      (rings as THREE.InstancedMesh).dispose();
    }
    this.content.children.filter((c) => c.userData.fresh).forEach((c) => this.content.remove(c));

    // Over the scan the model stays in place, unseen: it is what makes the picture tappable.
    const scanned = this.scanned;
    if (this.scan) {
      this.scan.mesh.visible = scanned;
      this.scan.mesh.recolor.setScalar(this.highlighted ? 0.55 : 1);
    }
    const hidden = new Set(this.cellar?.racks.filter((r) => this.inTheWay(r)).map((r) => r.id));
    this.blocked = hidden;
    const targets: THREE.Object3D[] = [this.bodies, this.capsules, this.slotPlates!];
    for (const child of this.content.children) {
      const { rackId, decor, bottleId } = child.userData;
      const out = bottleId !== undefined && this.pulled?.id === bottleId;
      const away = out || hidden.has(rackId) || (decor && !!this.facing);
      const flush = child.userData.floor && !this.drawers.get(child.userData.drawer)?.out;
      child.visible = targets.includes(child) || (!scanned && !away && !flush);
    }
    for (const mesh of [this.bodies, this.capsules]) {
      const material = mesh.material as THREE.Material;
      material.colorWrite = material.depthWrite = !scanned;
    }
    this.glow.depthTest = !scanned;
    this.glow.transparent = scanned;
    this.pale.depthTest = !scanned;
    this.pale.transparent = scanned;
    const since = this.cellar?.room?.scanned_at ?? "";
    const waiting: THREE.Matrix4[] = [];
    this.placed.forEach(({ bottle, wine, look, matrix, standing }, i) => {
      const lit = this.picked ? isUnknown(bottle) : !this.highlighted || this.highlighted.has(bottle.id);
      const level = lit ? 1 : DIMMED;
      this.bodies!.setColorAt(i, colour.set(glassOf(look, wine)).multiplyScalar(level));
      this.capsules!.setColorAt(i, colour.set(capsuleOf(look, wine)).multiplyScalar(level));
      const hide = this.pulled?.id === bottle.id || hidden.has(bottle.rack_id!);
      this.bodies!.setMatrixAt(i, hide ? HIDDEN : matrix);
      this.capsules!.setMatrixAt(i, hide ? HIDDEN : matrix);
      if ((this.highlighted?.has(bottle.id) || this.picked?.has(bottle.id)) && !hide) this.content.add(this.halo(matrix, bottle.flipped, standing));
      if (this.picked && lit && !hide && !this.picked.has(bottle.id)) waiting.push(this.ringMatrix(matrix, bottle.flipped, standing));
      if (scanned && !hide && bottle.added_at > since) this.content.add(...this.fresh(look, wine, matrix));
    });
    if (waiting.length) {
      const rings = this.instances(this.ring, this.pale, waiting);
      rings.userData.waiting = true;
      rings.renderOrder = 9;
      this.content.add(rings);
    }
    for (const mesh of [this.bodies, this.capsules]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    this.invalidate();
  }

  /** A bottle that arrived after the scan was made. */
  private fresh(look: Look, wine: Wine | undefined, matrix: THREE.Matrix4) {
    const parts: [THREE.BufferGeometry, string][] = [
      [this.glass, glassOf(look, wine)], [this.capsule, capsuleOf(look, wine)],
    ];
    return parts.map(([geometry, color]) => {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.25 }));
      mesh.applyMatrix4(matrix);
      mesh.userData.fresh = mesh.userData.ownMaterial = true;
      return mesh;
    });
  }

  /** Same places as the halos, in one drawing for hundreds of bottles. */
  private ringMatrix(bottleMatrix: THREE.Matrix4, flipped: boolean, standing: boolean) {
    const place = standing
      ? new THREE.Matrix4().makeTranslation(0, BOTTLE_LENGTH * 0.72, BOTTLE_RADIUS + 0.01)
      : new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, flipped ? 0.002 : BOTTLE_LENGTH - 0.02, 0);
    return bottleMatrix.clone().multiply(place);
  }

  private halo(bottleMatrix: THREE.Matrix4, flipped: boolean, standing: boolean) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.0032, 10, 40), this.glow);
    // Always facing the room: around the neck, the base, or the shoulders of a standing bottle.
    if (standing) ring.geometry.translate(0, BOTTLE_LENGTH * 0.72, BOTTLE_RADIUS + 0.01);
    else ring.geometry.rotateX(Math.PI / 2).translate(0, flipped ? 0.002 : BOTTLE_LENGTH - 0.02, 0);
    ring.applyMatrix4(bottleMatrix);
    ring.userData.halo = true;
    ring.renderOrder = 10;
    return ring;
  }

  /* Moving ----------------------------------------------------------------- */

  private pull(placed: Placed, focus: Focus) {
    const { stand, forward } = this.inFront(focus);
    const { bottle, wine, look, matrix } = placed;
    const texture = labelTexture(wine);
    const materials = [
      new THREE.MeshStandardMaterial({ color: glassOf(look, wine), roughness: 0.15 }),
      new THREE.MeshStandardMaterial({ color: capsuleOf(look, wine), roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ map: texture, roughness: 0.8 }),
    ];
    const group = new THREE.Group();
    group.add(
      new THREE.Mesh(this.glass, materials[0]),
      new THREE.Mesh(this.capsule, materials[1]),
    );
    const paper = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(this.label, materials[2]);
    group.add(paper);
    let pasted: THREE.Texture | undefined;
    if (wine?.label)
      pasted = pastedLabel(api.labelUrl(wine.label), (picture, ratio) => {
        if (this.pulled?.group !== group) return picture.dispose();
        paper.geometry = labelGeometry(ratio);
        materials[2].map = picture;
        materials[2].needsUpdate = true;
        this.invalidate();
      });
    const from = { position: new THREE.Vector3(), turn: new THREE.Quaternion() };
    matrix.decompose(from.position, from.turn, new THREE.Vector3());
    // First straight out of the slot, then upright with its label to the camera.
    const inside = new THREE.Vector3().setFromMatrixPosition(placed.home);
    // Off a shelf that is out, it is picked up. Out of a hole, it slides.
    const drawer = focus.rack.material === "cabinet" ? focus.rack.id : null;
    const out = drawer === null
      ? from.position.clone().addScaledVector(forward, BOTTLE_LENGTH + 0.06)
      : inside.clone().addScaledVector(forward, DRAWER).add(new THREE.Vector3(0, 0.16, 0));
    const upright = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), forward);
    const standing = stand.clone().add(new THREE.Vector3(0, -BOTTLE_LENGTH / 2, 0));
    this.scene.add(group);
    const stop = this.animate(drawer === null ? 1100 : 1500, (whole) => {
      // Wait on the shelf while it comes out.
      const t = drawer === null ? whole : Math.max(0, (whole - 0.35) / 0.65);
      if (drawer !== null) from.position.copy(inside).addScaledVector(forward, this.drawers.get(drawer)?.out ?? 0);
      const slide = ease(Math.min(1, t / 0.5));
      const rise = ease(Math.max(0, (t - 0.4) / 0.6));
      group.position.lerpVectors(from.position, out, slide).lerp(standing, rise);
      group.quaternion.slerpQuaternions(from.turn, upright, rise);
    });
    this.pulled = {
      id: bottle.id,
      group,
      stop: () => {
        stop();
        texture.dispose();
        pasted?.dispose();
        if (paper.geometry !== this.label) paper.geometry.dispose();
        materials.forEach((m) => m.dispose());
      },
    };
    this.paint();
  }

  private putBack() {
    if (!this.pulled) return;
    this.pulled.stop();
    this.scene.remove(this.pulled.group);
    this.pulled = undefined;
    this.paint();
  }

  private home(): Pose {
    const room = this.cellar?.room;
    if (room)
      return {
        position: new THREE.Vector3(0, room.height * 0.62, room.depth + 0.35),
        target: new THREE.Vector3(0, room.height * 0.5, room.depth * 0.45),
      };
    const box = new THREE.Box3();
    for (const rack of this.cellar?.racks ?? [])
      for (const [row, col] of [[0, 0], [rack.rows - 1, rack.cols - 1]]) {
        const at = new THREE.Vector3().setFromMatrixPosition(this.slotMatrix(rack, row, col));
        box.expandByPoint(at);
      }
    if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, 0, 0), new THREE.Vector3(0.5, 1, 0));
    const size = box.getSize(new THREE.Vector3()).addScalar(0.2);
    const target = box.getCenter(new THREE.Vector3());
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const distance = Math.max(size.y / 2 / half, size.x / 2 / half / this.camera.aspect) + size.z;
    const position = target.clone().add(new THREE.Vector3(distance * 0.22, distance * 0.16, distance));
    return { position, target };
  }

  private flight = 0;

  private fly(to: Pose) {
    const from = { position: this.camera.position.clone(), target: this.controls.target.clone() };
    const flight = (this.flight = performance.now());
    this.animate(900, (t) => {
      if (this.flight !== flight) return;
      this.camera.position.lerpVectors(from.position, to.position, ease(t));
      this.controls.target.lerpVectors(from.target, to.target, ease(t));
      this.controls.update();
    });
  }

  private animate(duration: number, step: (t: number) => void): () => void {
    const start = performance.now();
    const length = this.reducedMotion ? 1 : duration;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / length));
      step(t);
      return t < 1;
    };
    this.animations.add(tick);
    this.invalidate();
    return () => this.animations.delete(tick);
  }

  /** Turning around slides along the walls of the room instead of passing through them. */
  private stayInside() {
    const room = this.cellar?.room;
    // Facing a rack, we step back through the opposite wall, which is hidden.
    if (!room || this.facing) return;
    const { position } = this.camera;
    const side = room.width / 2 - 0.14;
    position.set(
      THREE.MathUtils.clamp(position.x, -side, side),
      THREE.MathUtils.clamp(position.y, 0.25, room.height - 0.12),
      THREE.MathUtils.clamp(position.z, 0.15, room.depth + 0.5),
    );
    this.camera.lookAt(this.controls.target);
  }

  /** Draw only when something changed: a phone in a cellar has no charger. */
  private invalidate() {
    if (this.frame) return;
    this.frame = requestAnimationFrame((now) => {
      this.frame = 0;
      for (const tick of this.animations) if (!tick(now)) this.animations.delete(tick);
      // Another tab is open: resizing draws again on the way back.
      if (this.container.clientWidth) {
        this.renderer.render(this.scene, this.camera);
        this.watched?.tell(this.spots(this.watched.ids));
      }
      if (this.animations.size) this.invalidate();
    });
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    if (this.inset) this.camera.setViewOffset(width, height, 0, this.inset / 2, width, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  private listenForCircles() {
    const canvas = this.renderer.domElement;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const line = svg.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "polygon"));
    svg.classList.add("lasso");
    this.container.append(svg);
    let outline: { x: number; y: number }[] = [];
    const fingers = new Set<number>();
    const draw = () => line.setAttribute("points", outline.map((p) => `${p.x},${p.y}`).join(" "));
    const add = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      outline.push({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      draw();
    };
    const lift = (e: PointerEvent, done: boolean) => {
      fingers.delete(e.pointerId);
      // Anything shorter is a tap, handled elsewhere.
      const reach = Math.max(0, ...outline.map((p) => Math.hypot(p.x - outline[0].x, p.y - outline[0].y)));
      if (done && this.picked && reach > 12) this.onCircle(this.circled(outline));
      outline = [];
      draw();
    };
    canvas.addEventListener("pointerdown", (e) => {
      fingers.add(e.pointerId);
      outline = [];
      if (this.picked && fingers.size === 1) add(e);
      else draw();
    });
    canvas.addEventListener("pointermove", (e) => {
      if (this.picked && outline.length && fingers.size === 1) add(e);
    });
    canvas.addEventListener("pointerup", (e) => lift(e, true));
    canvas.addEventListener("pointercancel", (e) => lift(e, false));
    this.removeLasso = () => svg.remove();
  }

  private listenForTaps() {
    const canvas = this.renderer.domElement;
    let down = { x: 0, y: 0, at: 0 };
    canvas.addEventListener("pointerdown", (e) => {
      down = { x: e.clientX, y: e.clientY, at: e.timeStamp };
    });
    canvas.addEventListener("pointerup", (e) => {
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (moved > 8 || e.timeStamp - down.at > 500 || !this.slotPlates) return;
      const rect = canvas.getBoundingClientRect();
      const pointer = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      const ray = new THREE.Raycaster();
      ray.setFromCamera(pointer, this.camera);
      // Necks stick out in front of the neighbouring slots, so bottles are tested too.
      const hit = ray
        .intersectObjects([this.bodies!, this.capsules!, this.slotPlates])
        .find((h) => h.object !== this.slotPlates || !this.blocked.has(this.slots[h.instanceId!].rack_id));
      if (hit?.instanceId === undefined) return;
      if (hit.object !== this.slotPlates) {
        const { bottle } = this.placed[hit.instanceId];
        this.onTap({ rack_id: bottle.rack_id!, row: bottle.row!, col: bottle.col! }, bottle.id);
        return;
      }
      const slot = this.slots[hit.instanceId];
      const here = this.placed.find(
        ({ bottle }) =>
          bottle.rack_id === slot.rack_id && bottle.row === slot.row && bottle.col === slot.col,
      );
      this.onTap(slot, here?.bottle.id ?? null);
    });
  }
}
