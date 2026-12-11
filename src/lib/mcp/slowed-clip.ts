import stretchWorkletUrl from "signalsmith-stretch?url";

// A clip played slower without dropping its pitch, as the player's rate control
// does, rendered off screen through the scrubber's time-stretch.

// -- Functions ----------------------------------------------------------------

async function slowedClip(samples: Float32Array, sampleRate: number, rate: number): Promise<Float32Array> {
  if (rate === 1) return samples;
  const length = Math.ceil(samples.length / rate);
  const context = new OfflineAudioContext(1, length, sampleRate);
  const { default: SignalsmithStretch } = await import("signalsmith-stretch");
  SignalsmithStretch.moduleUrl = stretchWorkletUrl;
  const node = await SignalsmithStretch(context);
  await node.addBuffers([samples.slice()]);
  await node.schedule({ outputTime: 0, input: 0, rate, active: true });
  node.connect(context.destination);
  const rendered = await context.startRendering();
  return rendered.getChannelData(0).slice();
}

// -- Exports ------------------------------------------------------------------

export { slowedClip };
