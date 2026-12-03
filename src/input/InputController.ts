import type { GameManager } from '../core/GameManager';
import type { Renderer } from '../render/Renderer';

/**
 * Translates pointer events (multi-touch, mouse, pen) into board coordinates
 * and forwards them to the GameManager. Each finger can hold one puck, so
 * both players can shoot at the same time on one phone.
 */
export class InputController {
  private active = new Set<number>();

  constructor(private el: HTMLElement, private renderer: Renderer, private game: GameManager, private onFirstTouch: () => void) {
    el.addEventListener('pointerdown', this.down, { passive: false });
    el.addEventListener('pointermove', this.move, { passive: false });
    el.addEventListener('pointerup', this.up);
    el.addEventListener('pointercancel', this.cancel);
    el.addEventListener('lostpointercapture', this.cancel);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private world(e: PointerEvent) {
    const r = this.el.getBoundingClientRect();
    return this.renderer.toWorld(e.clientX - r.left, e.clientY - r.top);
  }

  private down = (e: PointerEvent) => {
    e.preventDefault();
    this.onFirstTouch();
    if (this.game.pointerDown(e.pointerId, this.world(e))) {
      this.active.add(e.pointerId);
      try {
        this.el.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }
  };

  private move = (e: PointerEvent) => {
    if (!this.active.has(e.pointerId)) return;
    e.preventDefault();
    // use coalesced events for smooth band stretching on fast drags
    const evs = e.getCoalescedEvents?.() ?? [];
    const last = evs.length ? evs[evs.length - 1] : e;
    this.game.pointerMove(e.pointerId, this.world(last));
  };

  private up = (e: PointerEvent) => {
    if (!this.active.delete(e.pointerId)) return;
    this.game.pointerMove(e.pointerId, this.world(e));
    this.game.pointerUp(e.pointerId);
  };

  private cancel = (e: PointerEvent) => {
    if (!this.active.delete(e.pointerId)) return;
    this.game.cancelPointer(e.pointerId);
  };

  releaseAll() {
    for (const id of this.active) this.game.cancelPointer(id);
    this.active.clear();
  }
}
