// -- Constants -----------------------------------------------------------------

// Browsers fire timeupdate about four times a second while playing
const TIMEUPDATE_MS = 250;

// -- Events --------------------------------------------------------------------

// Media element events for a player that is not an element: each arrives as a task, after the call that caused it
// returns, and none after `closeEvents`.
class MediaEvents extends EventTarget {
  #closed = false;
  #lastTimeUpdate = 0;

  protected get eventsClosed(): boolean {
    return this.#closed;
  }

  protected closeEvents(): void {
    this.#closed = true;
  }

  // A task each, as an element queues them: handlers that undo each other's store writes (a loop's ended after the
  // pause) need a render in between, or React sees no change and the song stays paused.
  protected emit(type: string): void {
    setTimeout(() => {
      if (!this.#closed) this.dispatchEvent(new Event(type));
    }, 0);
  }

  protected timeUpdate(force: boolean): void {
    const now = performance.now();
    if (!force && now - this.#lastTimeUpdate < TIMEUPDATE_MS) return;
    this.#lastTimeUpdate = now;
    this.emit("timeupdate");
  }
}

// -- Exports -------------------------------------------------------------------

export { MediaEvents };
