/**
 * How a downloaded preset gets onto the device: the four steps, written once for every place that
 * shows them. The heading belongs to that place.
 */
export function CopyToOpxy({
  folder,
}: {
  /** The folder that the ZIP file unpacks to, when it is known. */
  folder?: string;
}) {
  return (
    <div className="studio-copy-steps">
      <ol>
        <li>
          Unzip the downloaded ZIP file. It becomes a folder
          {folder ? (
            <>
              {' '}
              named <code>{folder}</code>
            </>
          ) : (
            <>
              {' '}
              whose name ends in <code>.preset</code>
            </>
          )}
          . Leave everything in it as it is, patch.json too. If your program unpacks the files
          loose, put them all into a new folder with that name.
        </li>
        <li>
          Connect the OP-XY to this computer with a USB cable. On the OP-XY, choose COM → M4. A Mac
          also needs the app Field Kit to show its folders (MTP).
        </li>
        <li>
          Copy the whole folder into the folder <code>presets</code> on the OP-XY. This app cannot
          see what is on your OP-XY. If a folder with the same name is there already, rename the new
          one first.
        </li>
        <li>
          Eject the OP-XY safely. Then load the preset on it and play each pad or note, to hear that
          all is well.
        </li>
      </ol>
      <p>
        You do these steps yourself: this app cannot copy to the OP-XY, and cannot check that it
        worked.{' '}
        <a href="https://teenage.engineering/guides/op-xy/how-to" target="_blank" rel="noreferrer">
          Open the official OP-XY guide
        </a>{' '}
        (opens teenage.engineering in a new tab)
      </p>
    </div>
  );
}
