import fs from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import Database from "better-sqlite3";

const mediaFields = new Set([
  "imageUrl", "blobImageUrl", "canonicalImageUrl", "canonicalBlobImageUrl",
  "localImagePath", "canonicalLocalImagePath",
]);
const rightsFields = new Set(["license", "licenseUrl", "attribution", "attributionUrl", "copyrightUrl", "rightsUrl"]);

function checkProvenanceLinks(value: unknown, location: string, keys: string[] = []): void {
  if (typeof value === "string") {
    const key = keys.at(-1) ?? "";
    const recordMedia = keys.length === 1 || (keys.length === 3 && keys[0] === "userDnaProfiles" && keys[1] === "[]");
    if (rightsFields.has(key) || (location.startsWith("fragrances.") && recordMedia && mediaFields.has(key))
      || (location.startsWith("editorial_houses.data_json") && keys.length === 1 && key === "website")) return;
    if (/https?:\/\//i.test(value) || /^\s*\/\/[^/\s]/.test(value)) {
      throw new Error(`External provenance link in ${location}.${keys.join(".")}. Remove it before publishing the catalog.`);
    }
  } else if (Array.isArray(value)) {
    for (const child of value) checkProvenanceLinks(child, location, [...keys, "[]"]);
  } else if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) checkProvenanceLinks(child, location, [...keys, key]);
  }
}

function verifyDatabase(filename: string): void {
  const database = new Database(filename, { readonly: true, fileMustExist: true });
  try {
    if (database.pragma("quick_check", { simple: true }) !== "ok") {
      throw new Error("Canonical SQLite integrity check failed.");
    }
    for (const { row_id, record_json } of database.prepare("SELECT row_id, record_json FROM fragrances").iterate() as Iterable<{
      row_id: number;
      record_json: string;
    }>) {
      checkProvenanceLinks(JSON.parse(record_json), `fragrances.record_json (row ${row_id})`);
    }
    if (database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'editorial_houses'").get()) {
      const houses = database.prepare("SELECT brand_id, data_json, details_blob FROM editorial_houses").iterate() as Iterable<{
        brand_id: string;
        data_json: string;
        details_blob: Buffer;
      }>;
      for (const { brand_id, data_json, details_blob } of houses) {
        checkProvenanceLinks(JSON.parse(data_json), `editorial_houses.data_json (${brand_id})`);
        checkProvenanceLinks(JSON.parse(gunzipSync(details_blob).toString("utf8")), `editorial_houses.details_blob (${brand_id})`);
      }
    }
  } finally {
    database.close();
  }
}

export async function packMasterDatabase(databasePath: string, archivePath: string): Promise<void> {
  const snapshot = `${archivePath}.snapshot.tmp`;
  const temporary = `${archivePath}.tmp`;
  const database = new Database(databasePath, { readonly: true, fileMustExist: true });
  try {
    await database.backup(snapshot);
    verifyDatabase(snapshot);
    fs.writeFileSync(temporary, gzipSync(fs.readFileSync(snapshot), { level: 9 }));
    fs.renameSync(temporary, archivePath);
  } finally {
    database.close();
    fs.rmSync(snapshot, { force: true });
    fs.rmSync(temporary, { force: true });
  }
}

export function restoreMasterDatabase(databasePath: string, archivePath: string, overwrite = false): boolean {
  if (!overwrite && fs.existsSync(databasePath)) {
    verifyDatabase(databasePath);
    return false;
  }
  const temporary = `${databasePath}.restore.tmp`;
  try {
    fs.writeFileSync(temporary, gunzipSync(fs.readFileSync(archivePath)));
    verifyDatabase(temporary);
    fs.renameSync(temporary, databasePath);
    return true;
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}
