// Copies the app's rules (../src/engine.js and ../src/config.js) next to the server, so the
// server referees with exactly the same rules as the app. Runs by itself before `npm start`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, '..', 'src'), out = path.join(here, 'game');
if (!fs.existsSync(path.join(src, 'engine.js'))) { console.log('(no ../src: keeping the copy in game/)'); process.exit(0); }
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'config.mjs'), fs.readFileSync(path.join(src, 'config.js'), 'utf8'));
fs.writeFileSync(path.join(out, 'engine.mjs'), fs.readFileSync(path.join(src, 'engine.js'), 'utf8').replace("from './config'", "from './config.mjs'"));
console.log('rules copied from the app into server/game/');
