import "server-only";

import { statSync } from "node:fs";
import { readCache, writeCache } from "./cache";
import { dbPath, getDb } from "./client";
import { currentVersion, migrationBackupBytes } from "./migrate";

// quick_check bütün dosyayı okur (Pi'de 134 MB için 9 sn); /api/health ise
// 30 sn'de bir çağrılıyor ve 5 sn'de yanıt vermezse container "unhealthy" oluyor.
const INTEGRITY_TTL_S = 60 * 60;

export type DbStatus = {
  schemaVersion: number;
  journalMode: string;
  sizeBytes: number;
  integrityOk: boolean;
  /** Son quick_check'in zamanı (unix sn) — sonuç saatte bir yenilenir. */
  integrityCheckedAt: number;
  hostCount: number;
  /** Migration öncesi kopyaların kapladığı yer — sessizce büyüyebiliyor. */
  backupBytes: number;
};

/** /api/health ve ileride Panel İşleri ekranı için özet. */
export function dbStatus(): DbStatus {
  const db = getDb();

  const journal = db.prepare("PRAGMA journal_mode").get() as {
    journal_mode: string;
  };
  let integrity = readCache<boolean>("db.integrity");
  if (!integrity || Date.now() / 1000 - integrity.updatedAt > INTEGRITY_TTL_S) {
    const row = db.prepare("PRAGMA quick_check").get() as { quick_check: string };
    writeCache("db.integrity", row.quick_check === "ok");
    integrity = readCache<boolean>("db.integrity")!;
  }
  const hosts = db.prepare("SELECT COUNT(*) AS n FROM hosts").get() as { n: number };

  let sizeBytes = 0;
  try {
    sizeBytes = statSync(dbPath()).size;
  } catch {
    /* dosya henüz yoksa 0 kalsın */
  }

  return {
    schemaVersion: currentVersion(),
    journalMode: journal.journal_mode,
    sizeBytes,
    integrityOk: integrity.value,
    integrityCheckedAt: integrity.updatedAt,
    hostCount: hosts.n,
    backupBytes: migrationBackupBytes(),
  };
}
