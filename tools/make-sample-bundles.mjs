#!/usr/bin/env node

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { BlackBoxEngine, createEvidenceBundle } from "../web/engine.js";

const engine = await BlackBoxEngine.fromBytes(await readFile(new URL("../web/engine.wasm", import.meta.url)));
engine.init();
engine.e.bb_set_event_id_base(0x4242443100000001n);

const startNs = 1_790_000_000_000_000_000n;
const stepNs = 33_333_333n;

function feed(start, count, speed) {
  for (let offset = 0; offset < count; offset += 1) {
    const seq = start + offset;
    const payload = JSON.stringify({
      v: 1,
      seq,
      t_ms: Number((startNs + BigInt(seq) * stepNs) / 1_000_000n),
      speed_kph: Number((speed + Math.sin(seq / 11) * 0.8).toFixed(1)),
      gx: Number((0.018 + Math.sin(seq / 17) * 0.004).toFixed(3)),
      gy: 0.003,
      gz: 0.998,
      lat: Number((37.7749 + Math.sin(seq / 500) * 0.0018).toFixed(6)),
      lon: Number((-122.4194 + Math.cos(seq / 610) * 0.0022).toFixed(6)),
      heading: 47,
      audio_level: 0.22,
      camera: "front-1080p",
    });
    engine.ingestFrame({
      seq,
      tsNs: startNs + BigInt(seq) * stepNs,
      payload,
      latencyUs: 690 + (seq % 13),
    });
  }
}

feed(1, 60, 18.6);
const eventIndex = engine.trigger(
  3,
  startNs + 60n * stepNs,
  40,
  8,
  "Traffic-stop sample",
);
feed(61, 8, 0);

const clean = createEvidenceBundle(engine, eventIndex);
const tampered = structuredClone(clean);
tampered.frames[24].payload = tampered.frames[24].payload.replace('"speed_kph":', '"speed_kph":9');
tampered.warning = "TAMPERED DEMO SAMPLE. The verifier must reject this bundle because a captured payload byte changed.";

const output = new URL("../web/samples/", import.meta.url);
await mkdir(output, { recursive: true });
await writeFile(new URL("clean.json", output), `${JSON.stringify(clean, null, 2)}\n`);
await writeFile(new URL("tampered.json", output), `${JSON.stringify(tampered, null, 2)}\n`);
console.log(`samples: ${clean.frames.length} frames, event ${clean.event.id}`);
