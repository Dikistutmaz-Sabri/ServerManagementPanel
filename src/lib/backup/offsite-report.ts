/**
 * Panel dışı yedek raporunun tipleri ve ayrıştırması — saf; okuma `offsite.ts`'te.
 * Ayrı dosya: birim testi `@/` takma adı ve `server-only` olmadan yüklesin.
 */

/** Rapor bu süreden eskiyse betik/timer çalışmıyor demektir (saatlik timer). */
const REPORT_STALE_SECONDS = 3 * 3600;

export type OffsiteJobId = "zfs" | "sd" | "db";

/** Çalışan koşunun ilerlemesi: kaynaktan okunan bayt / tahmini toplam (bilinmiyorsa null). */
export type OffsiteProgress = { bytes: number; total: number | null };

export type OffsiteJob = {
  id: OffsiteJobId;
  unit: string;
  target: "drive" | "local";
  intervalHours: number;
  keep: number;
  timerEnabled: boolean;
  /** systemd'nin bildiği son koşu; açılıştan beri hiç çalışmadıysa null. */
  result: "success" | "failed" | "running" | null;
  lastStartAt: number | null;
  lastEndAt: number | null;
  nextRunAt: number | null;
  lastSuccessAt: number | null;
  lastFile: string | null;
  lastSize: number | null;
  /** Saklanan kopya sayısı; liste okunamadıysa null. */
  count: number | null;
  totalSize: number | null;
  /** Yalnız koşu sırasında; ZFS/SD için gzip'in okuduğu bayt. */
  progress: OffsiteProgress | null;
  /** systemd günlüğünün son satırları (rapor betiği gürültüyü ayıklar). */
  log: string[];
  /** Son başarılı yedek beklenen aralığın 2 katından eski (ya da hiç yok ve ilk koşu geçti). */
  overdue: boolean;
};

export type OffsiteReport = {
  available: boolean;
  reportedAt: number | null;
  stale: boolean;
  jobs: OffsiteJob[];
  drive: { total: number | null; used: number | null; free: number | null } | null;
  errors: string[];
};

export const EMPTY_OFFSITE: OffsiteReport = {
  available: false,
  reportedAt: null,
  stale: false,
  jobs: [],
  drive: null,
  errors: [],
};

export type RawJob = Omit<OffsiteJob, "overdue" | "progress" | "log"> & {
  progress?: OffsiteProgress | null;
  log?: string[];
};
export type RawReport = { reportedAt?: number; jobs?: RawJob[]; drive?: OffsiteReport["drive"]; errors?: string[] };

const JOB_IDS: readonly OffsiteJobId[] = ["zfs", "sd", "db"];

/**
 * Panelin başlatıp durdurabileceği birimler — SABİT liste. Birim adı istekten
 * asla alınmaz: helper `service.start` her birimi başlatabilir, bu uç ise
 * yalnız bu üç yedeği.
 */
const OFFSITE_UNITS: Record<OffsiteJobId, string> = {
  zfs: "backup-zfs.service",
  sd: "backup-sd.service",
  db: "backup-db.service",
};

export function offsiteUnit(id: string): string | null {
  return Object.hasOwn(OFFSITE_UNITS, id) ? OFFSITE_UNITS[id as OffsiteJobId] : null;
}

/** Gecikme: zamanlayıcı açık ve son başarılı yedek aralığın 2 katından eski. */
export function isOverdue(job: RawJob, now: number): boolean {
  if (!job.timerEnabled) return false;
  const window = job.intervalHours * 2 * 3600;
  if (job.lastSuccessAt !== null) return now - job.lastSuccessAt > window;
  // Hiç yedek yok: ilk koşu zamanı geçtiyse ve o koşu bittiyse gecikmiş say.
  return job.result === "failed";
}

export function parseOffsiteReport(raw: RawReport, now = Math.floor(Date.now() / 1000)): OffsiteReport {
  const jobs = (raw.jobs ?? [])
    .filter((job) => JOB_IDS.includes(job.id))
    .map((job) => ({
      ...job,
      progress: job.result === "running" ? (job.progress ?? null) : null,
      log: Array.isArray(job.log) ? job.log : [],
      overdue: isOverdue(job, now),
    }));
  return {
    available: true,
    reportedAt: raw.reportedAt ?? null,
    stale: raw.reportedAt === undefined || now - raw.reportedAt > REPORT_STALE_SECONDS,
    jobs,
    drive: raw.drive ?? null,
    errors: raw.errors ?? [],
  };
}
