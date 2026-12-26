import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const folder = join(process.cwd(), 'src/styles');
const sheets = readdirSync(folder)
  .filter((name) => name.endsWith('.css'))
  .map((name) => ({ name, css: readFileSync(join(folder, name), 'utf8') }));

describe('the style sheets', () => {
  // A rule taken away after its comma leaves its selector to the next rule, and nothing complains.
  it.each(sheets)('$name has no selector that lost its rule', ({ css }) => {
    expect(css.match(/^.*,[ \t]*\n[ \t]*(\n|\/\*|@).*/gm) ?? []).toEqual([]);
  });

  it('marks what is loaded with a square on the launch page of the OP-XY look', () => {
    const { css } = sheets.find(({ name }) => name === 'studio-opxy.css')!;
    const rule = /\.studio-launch-meta\[data-state="loaded"\]::before \{([^}]*)\}/.exec(css);
    expect(rule?.[1]).toContain('width: 8px; height: 8px; border-radius: 0;');
  });
});
