/**
 * Panel dışı yedek raporu: gecikme hesabı ve bozuk/eksik rapora dayanıklılık.
 *
 * En kritik iddia: hiç yedek yokken yalnızca BAŞARISIZ bir koşu gecikme
 * sayılır — ilk koşusu henüz gelmemiş yeni bir iş kırmızı alarm üretmez.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { isOverdue, offsiteUnit, parseOffsiteReport, type RawJob } from "./offsite-report.ts";

const NOW = 1_800_000_000;

const job = (patch: Partial<RawJob> = {}): RawJob => ({
  id: "zfs",
  unit: "backup-zfs",
  target: "drive",
  intervalHours: 168,
  keep: 8,
  timerEnabled: true,
  result: "success",
  lastStartAt: null,
  lastEndAt: null,
  nextRunAt: null,
  lastSuccessAt: NOW - 3600,
  lastFile: "tank.zfs.gz",
  lastSize: 1,
  count: 1,
  totalSize: 1,
  ...patch,
});

describe("isOverdue", () => {
  it("aralığın 2 katı içindeki yedek gecikmiş değil", () => {
    assert.equal(isOverdue(job({ lastSuccessAt: NOW - 2 * 168 * 3600 + 60 }), NOW), false);
  });
  it("aralığın 2 katından eski yedek gecikmiş", () => {
    assert.equal(isOverdue(job({ lastSuccessAt: NOW - 2 * 168 * 3600 - 60 }), NOW), true);
  });
  it("hiç yedek yok, ilk koşu beklenmekte: gecikme değil", () => {
    assert.equal(isOverdue(job({ lastSuccessAt: null, result: null }), NOW), false);
  });
  it("hiç yedek yok ve son koşu başarısız: gecikmiş", () => {
    assert.equal(isOverdue(job({ lastSuccessAt: null, result: "failed" }), NOW), true);
  });
  it("zamanlayıcı kapalıysa gecikme sayılmaz", () => {
    assert.equal(isOverdue(job({ timerEnabled: false, lastSuccessAt: 0 }), NOW), false);
  });
});

describe("offsiteUnit", () => {
  it("yalnız sabit üç yedek birimini verir", () => {
    assert.equal(offsiteUnit("zfs"), "backup-zfs.service");
    assert.equal(offsiteUnit("db"), "backup-db.service");
  });
  it("bilinmeyen ya da nesne özelliği adlarını reddeder", () => {
    for (const id of ["ssh", "backup-zfs.service", "constructor", "__proto__", "toString", ""]) {
      assert.equal(offsiteUnit(id), null, id);
    }
  });
});

describe("parseOffsiteReport", () => {
  it("3 saatten eski rapor eskimiş sayılır", () => {
    assert.equal(parseOffsiteReport({ reportedAt: NOW - 3 * 3600 - 1, jobs: [] }, NOW).stale, true);
    assert.equal(parseOffsiteReport({ reportedAt: NOW - 60, jobs: [] }, NOW).stale, false);
  });
  it("ilerleme yalnız çalışan işte taşınır; log yoksa boş liste", () => {
    const running = parseOffsiteReport({ reportedAt: NOW, jobs: [job({ result: "running", progress: { bytes: 5, total: 10 } })] }, NOW);
    assert.deepEqual(running.jobs[0].progress, { bytes: 5, total: 10 });
    assert.deepEqual(running.jobs[0].log, []);
    const done = parseOffsiteReport({ reportedAt: NOW, jobs: [job({ progress: { bytes: 5, total: 10 } })] }, NOW);
    assert.equal(done.jobs[0].progress, null);
  });
  it("eksik alanlarla çökmez, bilinmeyen işleri atar", () => {
    const report = parseOffsiteReport({ jobs: [job(), { ...job(), id: "baska" as RawJob["id"] }] }, NOW);
    assert.equal(report.available, true);
    assert.equal(report.stale, true);
    assert.deepEqual(report.jobs.map((entry) => entry.id), ["zfs"]);
    assert.deepEqual(report.errors, []);
    assert.equal(report.drive, null);
  });
});
