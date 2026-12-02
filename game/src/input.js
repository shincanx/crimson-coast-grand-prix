// Input: keyboard (arrows/WASD drive, Space boost, R restart, P pause,
// M mute, Enter start) and mouse clicks on canvas buttons.
export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.mouseX = 0;
    this.mouseY = 0;
    this.clicked = null; // { x, y } of the latest click, consumed by the game
    this.muted = false;
    this.onKey = null; // (code) => void, set by the game for one-shot keys

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat) {
        this.keys.add(e.code);
        if (this.onKey) this.onKey(e.code);
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('pointerdown', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.mouseX = (e.clientX - rect.left) * (canvas.width / rect.width);
      this.mouseY = (e.clientY - rect.top) * (canvas.height / rect.height);
      this.clicked = { x: this.mouseX, y: this.mouseY };
    });
  }

  get down() {
    return this.keys.has('ArrowDown') || this.keys.has('KeyS');
  }

  get up() {
    return this.keys.has('ArrowUp') || this.keys.has('KeyW');
  }

  get left() {
    return this.keys.has('ArrowLeft') || this.keys.has('KeyA');
  }

  get right() {
    return this.keys.has('ArrowRight') || this.keys.has('KeyD');
  }

  get boostKey() {
    return this.keys.has('Space');
  }

  // Driving input for one tick, in the shape Car.update expects.
  driveInput() {
    const steer = (this.left ? -1 : 0) + (this.right ? 1 : 0);
    return {
      steer,
      throttle: this.up ? 1 : 0,
      brake: this.down,
      boost: this.boostKey,
    };
  }

  consumeClick() {
    const c = this.clicked;
    this.clicked = null;
    return c;
  }
}
