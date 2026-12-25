import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CopyToOpxy } from '../../components/common/CopyToOpxy';

describe('CopyToOpxy', () => {
  it('tells the four steps without a project, and names the folder when it is known', () => {
    const view = render(<CopyToOpxy />);
    const steps = screen.getAllByRole('listitem');
    expect(steps).toHaveLength(4);
    expect(steps[0]).toHaveTextContent('a folder whose name ends in .preset.');
    expect(steps[0]).toHaveTextContent('patch.json');
    expect(steps[0]).toHaveTextContent(
      'If your program unpacks the files loose, put them all into a new folder with that name.',
    );
    expect(steps[1]).toHaveTextContent(/COM → M4.*Field Kit/);
    expect(steps[2]).toHaveTextContent('into the folder presets on the OP-XY');
    expect(steps[3]).toHaveTextContent(/Eject the OP-XY safely.*play each pad or note/);
    view.rerender(<CopyToOpxy folder="Drum kit.preset" />);
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent(
      'It becomes a folder named Drum kit.preset. Leave everything',
    );
  });

  it('says what the app cannot know or do, and links the official guide', () => {
    render(<CopyToOpxy />);
    expect(screen.getAllByRole('listitem')[2]).toHaveTextContent(
      'This app cannot see what is on your OP-XY. If a folder with the same name is there already, rename the new one first.',
    );
    expect(screen.getByText(/this app cannot copy to the OP-XY, and cannot check/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open the official OP-XY guide' })).toHaveAttribute(
      'href',
      'https://teenage.engineering/guides/op-xy/how-to',
    );
  });
});
