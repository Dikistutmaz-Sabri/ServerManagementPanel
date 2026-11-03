import { backupGuard, fail, invalid, readBody, record } from "@/lib/backup/http";
import { offsiteUnit } from "@/lib/backup/offsite";
import { callHelper } from "@/lib/host/helper";
import { serverT } from "@/lib/i18n/runtime";

export const dynamic = "force-dynamic";

/**
 * Panel dışı yedeği (ZFS → Drive, SD imajı, DB dökümü) başlat/durdur.
 *
 * Birim adı `offsiteUnit()`'in sabit listesinden gelir, istekten değil.
 * Servisler `Type=exec` olduğu için `systemctl start` yedeği beklemeden döner;
 * ilerleme ve sonuç host'taki raporla (`reports/offsite-backup.json`) gelir.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await backupGuard(request);
  if (!guard.ok) return guard.response;

  const unit = offsiteUnit((await params).id);
  if (!unit) return fail(serverT("api.backup.offsiteUnknown"), 404);

  const body = await readBody(request);
  const action = body?.action;
  if (action !== "run" && action !== "stop") return invalid();

  const user = guard.session.user;
  const response = await callHelper(action === "run" ? "service.start" : "service.stop", { unit }, {
    username: user.username,
    userId: user.id,
  });
  record(guard, `backup.offsite.${action}`, unit, { targetType: "systemd_unit", targetId: unit, ok: response.ok });

  if (!response.ok) {
    return Response.json(
      { error: response.error ?? response.stderr ?? serverT("api.backup.offsiteHelper"), hint: response.hint },
      { status: 502 },
    );
  }
  return Response.json({ ok: true }, { status: 202 });
}
