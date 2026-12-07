/**
 * Mouse aiming and shot charging.
 *
 * Free move aims, left press locks the line, pulling the mouse back charges,
 * release fires. Charging is always cancelled (never left hanging) when the
 * pointer leaves the table, the window loses focus, or the button is released
 * outside the canvas.
 */

export class AimController {
  constructor({ canvas, renderer, getSession, onInteract }) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.getSession = getSession;
    this.onInteract = onInteract ?? (() => {});
    this.charging = false;
    this.bound = false;

    this.handleMove = this.handleMove.bind(this);
    this.handleDown = this.handleDown.bind(this);
    this.handleUp = this.handleUp.bind(this);
    this.handleLeave = this.handleLeave.bind(this);
    this.handleBlur = this.handleBlur.bind(this);
    this.handleContextMenu = this.handleContextMenu.bind(this);
  }

  attach() {
    if (this.bound) return;
    this.canvas.addEventListener('mousemove', this.handleMove);
    this.canvas.addEventListener('mousedown', this.handleDown);
    this.canvas.addEventListener('mouseleave', this.handleLeave);
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('mouseup', this.handleUp);
    window.addEventListener('blur', this.handleBlur);
    this.bound = true;
  }

  detach() {
    if (!this.bound) return;
    this.canvas.removeEventListener('mousemove', this.handleMove);
    this.canvas.removeEventListener('mousedown', this.handleDown);
    this.canvas.removeEventListener('mouseleave', this.handleLeave);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('mouseup', this.handleUp);
    window.removeEventListener('blur', this.handleBlur);
    this.bound = false;
  }

  worldPoint(event) {
    return this.renderer.toWorld(event.clientX, event.clientY);
  }

  handleMove(event) {
    const session = this.getSession();
    if (!session || !session.isPlaying) return;
    const point = this.worldPoint(event);
    if (this.charging) session.updateCharge(point);
    else session.setAim(point);
  }

  handleDown(event) {
    if (event.button !== 0) return;
    const session = this.getSession();
    if (!session || !session.isPlaying) return;
    this.onInteract();

    if (session.state !== 'aiming') return;
    const point = this.worldPoint(event);
    session.setAim(point);
    if (session.beginCharge(point)) {
      this.charging = true;
      event.preventDefault();
    }
  }

  handleUp(event) {
    if (!this.charging) return;
    if (event && event.button !== undefined && event.button !== 0) return;
    this.charging = false;
    const session = this.getSession();
    if (!session) return;
    if (session.state === 'charging') session.releaseCharge();
  }

  handleLeave() {
    if (!this.charging) return;
    this.charging = false;
    const session = this.getSession();
    if (session && session.state === 'charging') session.cancelCharge();
  }

  handleBlur() {
    if (!this.charging) return;
    this.charging = false;
    const session = this.getSession();
    if (session && session.state === 'charging') session.cancelCharge();
  }

  handleContextMenu(event) {
    event.preventDefault();
  }

  /** Called when the game leaves the table screen. */
  reset() {
    this.charging = false;
  }
}
