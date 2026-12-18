import * as THREE from 'three';

/**
 * Sand particles: puffs of dust, sand thrown by impacts and the shovel,
 * and the stream from the bucket. Thrown grains that land leave a tiny lump.
 */
export class Dust {
  constructor(scene, groundAt, onLand, max = 2500) {
    this.groundAt = groundAt;
    this.onLand = onLand;
    this.max = max;
    this.next = 0;
    this.pos = new Float32Array(max * 3).fill(-10);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.lands = new Uint8Array(max); // 1 = leaves sand where it lands
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: 0xeadbbd, size: 0.04, transparent: true, opacity: 0.95, depthWrite: false })
    );
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  spawn(x, y, z, vx, vy, vz, life, lands = 0) {
    const i = this.next++ % this.max;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = life;
    this.lands[i] = lands;
  }

  /** Light dust that just floats up and settles. */
  puff(x, y, z, count = 30, power = 1, radius = 0.5) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = radius * (0.8 + Math.random() * 0.4);
      const sp = (0.4 + Math.random()) * power;
      this.spawn(x + Math.cos(a) * r, y, z + Math.sin(a) * r, Math.cos(a) * sp, (0.5 + Math.random() * 1.2) * power, Math.sin(a) * sp, 1);
    }
  }

  /** Real sand thrown outwards (more in the direction of travel); lands as little lumps. */
  spray(x, y, z, count, power, radius, dirX = 0, dirZ = 0) {
    for (let k = 0; k < count; k++) {
      let a = Math.random() * Math.PI * 2;
      if ((dirX || dirZ) && Math.random() < 0.6) a = Math.atan2(dirZ, dirX) + (Math.random() - 0.5) * 1.6;
      const r = radius * (0.85 + Math.random() * 0.3);
      const sp = (0.6 + Math.random() * 1.6) * power;
      this.spawn(x + Math.cos(a) * r, y, z + Math.sin(a) * r, Math.cos(a) * sp, (1 + Math.random() * 2.2) * power, Math.sin(a) * sp, 3, 1);
    }
  }

  /** A stream of sand falling from a point (the bucket's lip). */
  pour(x, y, z, count, spread = 0.05) {
    for (let k = 0; k < count; k++) {
      this.spawn(x + (Math.random() - 0.5) * spread, y, z + (Math.random() - 0.5) * spread, (Math.random() - 0.5) * 0.3, -0.5 - Math.random(), (Math.random() - 0.5) * 0.3, 3);
    }
  }

  /** Remove everything that's in the air. */
  clear() {
    this.life.fill(0);
    this.pos.fill(-10);
  }

  update(dt) {
    const damp = Math.exp(-0.6 * dt);
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      const o = i * 3;
      this.vel[o + 1] -= (this.lands[i] ? 9.8 : 4) * dt;
      this.vel[o] *= damp;
      this.vel[o + 2] *= damp;
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] += this.vel[o + 1] * dt;
      this.pos[o + 2] += this.vel[o + 2] * dt;
      this.life[i] -= dt;
      const hit = this.vel[o + 1] < 0 && this.pos[o + 1] < this.groundAt(this.pos[o], this.pos[o + 2]);
      if (this.life[i] <= 0 || hit) {
        if (hit && this.lands[i]) this.onLand(this.pos[o], this.pos[o + 2]);
        this.life[i] = 0;
        this.pos[o + 1] = -10;
      }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
