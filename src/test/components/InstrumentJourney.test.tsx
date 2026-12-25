import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { InstrumentJourney } from '../../components/common/InstrumentJourney';
import { AudioImportContext } from '../../components/common/AudioImportContext';

const beginFiles = vi.fn(),
  onRecord = vi.fn(),
  onOpenEditor = vi.fn();
function open(filled = false) {
  vi.clearAllMocks();
  render(
    <AudioImportContext.Provider value={{ beginFiles, beginDrop: vi.fn() }}>
      <InstrumentJourney filled={filled} onRecord={onRecord} onOpenEditor={onOpenEditor} />
    </AudioImportContext.Provider>,
  );
}
const source = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });

describe('Instrument source journeys', () => {
  it('names three sources and one way without any of them', () => {
    open();
    expect(
      screen.getAllByRole('button').map((button) => button.querySelector('strong')?.textContent),
    ).toEqual(['Audio files', 'Record an instrument', 'Record one sound', undefined]);
    fireEvent.click(screen.getByRole('button', { name: 'Open the empty instrument →' }));
    expect(onOpenEditor).toHaveBeenCalledOnce();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('asks for the files at once, and hands them to the import without an invented note', () => {
    open();
    const input = screen.getByLabelText<HTMLInputElement>('Instrument audio files'),
      asked = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    expect(input).toHaveAttribute('multiple');
    fireEvent.click(source('Audio files'));
    expect(asked).toHaveBeenCalledOnce();
    expect(onOpenEditor).not.toHaveBeenCalled();

    const files = ['low.wav', 'high.wav'].map((name) => new File(['audio'], name));
    fireEvent.change(input, { target: { files } });
    expect(beginFiles).toHaveBeenCalledWith(files, { instrument: 'multisample' });
    expect(onOpenEditor).toHaveBeenCalledOnce();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it.each([
    ['Record an instrument', 'instrument'],
    ['Record one sound', 'one'],
  ])('goes straight on with %s', (name, start) => {
    open();
    fireEvent.click(source(name));
    expect(onRecord).toHaveBeenCalledExactlyOnceWith(start);
    expect(onOpenEditor).not.toHaveBeenCalled();
  });

  it('does not call an instrument empty that has recordings', () => {
    open(true);
    expect(screen.queryByRole('button', { name: /empty instrument/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Back to the instrument →' })).toBeInTheDocument();
  });
});
