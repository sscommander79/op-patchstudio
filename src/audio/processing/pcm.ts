/** Plain planar audio. AudioBuffer does not exist in workers and must never be transferred to one. */
export interface PcmAudio {
  sampleRate: number;
  channels: Float32Array[];
}

/**
 * Copy live audio for a job. Kernels own and may overwrite their input, and the worker client
 * transfers it, so neither may ever see a project buffer: Undo shares those.
 */
export function copyPcm(buffer: AudioBuffer): PcmAudio {
  return {
    sampleRate: buffer.sampleRate,
    channels: Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
      buffer.getChannelData(channel).slice(),
    ),
  };
}

export function toAudioBuffer({ sampleRate, channels }: PcmAudio): AudioBuffer {
  const buffer = new AudioBuffer({
    numberOfChannels: channels.length,
    length: channels[0].length,
    sampleRate,
  });
  channels.forEach((data, channel) => buffer.copyToChannel(data, channel));
  return buffer;
}
