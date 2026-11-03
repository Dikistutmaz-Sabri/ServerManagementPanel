"use client";

import { useEffect, useState } from "react";
import { Cloud, Database, HardDrive, MemoryStick, Play, Square } from "lucide-react";

import type { SystemState } from "@/lib/backup/overview";
import type { OffsiteJob, OffsiteJobId, OffsiteReport } from "@/lib/backup/offsite";
import { useFormat, useT } from "@/lib/i18n/client";
import { api, buttonClass, cardClass, formatBytes, primaryButtonClass } from "./client";
import { Notice, SectionHeader, StateBadge } from "./parts";

/**
 * Panel dışı yedekler (ZFS → Drive, SD imajı → Drive, veritabanı dökümü).
 * İşleri host'taki systemd timer'ları çalıştırır; panel `reports/offsite-backup.json`
 * raporunu gösterir ve "Şimdi çalıştır / Durdur" ile birimi başlatıp durdurur
 * (`/api/backup/offsite/[id]`). Rapor yoksa bölüm hiç görünmez — bu kurulum
 * her sunucuda yok.
 */

/** Bir iş çalışırken rapor 5 dakikada bir tazelenir; ekran daha sık bakar ki başlangıç/bitiş geç görünmesin. */
const RUNNING_REFRESH_MS = 30_000;

const ICONS: Record<OffsiteJobId, typeof Cloud> = { zfs: HardDrive, sd: MemoryStick, db: Database };

export function offsiteState(job: OffsiteJob): SystemState {
  if (job.result === "running") return "running";
  if (!job.timerEnabled) return "off";
  if (job.overdue || job.result === "failed") return "error";
  if (job.lastSuccessAt === null) return "warning";
  return "ok";
}

export function OffsiteSection({ report, onChanged }: { report: OffsiteReport; onChanged: () => void }) {
  const t = useT();
  const f = useFormat();
  const running = report.jobs.some((job) => job.result === "running");

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(onChanged, RUNNING_REFRESH_MS);
    return () => clearInterval(timer);
  }, [running, onChanged]);

  if (!report.available) return null;

  const drive = report.drive;
  const usedPct = drive?.total && drive.used !== null ? Math.min(100, (drive.used / drive.total) * 100) : null;

  return (
    <section className={cardClass}>
      <SectionHeader
        icon={Cloud}
        title={t("backup.offsite.title")}
        aside={
          report.reportedAt ? (
            <span className={`text-xs ${report.stale ? "text-warn" : "text-subtle"}`}>
              {t("backup.offsite.reportedAt", { time: f.relative(report.reportedAt * 1000) })}
            </span>
          ) : undefined
        }
      />
      <div className="space-y-4 p-5">
        <p className="text-sm text-subtle">{t("backup.offsite.intro")}</p>

        {report.stale && <Notice tone="warn">{t("backup.offsite.stale")}</Notice>}
        {report.errors.length > 0 && (
          <Notice tone="error">
            <ul className="list-disc space-y-0.5 pl-4">
              {report.errors.map((error) => (
                <li key={error} className="break-words">
                  {error}
                </li>
              ))}
            </ul>
          </Notice>
        )}

        <div className="grid gap-4 md:grid-cols-3">
          {report.jobs.map((job) => (
            <OffsiteCard key={job.id} job={job} onChanged={onChanged} />
          ))}
        </div>

        {drive && drive.total !== null && (
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="font-medium">{t("backup.offsite.drive")}</span>
              <span className="text-subtle tabular-nums">
                {t("backup.offsite.driveUsage", {
                  used: formatBytes(drive.used),
                  total: formatBytes(drive.total),
                  free: formatBytes(drive.free),
                })}
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line" role="img" aria-label={t("backup.offsite.drive")}>
              <div
                className={`h-full rounded-full ${usedPct !== null && usedPct > 90 ? "bg-danger" : "bg-brand/70"}`}
                style={{ width: `${Math.max(1, usedPct ?? 0)}%` }}
              />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function OffsiteCard({ job, onChanged }: { job: OffsiteJob; onChanged: () => void }) {
  const t = useT();
  const f = useFormat();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = offsiteState(job);
  const running = job.result === "running";

  const control = async (action: "run" | "stop") => {
    if (action === "stop" && !confirm(t("backup.offsite.confirmStop", { name: t(`backup.offsite.job.${job.id}`) }))) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/backup/offsite/${job.id}`, "POST", { action });
      // Rapor birim başlayınca/bitince host'ta tazelenir; birkaç saniye sonra oku.
      setTimeout(onChanged, 4000);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };
  const Icon = ICONS[job.id];
  const border =
    state === "error" ? "border-danger/50" : state === "warning" ? "border-warn/50" : state === "ok" ? "border-ok/40" : "border-line";

  return (
    <section className={`flex flex-col rounded-lg border bg-surface p-4 ${border}`}>
      <div className="flex items-center gap-2">
        <Icon className="size-5 text-subtle" aria-hidden />
        <h3 className="flex-1 font-semibold">{t(`backup.offsite.job.${job.id}`)}</h3>
        <StateBadge state={state} />
      </div>
      <p className="mt-1 text-xs text-subtle">
        {t(job.target === "drive" ? "backup.offsite.targetDrive" : "backup.offsite.targetLocal")}
      </p>

      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-subtle">{t("backup.card.lastSuccess")}</dt>
        <dd className="text-right">{job.lastSuccessAt ? f.relative(job.lastSuccessAt * 1000) : t("backup.card.none")}</dd>
        <dt className="text-subtle">{t("backup.card.next")}</dt>
        <dd className="text-right">{job.timerEnabled && job.nextRunAt ? f.dateTime(job.nextRunAt * 1000) : t("backup.offsite.timerOff")}</dd>
        <dt className="text-subtle">{t("backup.card.size")}</dt>
        <dd className="text-right">{formatBytes(job.lastSize)}</dd>
        <dt className="text-subtle">{t("backup.offsite.copies")}</dt>
        <dd className="text-right tabular-nums">
          {job.count === null ? "—" : t("backup.offsite.copiesValue", { count: job.count, keep: job.keep })}
        </dd>
      </dl>

      {job.lastFile && (
        <p className="mt-2 truncate font-mono text-xs text-subtle" title={job.lastFile}>
          {job.lastFile}
        </p>
      )}
      {running && job.lastStartAt && (
        <p className="mt-2 text-xs text-subtle">{t("backup.offsite.runningSince", { time: f.relative(job.lastStartAt * 1000) })}</p>
      )}
      {running && job.progress && <ProgressBar progress={job.progress} />}
      {job.result === "failed" && <p className="mt-2 text-xs text-danger">{t("backup.offsite.failed")}</p>}
      {job.overdue && <p className="mt-2 text-xs text-danger">{t("backup.offsite.overdue")}</p>}
      {error && <p className="mt-2 break-words text-xs text-danger">{error}</p>}

      {job.log.length > 0 && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer text-subtle">{t("backup.offsite.log")}</summary>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-line/40 p-2 font-mono text-[11px]">
            {job.log.join("\n")}
          </pre>
        </details>
      )}

      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        {running ? (
          <button type="button" disabled={busy} onClick={() => void control("stop")} className={buttonClass}>
            <Square className="size-4" aria-hidden /> {t("backup.offsite.stop")}
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={() => void control("run")} className={primaryButtonClass}>
            <Play className="size-4" aria-hidden /> {t("backup.actions.runNow")}
          </button>
        )}
      </div>
    </section>
  );
}

function ProgressBar({ progress }: { progress: NonNullable<OffsiteJob["progress"]> }) {
  const t = useT();
  const pct = progress.total ? Math.min(100, (progress.bytes / progress.total) * 100) : null;
  return (
    <div className="mt-2">
      <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={pct === null ? undefined : Math.round(pct)}>
        <div className={`h-full rounded-full bg-brand ${pct === null ? "w-1/3 animate-pulse" : ""}`} style={pct === null ? undefined : { width: `${Math.max(1, pct)}%` }} />
      </div>
      <p className="mt-1 text-xs tabular-nums text-subtle">
        {pct === null
          ? t("backup.offsite.progressBytes", { done: formatBytes(progress.bytes) })
          : t("backup.offsite.progress", { pct: Math.floor(pct), done: formatBytes(progress.bytes), total: formatBytes(progress.total) })}
      </p>
    </div>
  );
}
