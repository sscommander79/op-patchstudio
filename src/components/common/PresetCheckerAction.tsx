import { useEffect, useId, useRef, useState } from 'react';
import { AccessibleDialog } from './AccessibleDialog';
import { checkFolder, checkZip, type CheckResult } from '../../utils/presetChecker/check';

function PresetCheckerDialog({
  onClose,
  returnFocus,
}: {
  onClose: () => void;
  returnFocus: HTMLElement | null;
}) {
  const id = useId(),
    request = useRef(0),
    controller = useRef<AbortController | null>(null);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [status, setStatus] = useState(
    'Choose a ZIP or folder to check. Your files will not be changed.',
  );
  const [busy, setBusy] = useState(false);
  useEffect(
    () => () => {
      request.current++;
      controller.current?.abort();
    },
    [],
  );
  const begin = async (kind: 'zip' | 'folder', files: File[]) => {
    if (!files.length) return;
    controller.current?.abort();
    const current = ++request.current,
      operation = new AbortController();
    controller.current = operation;
    setResult(null);
    setBusy(true);
    setStatus('Checking preset…');
    try {
      const options = {
        signal: operation.signal,
        onProgress: (path: string, bytes: number) => {
          if (current === request.current && !operation.signal.aborted)
            setStatus(`Checking ${path} (${bytes.toLocaleString()} bytes read)…`);
        },
      };
      const checked =
        kind === 'zip' ? await checkZip(files[0], options) : await checkFolder(files, options);
      if (current !== request.current || operation.signal.aborted) return;
      setResult(checked);
      const summary = checked.problems.find((problem) => problem.code === 'problems-truncated');
      const displayed = checked.problems.filter((problem) => problem.code !== 'problems-truncated');
      const errors = displayed.filter((problem) => problem.severity === 'error').length;
      setStatus(
        `${summary ? 'Showing ' : ''}${displayed.length} problems: ${errors} errors, ${displayed.length - errors} warnings. ${summary ? summary.message + ' ' : ''}Checked ${checked.entries} entries and read ${checked.bytesRead.toLocaleString()} bytes.`,
      );
    } catch {
      if (current === request.current && !operation.signal.aborted)
        setStatus('The preset could not be read. Choose the files again.');
    } finally {
      if (current === request.current && !operation.signal.aborted) setBusy(false);
    }
  };
  return (
    <AccessibleDialog labelledBy={`${id}-title`} onClose={onClose} returnFocus={returnFocus}>
      <div
        onKeyDown={(event) => {
          if (event.key !== 'Tab' || event.defaultPrevented) return;
          // Safari's native tab sequence may skip file inputs. Keep these three
          // persistent controls reachable; AccessibleDialog still owns Escape and boundaries.
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>('button, input'),
          );
          const current = controls.indexOf(document.activeElement as HTMLElement);
          event.preventDefault();
          controls[
            (current + (event.shiftKey ? -1 : 1) + controls.length) % controls.length
          ]?.focus();
        }}
      >
        <div className="studio-dialog-heading">
          <h2 id={`${id}-title`}>Check existing preset</h2>
          <button
            type="button"
            className="studio-button-secondary"
            onClick={onClose}
            data-initial-focus="true"
          >
            Close
          </button>
        </div>
        <p id={`${id}-help`}>
          Read-only header and preset checks. ZIP symlink records are rejected. Folder input
          inspects browser-provided files and trusts the browser’s filesystem boundary; symlink
          metadata is unavailable.
        </p>
        <p>
          <label htmlFor={`${id}-zip`}>Choose preset ZIP</label>
          <br />
          <input
            id={`${id}-zip`}
            type="file"
            accept=".zip"
            aria-describedby={`${id}-help`}
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              void begin('zip', files);
            }}
          />
        </p>
        <p>
          <label htmlFor={`${id}-folder`}>Choose preset folder</label>
          <br />
          <input
            id={`${id}-folder`}
            type="file"
            multiple
            ref={(input) => {
              input?.setAttribute('webkitdirectory', '');
            }}
            aria-describedby={`${id}-help`}
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              void begin('folder', files);
            }}
          />
        </p>
        {busy && <progress aria-label="Checking preset" />}
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          style={{ overflowWrap: 'anywhere' }}
        >
          {status}
        </div>
        {result &&
          (['error', 'warning'] as const).map((severity) => {
            const problems = result.problems.filter((problem) => problem.severity === severity);
            return (
              <section key={severity} aria-labelledby={`${id}-${severity}`}>
                <h3 id={`${id}-${severity}`}>
                  {severity === 'error' ? 'Errors' : 'Warnings: unverified on device'}
                </h3>
                {problems.length === 0 ? (
                  <p>None.</p>
                ) : (
                  <ul style={{ overflowWrap: 'anywhere' }}>
                    {problems.map((problem, index) => (
                      <li
                        key={`${problem.code}:${problem.path ?? ''}:${index}`}
                        data-code={problem.code}
                      >
                        <code>{problem.code}</code>
                        {problem.path && (
                          <>
                            {' '}
                            — <strong>{problem.path}</strong>
                          </>
                        )}
                        : {problem.message}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
      </div>
    </AccessibleDialog>
  );
}
export function PresetCheckerAction() {
  const [open, setOpen] = useState(false),
    trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="studio-button-secondary"
        onClick={() => setOpen(true)}
      >
        Check existing preset
      </button>
      {open && <PresetCheckerDialog onClose={() => setOpen(false)} returnFocus={trigger.current} />}
    </>
  );
}
