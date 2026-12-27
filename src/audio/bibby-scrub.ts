import type { BibbyEventMap, BibbyNode } from "bibby";
import { type ClockAnchor, heardContextTime } from "@/audio/bibby-clock";
import { SCRUB_FOLLOW } from "@/audio/bibby-deck";
import { sharedAudioContext } from "@/audio/shared-audio-context";

// -- Constants -----------------------------------------------------------------

// Past this long without a report, the heard position stops being carried on
const MAX_HEARD_EXTRAPOLATION_S = 0.2;

// -- Scrub ---------------------------------------------------------------------

// A scrub on a deck: the moves sent to the engine, and where the engine's reports say its sound is.
class BibbyScrub {
  #active = false;
  // A report that has handled the last move and is not scrubbing says the engine let go
  #sent = 0;
  // Reports that have not handled the scrub's first move are about where the engine was before it
  #startSent = 0;
  // The last two reports' heard positions: one report's speed is one audio block's, which swings as the follower
  // chases each pixel step, so the speed is taken between the two
  #heard: ClockAnchor | null = null;
  #before: ClockAnchor | null = null;

  get active(): boolean {
    return this.#active;
  }

  // Follow the pointer at `frames`, sent `at` on the performance.now() clock, letting go after `holdSeconds` still
  move(node: BibbyNode, frames: number, slackFrames: number, holdSeconds: number, at?: number): void {
    if (!this.#active) {
      this.#heard = null;
      this.#before = null;
      // The settings below and then the scrub: a report that has handled both is about this scrub
      this.#startSent = node.sent + 2;
    }
    this.#active = true;
    node.set({ ...SCRUB_FOLLOW, scrubHold: holdSeconds, pitchLock: true });
    node.scrub(frames, slackFrames, at);
    this.#sent = node.sent;
  }

  stop(): void {
    this.#active = false;
  }

  // Takes in a state report. True when it says the engine let go of the scrub.
  report(report: BibbyEventMap["state"], rate: number): boolean {
    if (!this.#active) return false;
    if (!report.scrubbing) return report.handled >= this.#sent;
    if (report.handled < this.#startSent) return false;
    this.#before = this.#heard;
    this.#heard = { position: (report.position + report.drift) / rate, contextTime: report.time, advancing: true };
    return false;
  }

  // The song time being heard: the engine's position plus how far its vocoder runs from it, carried on at the speed
  // between the last two reports. Null when not scrubbing or before the engine has reported on the scrub.
  heardTime(duration: number): number | null {
    const heard = this.#heard;
    if (!this.#active || !heard) return null;
    if (sharedAudioContext().state !== "running") return heard.position;
    const before = this.#before;
    const span = before ? heard.contextTime - before.contextTime : 0;
    const speed = before && span > 0 ? (heard.position - before.position) / span : 0;
    const ahead = Math.min(heardContextTime() - heard.contextTime, MAX_HEARD_EXTRAPOLATION_S);
    return Math.min(duration, Math.max(0, heard.position + ahead * speed));
  }
}

// -- Exports -------------------------------------------------------------------

export { BibbyScrub };
