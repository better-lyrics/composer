import type { BibbyEventMap } from "bibby";
import { type ClockAnchor, heardContextTime, heardPosition, resumeContext } from "@/audio/bibby-clock";
import { type BibbyDeck, claimDeck, releaseDeckTrack } from "@/audio/bibby-deck";
import { BibbyScrub } from "@/audio/bibby-scrub";
import { type PreparedTrack, prepareTrack } from "@/audio/bibby-track";
import { MediaVolume } from "@/audio/media-volume";
import type { PlaybackMedia } from "@/audio/playback-media";

// -- Types ---------------------------------------------------------------------

type LoadedTrack = Pick<PreparedTrack, "rate" | "duration">;

// -- Constants -----------------------------------------------------------------

const LOG_PREFIX = "[BibbyMedia]";

// -- Media ---------------------------------------------------------------------

// The song played through Bibby, shaped like the media element the app was written against. Scrubbing runs on the
// same engine, so the playhead and the scrub preview are one stream. Scrubs keep pitch; `preservesPitch` is playback's.
class BibbyMedia extends MediaVolume implements PlaybackMedia {
  #src = "";
  #loads = 0;
  #deck: BibbyDeck | null = null;
  #track: LoadedTrack | null = null;
  #ready = false;
  #error: Error | null = null;
  #paused = true;
  #seeking = false;
  #scrub = new BibbyScrub();
  // Reports older than the last seek are about a position the engine has left
  #seekSent = 0;
  // The time shown while not advancing, and the floor of a run: nothing is heard before it starts.
  #time = 0;
  #anchor: ClockAnchor = { position: 0, contextTime: 0, advancing: false };
  #rate = 1;
  #preservesPitch = true;

  get src(): string {
    return this.#src;
  }

  get currentSrc(): string {
    return this.#src;
  }

  get error(): Error | null {
    return this.#error;
  }

  get duration(): number {
    return this.#track?.duration ?? Number.NaN;
  }

  get paused(): boolean {
    return this.#paused;
  }

  get ended(): boolean {
    return this.#paused && this.#track !== null && this.#time >= this.#track.duration;
  }

  get seeking(): boolean {
    return this.#seeking;
  }

  get readyState(): number {
    return this.#ready ? HTMLMediaElement.HAVE_ENOUGH_DATA : HTMLMediaElement.HAVE_NOTHING;
  }

  get currentTime(): number {
    const track = this.#track;
    if (!track || this.#paused || this.#seeking || this.#scrub.active || !this.#anchor.advancing) return this.#time;
    return heardPosition(this.#anchor, this.#rate, this.#time, track.duration);
  }

  set currentTime(value: number) {
    const time = Number.isFinite(value) ? Math.max(0, value) : 0;
    this.#time = this.#track ? Math.min(time, this.#track.duration) : time;
    this.#anchor.advancing = false;
    // The engine seeks when the scrub ends, but the view follows every step
    if (this.#scrub.active) this.emit("seeking");
    else this.#seek();
  }

  get playbackRate(): number {
    return this.#rate;
  }

  set playbackRate(rate: number) {
    if (!(rate > 0) || rate === this.#rate) return;
    const now = this.currentTime;
    this.#rate = rate;
    // Re-anchored here so the time does not jump while the next report is on its way
    this.#time = now;
    if (this.#anchor.advancing) this.#anchor = { ...this.#anchor, position: now, contextTime: heardContextTime() };
    this.#deck?.node.set({ speed: rate });
    this.emit("ratechange");
  }

  get preservesPitch(): boolean {
    return this.#preservesPitch;
  }

  set preservesPitch(preserve: boolean) {
    this.#preservesPitch = preserve;
    if (!this.#scrub.active) this.#deck?.node.set({ pitchLock: preserve });
  }

  play(): Promise<void> {
    resumeContext();
    if (!this.#paused) return Promise.resolve();
    this.endScrub();
    if (this.#track && this.#time >= this.#track.duration) this.currentTime = 0;
    this.#paused = false;
    this.#anchor.advancing = false;
    this.emit("play");
    if (this.#track) this.#deck?.node.play();
    return Promise.resolve();
  }

  pause(): void {
    if (this.#paused) return;
    this.#time = this.currentTime;
    this.#paused = true;
    this.#anchor.advancing = false;
    // The engine has rendered ahead of what was heard; play resumes from what was heard.
    if (this.#track) {
      this.#deck?.node.pause();
      this.#seek(false);
    }
    this.emit("timeupdate");
    this.emit("pause");
  }

  // The song at `url`. `blob` is its bytes when the caller has them, so the decode is shared and priming is cropped
  // exactly as for every other use of the file. A song already playing keeps playing until the new one is ready.
  setSource(url: string, blob?: Blob): void {
    if (url === this.#src || this.eventsClosed) return;
    this.#loads += 1;
    this.#src = url;
    this.#error = null;
    this.emit("loadstart");
    void this.#load(this.#loads, url, blob ?? null);
  }

  // Follow a scrub to `time`, where the pointer was `at` (a pointer event's timeStamp), let go after `holdSeconds` with
  // no move (0: only on endScrub). Only a paused song scrubs: a playing one moves by seeking.
  scrub(time: number, slackSeconds: number, holdSeconds: number, at?: number): void {
    const deck = this.#deck;
    const track = this.#track;
    if (!deck || !track || !this.#paused) return;
    resumeContext();
    this.#time = Math.max(0, Math.min(time, track.duration));
    this.#scrub.move(deck.node, this.#time * track.rate, slackSeconds * track.rate, holdSeconds, at);
  }

  // While scrubbing, the song time being heard. Null when not scrubbing or before the engine has reported on the scrub.
  heardScrubTime(): number | null {
    return this.#track ? this.#scrub.heardTime(this.#track.duration) : null;
  }

  endScrub(): void {
    if (!this.#scrub.active) return;
    this.#deck?.node.scrub(null);
    this.#scrubEnded();
  }

  destroy(): void {
    if (this.eventsClosed) return;
    this.closeEvents();
    this.#loads += 1;
    const deck = this.#deck;
    if (!deck) return;
    deck.node.removeEventListener("state", this.#onState);
    deck.node.removeEventListener("ended", this.#onEnded);
    deck.node.removeEventListener("processorerror", this.#onEngineStopped);
    releaseDeckTrack(deck);
  }

  async #load(load: number, url: string, blob: Blob | null): Promise<void> {
    let prepared: PreparedTrack;
    try {
      prepared = await prepareTrack(url, blob);
    } catch (err) {
      if (load === this.#loads) this.#fail(err);
      return;
    }
    if (load !== this.#loads) return;
    const { deck, channels, rate, duration } = prepared;
    const { node } = deck;
    const time = Math.min(this.currentTime, duration);
    this.#attach(deck);
    claimDeck();
    node.set({ speed: this.#rate, pitchLock: this.#preservesPitch || this.#scrub.active });
    const loaded = node.load(channels, { rate, position: time * rate });
    this.#track = { rate, duration };
    this.#time = time;
    this.#anchor.advancing = false;
    this.#seekSent = node.sent;
    this.applyGain();
    if (!this.#paused) node.play();
    try {
      await loaded;
    } catch (err) {
      if (load === this.#loads) this.#engineFailed(err);
      return;
    }
    if (load !== this.#loads) return;
    this.emit("durationchange");
    if (!this.#ready) this.emit("loadedmetadata");
    this.#ready = true;
    this.emit("canplay");
  }

  // A song that was already loaded stays loaded, so `readyState` tells whether there is still something to play.
  #fail(err: unknown): void {
    console.warn(LOG_PREFIX, "could not load audio", err);
    this.#error = err instanceof Error ? err : new Error(String(err));
    this.emit("error");
  }

  #engineFailed(err: unknown): void {
    this.#time = this.currentTime;
    this.#track = null;
    this.#ready = false;
    this.#fail(err);
  }

  #attach(deck: BibbyDeck): void {
    if (this.#deck === deck) return;
    this.#deck = deck;
    deck.node.addEventListener("state", this.#onState);
    deck.node.addEventListener("ended", this.#onEnded);
    deck.node.addEventListener("processorerror", this.#onEngineStopped);
  }

  #seek(announce = true): void {
    const deck = this.#deck;
    const track = this.#track;
    if (!deck || !track) return;
    deck.node.seek(this.#time * track.rate);
    this.#seekSent = deck.node.sent;
    if (!announce) return;
    this.#seeking = true;
    this.emit("seeking");
  }

  #scrubEnded(): void {
    this.#scrub.stop();
    if (!this.#preservesPitch) this.#deck?.node.set({ pitchLock: false });
    this.#seek();
  }

  protected applyGain(): void {
    const deck = this.#deck;
    if (!deck || this.eventsClosed) return;
    deck.gain.gain.setTargetAtTime(this.outputGain, deck.gain.context.currentTime, 0.005);
  }

  #onEngineStopped = (): void => this.#engineFailed(new Error("The audio engine stopped."));

  #onState = ({ detail: report }: CustomEvent<BibbyEventMap["state"]>): void => {
    const track = this.#track;
    if (!track || report.handled < this.#seekSent) return;
    // timeupdate before seeked, as an element orders them: a seek made on seeked must not meet a stale timeupdate
    if (this.#seeking) {
      this.#seeking = false;
      this.timeUpdate(true);
      this.emit("seeked");
    }
    // The engine lets go of a scrub that has had no move for a while
    if (this.#scrub.report(report, track.rate)) this.#scrubEnded();
    if (this.#scrub.active || this.#seeking) return;
    const advancing = !this.#paused && report.playing;
    if (advancing && !this.#anchor.advancing) this.emit("playing");
    this.#anchor = { position: report.position / track.rate, contextTime: report.time, advancing };
    if (advancing) this.timeUpdate(false);
  };

  #onEnded = ({ detail }: CustomEvent<BibbyEventMap["ended"]>): void => {
    const track = this.#track;
    // A seek to the end ends before its report comes, so the seek is settled here
    if (!track || this.#paused || detail.handled < this.#seekSent) return;
    if (this.#seeking) {
      this.#seeking = false;
      this.emit("seeked");
    }
    this.#time = track.duration;
    this.#paused = true;
    this.#anchor.advancing = false;
    this.emit("timeupdate");
    this.emit("pause");
    this.emit("ended");
  };
}

// -- Exports -------------------------------------------------------------------

export { BibbyMedia };
