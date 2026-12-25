/** The Help topic "Playable instruments": what the guide beside the editor said. */
export const playableInstrumentsHelp = {
  title: 'Playable instruments',
  parts: [
    {
      title: 'Your first instrument',
      body: 'Add or record one clear note, then play the keys. The recording has its own pitch on its key. Lower keys play it lower, higher keys play it higher. One recording is enough for the whole keyboard. Keys far away from it can sound less natural, so add recordings of other notes later. Each one then covers the keys that are nearest to it.',
    },
    {
      title: 'The key of a recording',
      body: 'Listen plays the recording at its own pitch. Its key on the keyboard should sound the same. If it does not, choose Change key. This never changes the recording itself. A note in a file name is only a clue. C3 and C4 can both mean note 60, because makers count octaves differently. The choice is under Advanced and changes only the names.',
    },
    {
      title: 'Start and end',
      body: 'Trim removes silence before the note and what you do not need after it. The whole recording is kept, so you can take it back. If the beginning sounds cut off, move the start earlier. If the sound stops suddenly, look at the end, and at the release of the envelope.',
    },
    {
      title: 'What is looping?',
      body: 'Looping repeats a steady part of a recording while a key is held, so that the note can last longer than the recording. It is good for pads, strings and organs. Leave it off for drum hits, plucks and phrases that end by themselves. It counts for the whole instrument. It goes on by itself only when every file brings a loop of its own.',
    },
    {
      title: 'A good loop',
      body: 'Choose a steady part after the beginning of the note. If you hear a click at each repeat, move the points or use the crossfade in the Trim window. If the sound swells or dips at each repeat, take a more even part or a longer one. Then let the key go and listen to how the note ends.',
    },
    {
      title: 'Where two recordings meet',
      body: 'Play up and down across the keys. If the pitch jumps, one recording has the wrong key. If only the tone or the volume changes a little, that is normal.',
    },
  ],
} as const;
