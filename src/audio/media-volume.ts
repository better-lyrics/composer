import { MediaEvents } from "@/audio/media-events";

// -- Volume --------------------------------------------------------------------

abstract class MediaVolume extends MediaEvents {
  #volume = 1;
  #muted = false;

  protected abstract applyGain(): void;

  protected get outputGain(): number {
    return this.#muted ? 0 : this.#volume;
  }

  get volume(): number {
    return this.#volume;
  }

  set volume(volume: number) {
    this.#volume = Math.max(0, Math.min(1, volume));
    this.applyGain();
    this.emit("volumechange");
  }

  get muted(): boolean {
    return this.#muted;
  }

  set muted(muted: boolean) {
    this.#muted = muted;
    this.applyGain();
    this.emit("volumechange");
  }
}

// -- Exports -------------------------------------------------------------------

export { MediaVolume };
