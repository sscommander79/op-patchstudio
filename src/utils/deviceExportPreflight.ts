import { isResampledSource, resampledImportNotice } from './sampleRateStatus';
import { exportableMultisampleZones, zoneConflictMessages } from './multisampleZones';
import { midiNoteToString } from './audio';
import { ownFolderStem } from './presetNames';
import { isFloatSource } from './floatSource';
import type { AppState, DrumSample, MultisampleFile } from '../context/AppContext';
import { normalizeSecondRanges } from './loopEditing';
import { exportedAudioBytes } from './audioExport';
import { countPcm24Hazards, type PcmHazards } from './pcmQuantisation';
import { channelRefusals, planAudioConversion } from './exportPlanning';
import { displacedDrumText, drumPadClashes, exportedPad } from './drumPlaces';

export interface DeviceExportPreflight {
  name: string;
  mappedCount: number;
  unassignedCount: number;
  includedCount: number;
  omittedCount: number;
  estimatedBytes: number;
  sizeBasis: string;
  formatSummary: string;
  errors: string[];
  warnings: string[];
}

/** A round number. It is rounded up, so that it never looks smaller than a limit that it is over. */
export const friendlySize = (bytes: number) =>
  `${(Math.ceil((bytes / (1024 * 1024)) * 10) / 10).toLocaleString('en-US')} MB`;

const rateLabel = (rate: number) =>
  rate > 0 ? `${Number((rate / 1000).toFixed(3))} kHz` : 'decoded rate per sample';
const channelLabel = (channels: number) =>
  channels === 1 ? 'mono' : channels === 2 ? 'stereo' : 'decoded channels per sample';

function effectiveFormat(
  sample: (DrumSample | MultisampleFile) & { audioBuffer: AudioBuffer; file: File },
  state: AppState,
  instrument: 'drum' | 'multisample',
) {
  const settings = instrument === 'drum' ? state.drumSettings : state.multisampleSettings;
  const targetRate = settings.sampleRate || 0,
    targetDepth = settings.bitDepth || 0,
    targetChannels = settings.channels || 0;
  const cutAtLoopEnd = instrument === 'multisample' && state.multisampleSettings.cutAtLoopEnd;
  const ranges = normalizeSecondRanges(
    sample.audioBuffer.length,
    sample.audioBuffer.sampleRate,
    { start: sample.inPoint, end: sample.outPoint },
    'loopStart' in sample ? { start: sample.loopStart, end: sample.loopEnd } : undefined,
  );
  const plan = planAudioConversion({
    sourceBuffer: sample.audioBuffer,
    originalSampleRate: sample.originalSampleRate,
    originalBitDepth: sample.originalBitDepth,
    isFloat: isFloatSource(sample),
    audioFormat: settings.audioFormat,
    targetSampleRate: targetRate || (isResampledSource(sample) ? sample.audioBuffer.sampleRate : 0),
    targetBitDepth: targetDepth,
    targetChannels: targetChannels === 1 ? 'mono' : 'keep',
    normalize: settings.normalize,
    cutAtLoopEnd,
    loopEndFrame: ranges.loop.end,
  });
  return {
    rate: plan.sampleRate,
    channels: plan.channels,
    frames: plan.outputFrames,
    depth: plan.bitDepth,
    needsConversion: plan.needsConversion,
  };
}

function describeValues(values: number[], fallback: string, label: (value: number) => string) {
  const unique = [...new Set(values)];
  if (!unique.length) return fallback;
  if (unique.length === 1) return label(unique[0]);
  return `${unique.map(label).join(' / ')} per sample`;
}

function validSample(
  sample: DrumSample | MultisampleFile,
): sample is (DrumSample | MultisampleFile) & { audioBuffer: AudioBuffer; file: File } {
  return Boolean(
    sample.file &&
      sample.audioBuffer &&
      sample.audioBuffer.length > 0 &&
      sample.audioBuffer.numberOfChannels > 0 &&
      Number.isFinite(sample.audioBuffer.sampleRate),
  );
}

const knownHazards = new WeakMap<AudioBuffer, PcmHazards>();

/** Read once for each buffer: the audio of a project is never changed in place. */
function floatHazards(buffer: AudioBuffer): PcmHazards {
  let total = knownHazards.get(buffer);
  if (!total) {
    total = { sanitisedSamples: 0, clippedSamples: 0 };
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const counts = countPcm24Hazards(buffer.getChannelData(ch));
      total.sanitisedSamples += counts.sanitisedSamples;
      total.clippedSamples += counts.clippedSamples;
    }
    knownHazards.set(buffer, total);
  }
  return total;
}

export function isMappedDrumSample(sample: DrumSample, index: number): boolean {
  return exportedPad(sample, index) !== undefined;
}

export function buildDeviceExportPreflight(
  state: AppState,
  instrument: 'drum' | 'multisample',
  includeUnassigned = false,
  /** The name that was asked for. A new one becomes the name that its folder can have. */
  wantedName?: string,
): DeviceExportPreflight {
  const settings = instrument === 'drum' ? state.drumSettings : state.multisampleSettings;
  const ownName = settings.presetName.trim(),
    wanted = (wantedName ?? ownName).trim(),
    name = wanted === ownName ? ownName : (ownFolderStem(wanted) ?? ''),
    errors: string[] = [],
    warnings: string[] = [];
  const indexed =
    instrument === 'drum'
      ? state.drumSamples
          .map((sample, index) => ({ sample, index }))
          .filter((item) => item.sample?.isLoaded)
      : state.multisampleFiles
          .map((sample, index) => ({ sample, index }))
          .filter((item) => item.sample?.isLoaded);
  if (instrument === 'multisample')
    errors.push(
      ...zoneConflictMessages(state.multisampleFiles, (root) =>
        midiNoteToString(root, state.midiNoteMapping),
      ),
    );
  else errors.push(...drumPadClashes(state.drumSamples));
  const loaded = indexed.map((item) => item.sample);
  const mapped =
    instrument === 'drum'
      ? indexed
          .filter(({ sample, index }) => isMappedDrumSample(sample as DrumSample, index))
          .map((item) => item.sample)
      : exportableMultisampleZones(state.multisampleFiles).map(({ zone }) => zone);
  const unassigned =
    instrument === 'drum' ? loaded.filter((sample) => !mapped.includes(sample)) : [];
  const included = instrument === 'drum' && includeUnassigned ? [...mapped, ...unassigned] : mapped;
  if (!name)
    errors.push(
      wanted
        ? 'A folder on the OP-XY cannot have this name. Choose another one.'
        : 'Give the preset a name.',
    );
  if (mapped.length === 0)
    errors.push(
      instrument === 'drum' ? 'Put at least one sound on a pad.' : 'Add at least one sound.',
    );
  for (const sample of loaded)
    if (!validSample(sample))
      errors.push(`${sample.name || 'Unnamed sample'} has missing or invalid audio data.`);
  errors.push(...channelRefusals(included));
  const floats: { name: string; bits?: number; depth: number; loud: number; broken: number }[] = [];
  for (const sample of included) {
    if (!validSample(sample)) continue;
    const notice = resampledImportNotice(sample);
    if (notice) {
      warnings.push(`${sample.name || sample.file.name}: ${notice}`);
      if (!settings.sampleRate)
        errors.push(
          `${sample.name || sample.file.name}: Choose an explicit sample rate before exporting a resampled import.`,
        );
    }
    const format = effectiveFormat(sample, state, instrument);
    const exportsFloat = settings.audioFormat === 'aiff' && settings.bitDepth === 32;
    if (isFloatSource(sample) && !exportsFloat) {
      const { clippedSamples: loud, sanitisedSamples: broken } = floatHazards(sample.audioBuffer);
      floats.push({
        name: sample.name || sample.file.name,
        bits: sample.originalBitDepth,
        depth: format.depth,
        loud,
        broken,
      });
    }
    const sourceDepth = sample.originalBitDepth ?? 0;
    if (!isFloatSource(sample) && sourceDepth > 24 && format.depth < sourceDepth) {
      warnings.push(
        `${sample.name || sample.file.name}: ${sourceDepth}-bit integer audio is reduced to ${format.depth}-bit`,
      );
    }
    const ranges = normalizeSecondRanges(
      sample.audioBuffer.length,
      sample.audioBuffer.sampleRate,
      { start: sample.inPoint, end: sample.outPoint },
      'loopStart' in sample ? { start: sample.loopStart, end: sample.loopEnd } : undefined,
    );
    const playableSeconds =
      (ranges.sample.end - ranges.sample.start) / sample.audioBuffer.sampleRate;
    if (playableSeconds > 20)
      warnings.push(
        `${sample.name || sample.file.name} plays for ${playableSeconds.toFixed(1)} seconds. The OP-XY plays at most 20 seconds of a sound, so trim or slice it first.`,
      );
  }
  if (floats.length) {
    const told = (text: string, key: 'loud' | 'broken') => {
      const names = floats
        .filter((sound) => sound[key])
        .map((sound) => `${sound.name} (${sound[key]} ${sound[key] === 1 ? 'value' : 'values'})`);
      return names.length ? ` ${text}: ${names.join(', ')}.` : '';
    };
    // Every float sound gets the same depth.
    warnings.push(
      `${floats.length} ${floats.length === 1 ? 'sound is' : 'sounds are'} ${
        floats.every(({ bits }) => bits === 32) ? '32-bit float' : 'float'
      } and ${floats.length === 1 ? 'is' : 'are'} changed to ${floats[0].depth}-bit.` +
        told('Too loud in places, which can distort', 'loud') +
        told('Broken values, which become silence', 'broken'),
    );
  }
  const displaced = instrument === 'drum' ? displacedDrumText(state.drumSamples) : undefined;
  if (displaced) warnings.push(displaced);
  if (unassigned.length && !includeUnassigned)
    warnings.push(
      `${unassigned.length} ${unassigned.length === 1 ? 'sound has no pad and is' : 'sounds have no pad and are'} left out. Your project keeps ${unassigned.length === 1 ? 'it' : 'them'}.`,
    );
  const targetRate = settings.sampleRate || 0,
    targetDepth = settings.bitDepth || 0,
    targetChannels = settings.channels || 0;
  const unknownDepth = included.filter(
    (sample) =>
      validSample(sample) && !isFloatSource(sample) && sample.originalBitDepth === undefined,
  ).length;
  if (!targetDepth && unknownDepth)
    warnings.push(
      `The bit depth of ${unknownDepth} ${unknownDepth === 1 ? 'sound' : 'sounds'} is not known, so 16-bit is used.`,
    );
  const fallbackRate = included.filter(
    (sample) =>
      validSample(sample) &&
      !targetRate &&
      effectiveFormat(sample, state, instrument).needsConversion &&
      sample.originalSampleRate === undefined,
  ).length;
  if (fallbackRate)
    warnings.push(
      `The original sample rate of ${fallbackRate} ${fallbackRate === 1 ? 'sound' : 'sounds'} is not known, so the rate that the browser reads is used.`,
    );
  const formats = included
    .filter(validSample)
    .map((sample) => effectiveFormat(sample, state, instrument));
  const estimatedBytes = included.reduce((total, sample) => {
    if (!validSample(sample)) return total;
    const format = effectiveFormat(sample, state, instrument);
    const looped = instrument === 'multisample' && state.multisampleSettings.loopEnabled;
    return (
      total +
      exportedAudioBytes(format.frames, format.channels, {
        format: settings.audioFormat,
        bitDepth: format.depth,
        isFloat: settings.audioFormat === 'aiff' && targetDepth === 32,
        // Every file says its root note; which note or loop it is makes no difference in size.
        rootNote: 60,
        ...(looped ? { loopStart: 0, loopEnd: format.frames } : {}),
      })
    );
  }, 0);
  const sizeBasis =
    instrument === 'multisample' && state.multisampleSettings.cutAtLoopEnd
      ? 'The size counts each sound up to the end of its loop.'
      : 'The size counts each sound file as a whole, also what the trim leaves out.';
  return {
    name,
    mappedCount: mapped.length,
    unassignedCount: unassigned.length,
    includedCount: included.length,
    omittedCount: includeUnassigned ? 0 : unassigned.length,
    estimatedBytes,
    sizeBasis,
    formatSummary: `${settings.audioFormat.toUpperCase()} · ${describeValues(
      formats.map((format) => format.rate),
      rateLabel(targetRate),
      rateLabel,
    )} · ${
      targetDepth ||
      included.some(
        (sample) =>
          isFloatSource(sample) ||
          (validSample(sample) &&
            sample.originalBitDepth !== undefined &&
            effectiveFormat(sample, state, instrument).depth !== sample.originalBitDepth),
      )
        ? describeValues(
            formats.map((format) => format.depth),
            '16-bit fallback',
            (depth) => `${depth}-bit`,
          )
        : 'source depth where known; 16-bit fallback'
    } · ${describeValues(
      formats.map((format) => format.channels),
      channelLabel(targetChannels),
      channelLabel,
    )}`,
    errors,
    warnings,
  };
}
