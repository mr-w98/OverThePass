import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LINE = 48 * 1024;
const folder = join(process.argv[2], 'models');

for (const name of readdirSync(folder).filter((entry) => /\.(bin|glb)$/.test(entry))) {
  const data = readFileSync(join(folder, name));
  const lines = [];

  for (let at = 0; at < data.length; at += LINE) {
    lines.push(JSON.stringify(data.subarray(at, at + LINE).toString('base64')));
  }

  writeFileSync(join(folder, `${name}.json`), `[\n${lines.join(',\n')}\n]\n`);
  rmSync(join(folder, name));
}
