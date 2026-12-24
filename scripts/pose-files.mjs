// Puts the files of the rep counter in public/pose, so that a phone gets them from
// our own site and never has to ask anybody else. Runs before "dev" and "build".
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'public', 'pose');
const MODEL = {
  url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  sha256: '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
};

const isModel = (bytes) => createHash('sha256').update(bytes).digest('hex') === MODEL.sha256;

await mkdir(target, { recursive: true });
for (const kind of ['internal', 'nosimd_internal']) {
  for (const ending of ['js', 'wasm']) {
    const name = `vision_wasm_${kind}.${ending}`;
    await cp(join(root, 'node_modules/@mediapipe/tasks-vision/wasm', name), join(target, name));
  }
}

const file = join(target, 'pose_landmarker_lite.task');
const existing = await readFile(file).catch(() => null);
if (!existing || !isModel(existing)) {
  const response = await fetch(MODEL.url).catch((error) => ({ ok: false, status: error.message }));
  if (!response.ok) {
    console.error(`Could not download the pose model (${response.status}). Try again, or put it in ${file} yourself:\n${MODEL.url}`);
    process.exit(1);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!isModel(bytes)) {
    console.error('The pose model is not the file we expected, so it was not saved.');
    process.exit(1);
  }
  await writeFile(`${file}.part`, bytes);
  await rename(`${file}.part`, file).catch(() => rm(`${file}.part`, { force: true }));
}
