// -- Types ---------------------------------------------------------------------

type Speaker = "left" | "right" | "centre" | "bass" | "surroundLeft" | "surroundRight";

// -- Constants -----------------------------------------------------------------

const SHARED = Math.SQRT1_2;
const GAINS: Record<Speaker, readonly [left: number, right: number]> = {
  left: [1, 0],
  right: [0, 1],
  centre: [SHARED, SHARED],
  bass: [0, 0],
  surroundLeft: [SHARED, 0],
  surroundRight: [0, SHARED],
};
const LAYOUTS: Record<number, readonly Speaker[]> = {
  3: ["left", "right", "centre"],
  4: ["left", "right", "surroundLeft", "surroundRight"],
  5: ["left", "right", "centre", "surroundLeft", "surroundRight"],
  6: ["left", "right", "centre", "bass", "surroundLeft", "surroundRight"],
  7: ["left", "right", "centre", "bass", "centre", "surroundLeft", "surroundRight"],
};

// -- Functions -----------------------------------------------------------------

function speakerAt(index: number, channelCount: number): Speaker {
  const layout = LAYOUTS[channelCount] ?? LAYOUTS[6];
  return layout[index] ?? (index % 2 === 0 ? "surroundLeft" : "surroundRight");
}

// Bibby plays only the first two channels, and a 5.1 mix has its vocals in the third.
function stereoChannels(channels: Float32Array[]): Float32Array[] {
  if (channels.length <= 2) return channels;
  const mixed = [new Float32Array(channels[0].length), new Float32Array(channels[0].length)];
  channels.forEach((channel, index) => {
    const gains = GAINS[speakerAt(index, channels.length)];
    mixed.forEach((side, sideIndex) => {
      const gain = gains[sideIndex];
      if (gain === 0) return;
      for (let frame = 0; frame < side.length; frame++) side[frame] += channel[frame] * gain;
    });
  });
  return mixed;
}

// -- Exports -------------------------------------------------------------------

export { stereoChannels };
