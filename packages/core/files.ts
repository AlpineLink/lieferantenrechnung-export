import type { BexioClient } from "./bexio-client.ts";
import { type Datei, ExportFehler, istObjekt, type Signal } from "./typen.ts";

const TYP_ENDUNG: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/tiff": "tif",
};

function alsDateien(wert: unknown): Datei[] {
  if (!Array.isArray(wert)) throw new ExportFehler("format");
  const dateien: Datei[] = [];
  for (const d of wert as unknown[]) {
    if (!istObjekt(d) || typeof d.id !== "number" || !Number.isSafeInteger(d.id) || typeof d.uuid !== "string") continue;
    const endung = typeof d.extension === "string" ? d.extension.toLowerCase().replace(/[^a-z0-9]/g, "") : "";
    dateien.push({
      id: d.id,
      uuid: d.uuid.toLowerCase(),
      name: typeof d.name === "string" ? d.name : "",
      endung: endung.slice(0, 10) || TYP_ENDUNG[String(d.mime_type)] || "bin",
      groesse: typeof d.size_in_bytes === "number" ? d.size_in_bytes : null,
    });
  }
  return dateien;
}

/** Ordnet UUIDs den Dateien zu. Nicht auffindbare UUIDs fehlen im Ergebnis. */
export async function ordneDateienZu(
  client: BexioClient,
  uuids: Iterable<string>,
  signal?: Signal,
): Promise<Map<string, Datei>> {
  const offen = new Set(uuids);
  const gefunden = new Map<string, Datei>();
  const uebernimm = (dateien: Datei[]) => {
    for (const d of dateien) if (offen.delete(d.uuid)) gefunden.set(d.uuid, d);
  };

  // Belege von Rechnungen sind in bexio archiviert, deshalb archived_state=all.
  let versatz = 0;
  while (offen.size > 0) {
    const { wert, antwort } = await client.json("GET", "/3.0/files", {
      parameter: { archived_state: "all", order_by: "id_desc", offset: versatz },
      signal,
    });
    uebernimm(alsDateien(wert));
    const anzahl = (wert as unknown[]).length;
    versatz += anzahl;
    const total = Number(antwort.headers.get("X-Total-Count") ?? Number.NaN);
    if (anzahl === 0 || versatz >= total) break;
  }
  for (const uuid of [...offen]) {
    const { wert } = await sucheDatei(client, uuid, signal);
    uebernimm(alsDateien(wert));
  }
  return gefunden;
}

/** Auch zur Prüfung der Berechtigung geeignet, weil die Antwort klein ist. */
export function sucheDatei(client: BexioClient, uuid: string, signal?: Signal) {
  return client.json("POST", "/3.0/files/search", {
    parameter: { archived_state: "all" },
    inhalt: [{ field: "uuid", value: uuid, criteria: "=" }],
    signal,
  });
}
