import { countPcm24Hazards } from './pcmQuantisation';

/** Preserve gain staging: copy only hazardous buffers, zero non-finite values, never clamp. */
export function sanitiseAudioBuffer(buffer: AudioBuffer): AudioBuffer {
  let sanitisedSamples = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++)
    sanitisedSamples += countPcm24Hazards(buffer.getChannelData(ch)).sanitisedSamples;
  if (!sanitisedSamples) return buffer;
  const clean = new AudioBuffer({
    numberOfChannels: buffer.numberOfChannels,
    length: buffer.length,
    sampleRate: buffer.sampleRate,
  });
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const input = buffer.getChannelData(ch),
      output = clean.getChannelData(ch);
    for (let i = 0; i < input.length; i++) output[i] = Number.isFinite(input[i]) ? input[i] : 0;
  }
  return clean;
}
