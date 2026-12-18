/**
 * One-step undo. Just before something changes the garden (a rake stroke, moving a
 * stone, re-raking...) the whole garden is copied once; undo puts that copy back.
 * Only the latest copy is kept (about 3 MB), so it stays light on phones.
 */
export class Undo {
  constructor({ sand, stones, dust }) {
    Object.assign(this, { sand, stones, dust });
    this.base = new Float32Array(sand.base.length);
    this.detail = new Float32Array(sand.detail.length);
    this.snap = null;
    this.onChange = () => {};
  }

  get ready() {
    return !!this.snap;
  }

  /** Remember the garden as it is right now. `ripples` = rings still being drawn. */
  remember(label, ripples = []) {
    this.base.set(this.sand.base);
    this.detail.set(this.sand.detail);
    this.snap = { label, stones: this.stones.snapshot(), ripples: ripples.map((r) => ({ ...r })) };
    this.onChange();
  }

  /** Put the remembered garden back. Returns what was undone, or null if there was nothing. */
  restore() {
    const snap = this.snap;
    if (!snap) return null;
    this.snap = null;
    this.dust.clear(); // grains still in the air would land on the restored sand
    this.sand.restore(this.base, this.detail);
    this.stones.restore(snap.stones);
    this.onChange();
    return snap;
  }
}
