import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Export } from "../apps/local/export.ts";
import { type Abruf, BexioClient, type HttpAntwort } from "../packages/core/bexio-client.ts";
import { STANDARDVORLAGE } from "../packages/core/naming.ts";
import { RateLimiter } from "../packages/core/rate-limit.ts";
import type { Datei } from "../packages/core/typen.ts";
import { rechnung, TOKEN, uuid } from "./hilfe/bexio.ts";

test("1000 Belege mit zusammen 1 GB, ohne sie im Speicher zu halten", async (t) => {
  const ordner = await mkdtemp(join(tmpdir(), "lre-last-"));
  t.after(() => rm(ordner, { recursive: true, force: true }));
  const stueck = new Uint8Array(64 * 1024);
  const groesse = 16 * stueck.length;
  let hoechst = 0;
  const abruf: Abruf = async () => {
    hoechst = Math.max(hoechst, process.memoryUsage().rss);
    const body = new ReadableStream({
      start(c) { for (let i = 0; i < 16; i++) c.enqueue(stueck); c.close(); },
    });
    return new Response(body) as unknown as HttpAntwort;
  };
  const nummern = Array.from({ length: 1000 }, (_, i) => i + 1);
  const dateien = new Map<string, Datei>(
    nummern.map((n) => [uuid(n), { id: n, uuid: uuid(n), name: "x", endung: "pdf", groesse }]),
  );
  const client = new BexioClient({
    abruf, token: TOKEN, limiter: new RateLimiter({ jetzt: () => 0, warte: async () => undefined }),
  });
  const start = process.memoryUsage().rss;
  const lauf = new Export({
    client, dateien, ordner, vorlage: STANDARDVORLAGE,
    rechnungen: nummern.map((n) => rechnung({ id: String(n), belege: [uuid(n)] })),
  });
  lauf.start();
  while (lauf.laeuft) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([lauf.stand.geladen, lauf.stand.fehler.length], [1000, 0]);
  assert.equal((await readdir(ordner)).length, 1001);
  const zuwachs = Math.round((hoechst - start) / 2 ** 20);
  t.diagnostic(`Zuwachs Arbeitsspeicher: ${zuwachs} MB`);
  assert.ok(zuwachs < 300, `${zuwachs} MB`);
});
