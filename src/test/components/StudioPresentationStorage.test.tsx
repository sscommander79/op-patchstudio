import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudioThemeProvider } from '../../context/StudioThemeContext';
import { useStudioTheme } from '../../context/StudioTheme';

function ThemeControl() {
  const { preference, setPreference } = useStudioTheme();
  return (
    <button type="button" onClick={() => setPreference('dark')}>
      Theme is {preference}
    </button>
  );
}

afterEach(() => vi.restoreAllMocks());

describe('presentation preferences with blocked storage', () => {
  it('renders and changes theme using memory when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    render(
      <StudioThemeProvider>
        <ThemeControl />
      </StudioThemeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Theme is system' }));
    expect(screen.getByRole('button', { name: 'Theme is dark' })).toBeInTheDocument();
    expect(document.documentElement.dataset.studioTheme).toBe('dark');
  });
});
