// Fills public/v6/ with what Tilawa loads at runtime, so the app serves everything itself.
// The folder is not committed: it is about 40 MB of models plus the ONNX runtime.
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const out = "public/v6";
const release = "https://github.com/yazinsai/tilawa/releases/download/models-v6";
const models = [
  {
    url: `${release}/tilawa-v6-lite-int8-2.onnx`,
    path: "models/tilawa-v6-lite-int8/2/model.onnx",
    sha256: "fa3afec750979740f4477cee9837f9fbe07290eea239e11743baddb06f19d8a0",
  },
  {
    url: `${release}/tilawa-v6-verifier-int8-2.onnx`,
    path: "models/tilawa-v6-verifier-int8/2/verifier.onnx",
    sha256: "292b3eb01361e3d6c43b4ab07f68770026708e74abd0f9b0a91fc95057299a2a",
  },
];

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

for (const { url, path, sha256: expected } of models) {
  const dest = join(out, path);
  const existing = await readFile(dest).catch(() => null);
  if (existing && sha256(existing) === expected) continue;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} fetching ${url}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (sha256(bytes) !== expected) throw new Error(`Checksum mismatch for ${url}`);
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, bytes);
}

await mkdir(join(out, "reference"), { recursive: true });
await copyFile("node_modules/@tilawa/core/assets/ref-v6-45.json", join(out, "reference/ref-v6-45.json"));

const ort = "node_modules/onnxruntime-web";
const { version } = JSON.parse(await readFile(join(ort, "package.json"), "utf8"));
const runtime = join(out, "runtime/ort", version);
await mkdir(runtime, { recursive: true });
for (const file of await readdir(join(ort, "dist")))
  if (/^ort-wasm-simd-threaded.*\.(mjs|wasm)$/.test(file)) await copyFile(join(ort, "dist", file), join(runtime, file));

console.log(`Ready in ${out}`);
