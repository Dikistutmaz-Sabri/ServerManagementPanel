import { readFile } from "node:fs/promises";
import path from "node:path";
import { isMockMode } from "@/lib/env";
import { onHost } from "@/lib/hosts/on-host";
import { EMPTY_OFFSITE, parseOffsiteReport, type OffsiteReport, type RawReport } from "./offsite-report";

export * from "./offsite-report";

/**
 * Panel dışı (sunucu betikleriyle alınan) yedeklerin durumu.
 *
 * Restic'in yapamadığı işler — ZFS havuzunun tam `zfs send` kopyası, SD kart
 * imajı — host'ta systemd timer'larıyla çalışır ve rclone ile şifreli olarak
 * Google Drive'a gider. Panel bunları YÖNETMEZ, yalnızca izler: host'taki
 * `/root/backup-scripts/offsite-report.py` her yedeğin sonunda ve saatte bir
 * `reports/offsite-backup.json` yazar.
 *
 * "Son başarılı yedek" dosyanın kendisinden gelir (Drive'daki ya da diskteki
 * en yeni kopya), systemd'den değil: açılıştan sonra systemd son sonucu
 * unutur, ama yedek dosyası oradadır.
 */

const REPORTS_DIR = process.env.REPORTS_DIR ?? "/app/reports";

/** Seçili sunucunun raporu; uzak sunucuda ajan okur. */
export function offsiteReport(): Promise<OffsiteReport> {
  return onHost("backup.offsiteReport", [], localOffsiteReport);
}

export async function localOffsiteReport(): Promise<OffsiteReport> {
  if (isMockMode()) return EMPTY_OFFSITE;
  const raw = await readFile(path.join(REPORTS_DIR, "offsite-backup.json"), "utf8")
    .then((text) => JSON.parse(text) as RawReport)
    .catch(() => null);
  return raw ? parseOffsiteReport(raw) : EMPTY_OFFSITE;
}
