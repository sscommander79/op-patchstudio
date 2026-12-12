import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { PresetCheckerAction } from '../../components/common/PresetCheckerAction';
import { zipFixture } from '../utils/presetChecker/fixtures';
import { baseDrumJson } from '../../components/drum/baseDrumJson';
const enc = new TextEncoder();
const valid = () =>
  zipFixture([{ name: 'patch.json', data: enc.encode(JSON.stringify(baseDrumJson)) }]);
const zipFile = (bytes: Uint8Array) => new File([Uint8Array.from(bytes).buffer], 'preset.zip');
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('checks read-only ZIPs, retains a status node and dialog focus, groups errors before warnings', async () => {
  const user = userEvent.setup();
  render(<PresetCheckerAction />);
  const trigger = screen.getByRole('button', { name: 'Check existing preset' });
  await user.click(trigger);
  const dialog = screen.getByRole('dialog', { name: 'Check existing preset' });
  const status = within(dialog).getByRole('status');
  expect(status).toHaveTextContent('Choose');
  const input = within(dialog).getByLabelText('Choose preset ZIP');
  input.focus();
  fireEvent.change(input, { target: { files: [zipFile(valid())] } });
  await waitFor(() => expect(status).toHaveTextContent('0 problems'));
  expect(within(dialog).getByRole('status')).toBe(status);
  expect(dialog).toContainElement(document.activeElement as HTMLElement);
  const corrupt = zipFixture([{ name: 'patch.json', data: enc.encode('{') }]);
  fireEvent.change(input, { target: { files: [zipFile(corrupt)] } });
  await waitFor(() =>
    expect(dialog.querySelector('[data-code="invalid-json"]')).toBeInTheDocument(),
  );
  expect(
    within(dialog)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent),
  ).toEqual(['Errors', 'Warnings: unverified on device']);
  expect(
    within(dialog).queryByRole('button', { name: /import|fix|save/i }),
  ).not.toBeInTheDocument();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(trigger).toHaveFocus());
});
it('keeps the folder picker working when raw deflate is unavailable and explains the filesystem boundary', async () => {
  vi.stubGlobal('DecompressionStream', undefined);
  const user = userEvent.setup();
  render(<PresetCheckerAction />);
  await user.click(screen.getByRole('button', { name: 'Check existing preset' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText(/ZIP symlink records are rejected/)).toHaveTextContent(
    /browser.*filesystem boundary/i,
  );
  const zip = within(dialog).getByLabelText('Choose preset ZIP');
  fireEvent.change(zip, { target: { files: [zipFile(valid())] } });
  await waitFor(() =>
    expect(dialog).toHaveTextContent(
      "This browser can't check ZIP files; choose the preset folder instead",
    ),
  );
  const folder = within(dialog).getByLabelText('Choose preset folder');
  expect(folder).toHaveAttribute('webkitdirectory');
  const file = new File([JSON.stringify(baseDrumJson)], 'patch.json');
  Object.defineProperty(file, 'webkitRelativePath', { value: 'Preset/patch.json' });
  folder.focus();
  fireEvent.change(folder, { target: { files: [file] } });
  await waitFor(() => expect(within(dialog).getByRole('status')).toHaveTextContent('0 problems'));
  expect(folder).toHaveFocus();
});
it('aborts an in-flight check on close and restores the opening control', async () => {
  const user = userEvent.setup();
  render(<PresetCheckerAction />);
  const trigger = screen.getByRole('button', { name: 'Check existing preset' });
  await user.click(trigger);
  const file = zipFile(valid());
  let resolveRead: ((buffer: ArrayBuffer) => void) | undefined;
  const pending = new Promise<ArrayBuffer>((resolve) => {
    resolveRead = resolve;
  });
  vi.spyOn(file, 'slice').mockReturnValue({ arrayBuffer: () => pending } as Blob);
  fireEvent.change(screen.getByLabelText('Choose preset ZIP'), { target: { files: [file] } });
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Checking'));
  await user.click(screen.getByRole('button', { name: 'Close' }));
  resolveRead!(valid().buffer);
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('shows the retained count and and N more summary when diagnostics are capped', async () => {
  const user = userEvent.setup();
  render(<PresetCheckerAction />);
  await user.click(screen.getByRole('button', { name: 'Check existing preset' }));
  const patch = {
    ...baseDrumJson,
    regions: Array.from({ length: 130 }, (_, i) => ({
      sample: `Lost ${i}.wav`,
      lokey: 0,
      hikey: 0,
    })),
  };
  const bytes = zipFixture([{ name: 'patch.json', data: enc.encode(JSON.stringify(patch)) }]);
  fireEvent.change(screen.getByLabelText('Choose preset ZIP'), {
    target: { files: [zipFile(bytes)] },
  });
  const dialog = screen.getByRole('dialog');
  await waitFor(() =>
    expect(within(dialog).getByRole('status')).toHaveTextContent('and 4 more problems'),
  );
  expect(within(dialog).getByRole('status')).toHaveTextContent('Showing 128 problems');
  expect(dialog.querySelectorAll('[data-code]')).toHaveLength(129);
  expect(dialog.querySelector('[data-code="problems-truncated"]')).toHaveTextContent(
    'and 4 more problems',
  );
});
