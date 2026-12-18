import * as THREE from 'three';
import { GARDEN_W, GARDEN_D } from './config.js';
import { makeRake, makeRingRake, makeBucket, makeShovel, makeLeveler } from './models.js';

const HW = GARDEN_W / 2, HD = GARDEN_D / 2;
const RAKE_LEAD = 0.45; // you hold the handle: the rake head trails this far behind the cursor
const angleLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

/** Mouse input and the garden tools: rake, ripples, level, pile, dig, stones. */
export class Tools {
  constructor({ camera, dom, scene, sand, stones, audio, dust, undo }) {
    Object.assign(this, { camera, dom, scene, sand, stones, audio, dust, undo });
    this.remembered = true; // has this press already saved its undo copy?
    this.tool = 'rake';
    this.size = 1.1; // rake width / brush size
    this.down = false;
    this.ndc = new THREE.Vector2(9, 9);
    this.ray = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.point = new THREE.Vector3();
    this.onSand = false;
    this.hasPoint = false;
    this.ripples = [];
    this.time = 0;

    // Rake state: where its head is and which way it's facing (travel direction)
    this.head = new THREE.Vector3();
    this.heading = Math.PI; // facing the camera
    this.raking = false;

    // 3D tool models
    // Level board state (pulled along like the rake)
    this.board = { head: new THREE.Vector3(), heading: Math.PI, active: false, level: 0 };

    this.models = {
      rake: makeRake(this.size),
      level: makeLeveler(this.size * 1.3),
      ripple: makeRingRake(),
      pile: makeBucket(),
      dig: makeShovel(),
    };
    for (const m of Object.values(this.models)) {
      m.visible = false;
      scene.add(m);
    }
    this.bucketTilt = 0;
    this.digPhase = 0;
    this.flung = false;

    this.cursor = new THREE.Mesh(
      new THREE.RingGeometry(0.97, 1, 64).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, depthWrite: false, depthTest: false })
    );
    this.cursor.renderOrder = 10;
    this.cursor.visible = false;
    scene.add(this.cursor);

    // Touch screens: one finger uses the tool; as soon as a second finger touches,
    // the tool lets go (two fingers turn and zoom the camera instead).
    this.touches = new Set();
    this.multiTouch = false;
    dom.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' && (!e.isPrimary || this.multiTouch)) return;
      this.setNdc(e);
    });
    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.pointerType === 'touch') {
        this.touches.add(e.pointerId);
        if (this.touches.size > 1) {
          this.multiTouch = true;
          up();
          this.ndc.set(9, 9);
          return;
        }
      }
      this.setNdc(e);
      this.down = true;
      dom.setPointerCapture(e.pointerId);
      this.begin();
    });
    const touchEnd = (e) => {
      if (e.pointerType !== 'touch') return;
      this.touches.delete(e.pointerId);
      if (this.touches.size === 0) this.multiTouch = false;
    };
    dom.addEventListener('pointerup', touchEnd);
    dom.addEventListener('pointercancel', touchEnd);
    const up = () => {
      if (!this.down) return;
      this.down = false;
      this.raking = false;
      this.board.active = false;
      this.sand.endStroke();
      this.audio.setRake(0);
      this.audio.setPour(0);
      if (this.stones.held) this.stones.release();
    };
    dom.addEventListener('pointerup', up);
    dom.addEventListener('pointercancel', up);
    dom.addEventListener('pointerleave', () => this.ndc.set(9, 9));

    // Scroll wheel while holding a stone: raise / lower it (instead of zooming the camera).
    // Capture phase on window runs before OrbitControls' own wheel listener.
    window.addEventListener('wheel', (e) => {
      if (!this.stones.held) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      this.stones.liftHeld(-dy * 0.0015);
    }, { capture: true, passive: false });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyQ') this.stones.rotateHeld(0.5);
      if (e.code === 'KeyE') this.stones.rotateHeld(-0.5);
      if (e.code === 'KeyX' || e.code === 'Delete') {
        const s = this.stones.held || this.hoveredStone();
        if (s) {
          this.removeStone(s);
          this.down = false;
        }
      }
    });
  }

  /**
   * Call right before a press first changes the garden: saves one undo copy per press.
   * (Not at the press itself, so a tap that changes nothing doesn't use up the undo.)
   */
  beforeChange(label) {
    if (this.remembered) return;
    this.remembered = true;
    this.undo.remember(label, this.ripples);
  }

  removeStone(s) {
    // a held stone already has an undo copy from when it was picked up
    if (s !== this.stones.held) this.undo.remember('Stone back', this.ripples);
    this.stones.remove(s);
  }

  /** Take back the last stroke or stone move. Returns what was undone (or null). */
  undoLast() {
    if (this.down || this.stones.held) return null;
    const snap = this.undo.restore();
    if (!snap) return null;
    this.ripples = snap.ripples; // rings that were still being drawn back then carry on
    return snap.label;
  }

  /** Everything drawn for the tools (hidden when taking a photo). */
  get visuals() {
    return [...Object.values(this.models), this.cursor];
  }

  setNdc(e) {
    const r = this.dom.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  setTool(name) {
    this.tool = name;
    this.raking = false;
    this.board.active = false;
    this.sand.endStroke();
    this.audio.setRake(0);
    this.audio.setPour(0);
  }

  setSize(s) {
    this.size = s;
    for (const [key, make] of [['rake', () => makeRake(s)], ['level', () => makeLeveler(s * 1.3)]]) {
      this.scene.remove(this.models[key]);
      this.models[key] = make();
      this.models[key].visible = false;
      this.scene.add(this.models[key]);
    }
  }

  brushRadius() {
    return this.size * 0.9;
  }

  hoveredStone() {
    this.ray.setFromCamera(this.ndc, this.camera);
    const hit = this.ray.intersectObjects(this.stones.list.map((s) => s.mesh), false)[0];
    return hit ? hit.object.userData.stone : null;
  }

  /** Where the mouse points on the sand (works on mounds too). */
  pick() {
    this.ray.setFromCamera(this.ndc, this.camera);
    this.plane.constant = 0;
    if (!this.ray.ray.intersectPlane(this.plane, this.point)) return false;
    for (let k = 0; k < 4; k++) {
      const inside = Math.abs(this.point.x) < HW && Math.abs(this.point.z) < HD;
      this.plane.constant = -(inside ? this.sand.heightAt(this.point.x, this.point.z) : 0);
      if (!this.ray.ray.intersectPlane(this.plane, this.point)) return false;
    }
    return true;
  }

  /** Side direction relative to the camera (used to aim the bucket and shovel). */
  cameraYaw() {
    const d = new THREE.Vector3();
    this.camera.getWorldDirection(d);
    return Math.atan2(d.x, d.z);
  }

  begin() {
    // work out where we're pointing right now: a finger has no hover before it touches,
    // so the last frame's position may be out of date (or nowhere)
    this.hasPoint = this.pick();
    this.onSand = this.hasPoint && Math.abs(this.point.x) < HW && Math.abs(this.point.z) < HD;
    if (!this.hasPoint) return;
    this.remembered = false;
    if (this.tool === 'stone') {
      const s = this.hoveredStone();
      if (s) {
        this.beforeChange('Stone back');
        this.stones.grab(s);
        this.lastStone = s; // for the Remove button on touch screens
      }
    } else if (this.tool === 'rake' && this.onSand) {
      this.raking = true;
      this.startAtPoint(this.head, this.heading);
      this.sand.beginStroke();
    } else if (this.tool === 'level' && this.onSand) {
      const b = this.board;
      b.active = true;
      this.startAtPoint(b.head, b.heading);
      b.level = this.sand.heightAt(b.head.x, b.head.z);
    } else if (this.tool === 'ripple' && this.onSand) {
      // Snap ripples to a stone if you click next to one
      let cx = this.point.x, cz = this.point.z, r0 = 0;
      for (const f of this.stones.footprints()) {
        if (Math.hypot(f.x - cx, f.z - cz) < f.r + 0.6) {
          cx = f.x; cz = f.z; r0 = f.r;
          break;
        }
      }
      const reach = Math.max(1, this.size * 1.4);
      this.beforeChange('Stroke undone');
      this.ripples.push({ cx, cz, r0, r: r0, max: r0 + reach, angle: 0 });
    } else if (this.tool === 'dig') {
      this.digPhase = 0;
    }
  }

  /**
   * Put a pulled tool right behind where the press began. A finger has no hover, so the
   * tool is still where it was last used: without this, a tap drags a line all the way over.
   */
  startAtPoint(head, heading) {
    head.set(this.point.x - Math.sin(heading) * RAKE_LEAD, 0, this.point.z - Math.cos(heading) * RAKE_LEAD);
  }

  // ---------- Rake ----------
  updateRake(dt) {
    const p = this.point;
    const dirX = Math.sin(this.heading), dirZ = Math.cos(this.heading);
    let speed = 0;
    if (this.raking && this.onSand) {
      // The head is pulled along behind the cursor like a real rake
      const vx = p.x - this.head.x, vz = p.z - this.head.z;
      const dist = Math.hypot(vx, vz);
      if (dist > RAKE_LEAD) {
        const nx = this.head.x + (vx / dist) * (dist - RAKE_LEAD);
        const nz = this.head.z + (vz / dist) * (dist - RAKE_LEAD);
        const nh = Math.atan2(vx, vz);
        const move = Math.hypot(nx - this.head.x, nz - this.head.z);
        const turn = Math.abs(Math.atan2(Math.sin(nh - this.heading), Math.cos(nh - this.heading)));
        this.beforeChange('Stroke undone');
        const steps = Math.max(1, Math.ceil(Math.max(move / 0.04, turn / 0.05)));
        let ax = this.head.x, az = this.head.z, ah = this.heading;
        for (let k = 1; k <= steps; k++) {
          const t = k / steps;
          const bx = this.head.x + (nx - this.head.x) * t, bz = this.head.z + (nz - this.head.z) * t;
          const bh = angleLerp(this.heading, nh, t);
          this.sand.rakeMove(ax, az, ah, bx, bz, bh, this.size);
          ax = bx; az = bz; ah = bh;
        }
        this.head.set(nx, 0, nz);
        this.heading = nh;
        speed = move / dt;
      }
    } else {
      // Not raking: the rake hovers just behind the cursor, ready to go
      this.head.set(p.x - dirX * RAKE_LEAD, 0, p.z - dirZ * RAKE_LEAD);
    }
    this.audio.setRake(this.raking ? Math.min(1, speed / 4) : 0);

    const rake = this.models.rake;
    rake.visible = this.onSand;
    const gy = this.sand.heightAt(this.head.x, this.head.z);
    rake.position.set(this.head.x, gy + (this.raking ? -0.025 : 0.1), this.head.z);
    rake.rotation.y = this.heading;
  }

  // ---------- Level board ----------
  updateLevel(dt) {
    const b = this.board;
    const p = this.point;
    const width = this.size * 1.3;
    let speed = 0;
    if (b.active && this.onSand) {
      const vx = p.x - b.head.x, vz = p.z - b.head.z;
      const dist = Math.hypot(vx, vz);
      if (dist > RAKE_LEAD) {
        const nx = b.head.x + (vx / dist) * (dist - RAKE_LEAD);
        const nz = b.head.z + (vz / dist) * (dist - RAKE_LEAD);
        // The board is the same front and back, so it never needs to spin round:
        // pick whichever facing is closest to how it's already facing.
        let nh = Math.atan2(vx, vz);
        const diff = Math.atan2(Math.sin(nh - b.heading), Math.cos(nh - b.heading));
        if (Math.abs(diff) > Math.PI / 2) nh += Math.PI;
        const move = Math.hypot(nx - b.head.x, nz - b.head.z);
        // turn gradually with distance travelled (no sudden snaps)
        nh = angleLerp(b.heading, nh, Math.min(1, move * 3));
        this.beforeChange('Stroke undone');
        const steps = Math.max(1, Math.ceil(move / 0.025));
        let ax = b.head.x, az = b.head.z, ah = b.heading;
        for (let k = 1; k <= steps; k++) {
          const t = k / steps;
          const bx = b.head.x + (nx - b.head.x) * t, bz = b.head.z + (nz - b.head.z) * t;
          const bh = angleLerp(b.heading, nh, t);
          const h = this.sand.levelMove(ax, az, ah, bx, bz, bh, width);
          if (h !== null) b.level = h;
          ax = bx; az = bz; ah = bh;
        }
        b.head.set(nx, 0, nz);
        b.heading = nh;
        speed = move / dt;
      }
    } else {
      b.head.set(p.x - Math.sin(b.heading) * RAKE_LEAD, 0, p.z - Math.cos(b.heading) * RAKE_LEAD);
    }
    this.audio.setPour(b.active ? Math.min(0.8, speed / 4) : 0);
    const m = this.models.level;
    m.visible = this.onSand;
    const targetY = b.active ? b.level + 0.005 : this.sand.heightAt(b.head.x, b.head.z) + 0.1;
    b.y = b.y === undefined ? targetY : b.y + (targetY - b.y) * Math.min(1, dt * 12);
    m.position.set(b.head.x, b.y, b.head.z);
    m.rotation.y = b.heading;
  }

  // ---------- Ring rake (ripples) ----------
  updateRipples(dt) {
    for (const rp of this.ripples) {
      const prev = rp.r;
      rp.r = Math.min(rp.max, rp.r + 1.6 * dt);
      rp.angle += dt * 9;
      this.sand.ring(rp.cx, rp.cz, rp.r0, prev, rp.r + 0.001, rp.max);
    }
    const active = this.ripples[this.ripples.length - 1];
    this.ripples = this.ripples.filter((rp) => rp.r < rp.max);
    if (active && active.r < active.max) this.audio.setRake(0.5);
    else if (this.tool === 'ripple') this.audio.setRake(0);

    const m = this.models.ripple;
    const { arm, tip } = m.userData;
    m.visible = this.tool === 'ripple' && (this.onSand || !!active);
    if (!m.visible) return;
    let cx, cz, r, angle, lift;
    if (active) {
      ({ cx, cz, r, angle } = active);
      r = Math.max(r, 0.15);
      lift = 0;
    } else {
      cx = this.point.x; cz = this.point.z; r = 0.5; angle = this.time * 0.8; lift = 0.08;
    }
    const gy = this.sand.heightAt(cx, cz);
    m.position.set(cx, gy + lift, cz);
    arm.scale.x = r;
    arm.rotation.y = -angle;
    const tx = Math.cos(angle) * r, tz = Math.sin(angle) * r;
    tip.position.set(tx, this.sand.heightAt(cx + tx, cz + tz) - gy, tz);
    tip.rotation.y = -angle;
  }

  // ---------- Pile (bucket) ----------
  updateBucket(dt) {
    const m = this.models.pile;
    const p = this.point;
    m.visible = this.tool === 'pile' && this.onSand;
    const pouring = this.tool === 'pile' && this.down && this.onSand;
    this.bucketTilt += ((pouring ? 1.95 : 0) - this.bucketTilt) * Math.min(1, dt * 6);
    if (!m.visible) return;
    m.rotation.set(this.bucketTilt, this.cameraYaw() + Math.PI / 2, 0, 'YXZ');
    m.updateMatrix();
    const lipOffset = m.userData.lip.clone().applyEuler(m.rotation);
    const hover = 0.75 + Math.sin(this.time * 2) * 0.03;
    m.position.set(p.x - lipOffset.x, p.y + hover - lipOffset.y, p.z - lipOffset.z);

    const flow = Math.max(0, (this.bucketTilt - 1.1) / 0.85); // 0..1 once tipped over enough
    if (pouring && flow > 0) {
      const r = this.brushRadius();
      this.beforeChange('Sand back');
      this.sand.pile(p.x, p.z, r, 0.45 * dt * flow);
      this.sand.slump(p.x, p.z, r * 1.6);
      this.dust.pour(p.x, p.y + hover, p.z, Math.ceil(dt * 260 * flow), 0.06 + r * 0.04);
      if (Math.random() < dt * 8) this.dust.puff(p.x, p.y + 0.02, p.z, 3, 0.4, 0.1);
    }
    this.audio.setPour(pouring ? flow : 0);
  }

  // ---------- Dig (shovel) ----------
  updateShovel(dt) {
    const m = this.models.dig;
    const p = this.point;
    m.visible = this.tool === 'dig' && this.onSand;
    if (!m.visible) return;
    const yaw = this.cameraYaw();
    const sideX = Math.cos(yaw), sideZ = -Math.sin(yaw); // to the right of the camera view
    let y = 0.06, tilt = 0.5, roll = 0;
    if (this.down) {
      this.digPhase = (this.digPhase + dt * 1.5) % 1;
      const ph = this.digPhase;
      if (ph < 0.3) {
        // plunge into the sand
        const t = ph / 0.3;
        y = 0.25 - t * 0.33;
        tilt = 0.35 + t * 0.25;
        this.beforeChange('Sand back');
        this.sand.dig(p.x, p.z, this.brushRadius(), (0.6 * dt) / 0.3);
        this.sand.slump(p.x, p.z, this.brushRadius() * 1.6);
        this.flung = false;
        this.audio.setPour(0.7);
      } else if (ph < 0.55) {
        // lift a scoop of sand
        const t = (ph - 0.3) / 0.25;
        y = -0.08 + t * 0.6;
        tilt = 0.6 - t * 0.9;
        this.audio.setPour(0);
      } else if (ph < 0.72) {
        // fling it to the side
        const t = (ph - 0.55) / 0.17;
        y = 0.52;
        tilt = -0.3;
        roll = -t * 1.4;
        if (!this.flung && t > 0.4) {
          this.flung = true;
          const bx = p.x + sideX * 0.1, bz = p.z + sideZ * 0.1;
          this.dust.spray(bx, p.y + 0.6, bz, 70, 0.7, 0.05, sideX, sideZ);
        }
      } else {
        const t = (ph - 0.72) / 0.28;
        y = 0.52 - t * 0.27;
        tilt = -0.3 + t * 0.65;
        roll = -1.4 + t * 1.4;
      }
    } else {
      this.audio.setPour(0);
      y = 0.08 + Math.sin(this.time * 2) * 0.02;
    }
    m.position.set(p.x, p.y + y, p.z);
    m.rotation.set(tilt, yaw + Math.PI, roll, 'YXZ');
  }

  update(dt) {
    this.time += dt;
    this.hasPoint = this.pick();
    this.onSand = this.hasPoint && Math.abs(this.point.x) < HW && Math.abs(this.point.z) < HD;

    this.models.rake.visible = false;
    this.models.level.visible = false;
    if (this.tool === 'rake') this.updateRake(dt);
    if (this.tool === 'level') this.updateLevel(dt);
    this.updateRipples(dt);
    this.updateBucket(dt);
    this.updateShovel(dt);

    // Stones
    if (this.tool === 'stone') {
      if (this.stones.held && this.hasPoint) this.stones.moveHeld(this.point);
      this.dom.style.cursor = this.stones.held ? 'grabbing' : this.hoveredStone() ? 'grab' : 'default';
    } else {
      this.dom.style.cursor = this.onSand ? 'none' : 'default';
    }

    // A faint ring shows the brush size for sand tools
    const r = this.brushRadius();
    const ringR = { pile: r, dig: r }[this.tool] || 0;
    this.cursor.visible = ringR > 0 && this.onSand;
    if (this.cursor.visible) {
      this.cursor.position.set(this.point.x, this.point.y + 0.03, this.point.z);
      this.cursor.scale.setScalar(ringR);
    }
  }
}
