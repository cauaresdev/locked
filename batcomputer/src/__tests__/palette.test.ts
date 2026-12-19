import { readFileSync } from 'fs';
import { join } from 'path';

// Batcomputer uses Kinetic's palette as is. Both apps keep their own copy of theme.ts, so this
// test fails when one palette changes without the other.
function palettes(file: string): string {
  const src = readFileSync(file, 'utf8');
  const start = src.indexOf('const palettes');
  const end = src.indexOf('};\n\n', start);
  expect(start).toBeGreaterThan(-1);
  return src.slice(start, end);
}

it('matches Kinetic', () => {
  const ours = palettes(join(__dirname, '..', 'theme.ts'));
  const kinetic = palettes(join(__dirname, '..', '..', '..', 'mobile', 'src', 'theme.ts'));
  expect(ours).toBe(kinetic);
});
