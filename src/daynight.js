import * as THREE from 'three';
import { smoothstep } from './util.js';

/**
 * Day and night. The clock runs from 0 to 24 (hours). The sun rises behind the
 * garden on the right, crosses high over the back of the garden and sets on the
 * left; at night the moon takes the same path. Everything else (sky, light, haze,
 * lanterns, fireflies, sounds) follows from where the sun is.
 */
const SUNRISE = 5.5, SUNSET = 19.5;
const KEY = 'zen-garden-time-v1';
const RAD = Math.PI / 180;

/** Height of the sun above the horizon and its compass direction, in degrees. */
function sunAt(h) {
  h = ((h % 24) + 24) % 24;
  let elev;
  if (h >= SUNRISE && h <= SUNSET) elev = 58 * Math.sin((Math.PI * (h - SUNRISE)) / (SUNSET - SUNRISE));
  else {
    const n = h > SUNSET ? h - SUNSET : h + 24 - SUNSET;
    elev = -40 * Math.sin((Math.PI * n) / (24 - (SUNSET - SUNRISE)));
  }
  return { elev, az: 180 + (h - 12.5) * 10.9 };
}
const toDir = (o) => new THREE.Vector3().setFromSphericalCoords(1, (90 - o.elev) * RAD, o.az * RAD);

/** Everything the scene needs to know about this moment of the day. */
export function skyState(hour) {
  const s = sunAt(hour);
  const m = sunAt(hour - 12); // the moon follows the sun's path, half a day behind
  m.elev *= 0.75;
  return {
    hour,
    sunElev: s.elev,
    moonElev: m.elev,
    sunDir: toDir(s),
    moonDir: toDir(m),
    light: smoothstep(-8, 14, s.elev), // how bright the sky is
    night: 1 - smoothstep(-11, -3, s.elev), // full night once the sun is well down
    twilight: smoothstep(-11, -1, s.elev) * (1 - smoothstep(2, 12, s.elev)), // glow around sunrise and sunset
    noon: smoothstep(26, 50, s.elev), // clear midday sky
  };
}

/** A friendly name for the time of day. */
export function timeName(h) {
  if (h < 4.5 || h >= 21) return 'Night';
  if (h < 6.5) return 'Dawn';
  if (h < 10) return 'Morning';
  if (h < 15) return 'Midday';
  if (h < 17) return 'Afternoon';
  if (h < 19.3) return 'Golden hour';
  return 'Dusk';
}

export class DayNight {
  /**
   * env: the environment (has setTime). fx: renderer, bloom pass and colour-grade
   * pass, so the "camera" can adapt to the dark. audio: birds by day, crickets
   * and frogs at night.
   */
  constructor({ env, renderer, bloom, grade, audio }) {
    Object.assign(this, { env, renderer, bloom, grade, audio });
    this.hour = 17.6; // golden hour
    this.flowing = true;
    this.hoursPerSecond = 1 / 75; // a whole day passes in 30 minutes
    this.listeners = [];
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (saved && Number.isFinite(saved.hour)) {
        this.hour = saved.hour;
        this.flowing = saved.flowing !== false;
      }
    } catch {
      /* no saved time yet */
    }
    this.saveTimer = 0;
    this.apply();
  }

  set(hour) {
    this.hour = ((hour % 24) + 24) % 24;
    this.apply();
  }

  setFlowing(on) {
    this.flowing = on;
    this.save();
    this.apply();
  }

  /** Called when the time changes (for the clock in the corner). */
  onChange(fn) {
    this.listeners.push(fn);
    fn(this);
  }

  save() {
    localStorage.setItem(KEY, JSON.stringify({ hour: this.hour, flowing: this.flowing }));
  }

  apply() {
    const st = (this.state = skyState(this.hour));
    this.env.setTime(st);
    // a little more exposure at night (like eyes adjusting), cooler colours, softly glowing lights
    this.renderer.toneMappingExposure = 0.95 + 0.3 * st.night + 0.1 * st.twilight;
    this.bloom.strength = 0.14 + 0.32 * st.night;
    this.grade.uniforms.uNight.value = st.night;
    if (this.audio) this.audio.setNight(st.night);
    for (const fn of this.listeners) fn(this);
  }

  update(dt) {
    if (!this.flowing) return;
    this.hour = (this.hour + dt * this.hoursPerSecond) % 24;
    this.apply();
    this.saveTimer += dt;
    if (this.saveTimer > 5) {
      this.saveTimer = 0;
      this.save();
    }
  }
}
