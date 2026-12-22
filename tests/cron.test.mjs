// Cron de recordatorios (scripts/cron.ts, directo contra la base, sin Vercel), aviso de ntfy e IP real por el proxy.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { buildBookingNotices, buildNotice, buildPushNotice, describeBillingLine, describePushLine, describeSentEmails } from "../scripts/cron.ts";
import { cedulaFor } from "./helpers/cedula.mjs";
import { viaProxy as signedProxy } from "./helpers/proxy.mjs";

const BASE = process.env.TEST_API_URL ?? "http://localhost:4100/api";
const PROXY_SECRET = process.env.PROXY_SECRET;
let failures = 0;
const ok = (cond, label, extra) => {
  if (cond) console.log("  ✓", label);
  else {
    failures++;
    console.log("  ✗", label, extra === undefined ? "" : JSON.stringify(extra).slice(0, 300));
  }
};
const sql = (query) =>
  execFileSync("psql", [process.env.TEST_DATABASE_URL, "-qAtc", query], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

console.log("La API ya no hace el trabajo del cron");
let r = await fetch(`${BASE}/cron/run`, { method: "POST", headers: { "X-Requested-With": "fetch" } });
ok(r.status === 404, "POST /api/cron/run ya no existe", r.status);

// scripts/cron.ts completo, contra la base de pruebas y un ntfy de mentira (sin Gmail: los correos quedan en cola).
const received = [];
const ntfy = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    received.push(JSON.parse(body));
    res.end("{}");
  });
});
await new Promise((resolve) => ntfy.listen(0, "127.0.0.1", resolve));
const runScript = (extraEnv = {}) =>
  new Promise((resolve) => {
    let output = "";
    const child = spawn(process.execPath, ["scripts/cron.ts"], {
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        NODE_ENV: "test",
        DATABASE_URL: process.env.TEST_DATABASE_URL,
        DATABASE_SSL: "false",
        FRONTEND_URL: "https://agendo.example",
        LOCAL_STORAGE_DIR: process.env.LOCAL_STORAGE_DIR,
        NTFY_TOPIC: "agendo-pruebas",
        NTFY_SERVER: `http://127.0.0.1:${ntfy.address().port}`,
        APP_URL: "https://agendo.example",
        ...extraEnv,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("exit", (code) => resolve({ code, output }));
  });
const lastRun = () => JSON.parse(sql("select json_build_object('ranAt', ran_at, 'report', report) from cron_runs order by ran_at desc limit 1") || "null");

// Los recordatorios no salen entre las 21:00 y las 7:00 del negocio: la prueba no puede depender de la
// hora a la que se ejecuta. El negocio de Jhordan pasa a una zona en la que ahora es mediodía y tiene
// una cita confirmada a las 14:00, agendada hace días.
const offset = ((12 - new Date().getUTCHours() + 36) % 24) - 12;
const noonZone = offset === 0 ? "UTC" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
sql(`update businesses set timezone = '${noonZone}' where slug = 'jhordan'`);
sql(`insert into professionals (business_id, display_name) select id, 'Agenda del cron' from businesses where slug = 'jhordan'`);
sql(`insert into appointments (business_id, client_id, service_id, professional_id, date, start_time, end_time, status, price, scheduled_at)
     select b.id,
            (select id from clients where business_id = b.id and email <> '' order by name limit 1),
            (select id from services where business_id = b.id order by name limit 1),
            (select id from professionals where business_id = b.id and display_name = 'Agenda del cron'),
            (now() at time zone '${noonZone}')::date, '14:00', '14:30', 'confirmed', 0, now() - interval '3 days'
       from businesses b where b.slug = 'jhordan'`);

// Un aviso de la campana del panel de hace 31 días (spec 014): el cron lo borra.
const oldPanelNotice = sql(
  `insert into panel_notices (business_id, kind, data, created_at)
   select id, 'evening_summary', '{"date": "2026-01-01", "count": 1}', now() - interval '31 days' from businesses where slug = 'jhordan' returning id`,
).split("\n")[0];

console.log("Cron directo contra la base");
const queuedBefore = Number(sql("select count(*) from notifications where status = 'queued'"));
const remindersBefore = Number(sql("select count(*) from notifications where type = 'appointment_reminder'"));
// Las copias de los recordatorios al profesional (decisión del 2026-10-13) también quedan en cola.
const reminderCopies = () => Number(sql("select count(*) from notifications where type = 'appointment_copy' and dedupe_key like 'reminder:%'"));
const copiesBefore = reminderCopies();
let run = await runScript();
let first = lastRun();
const remindersAfter = Number(sql("select count(*) from notifications where type = 'appointment_reminder'"));
ok(run.code === 0 && first?.report.since === null, "primera ejecución: termina bien y queda en cron_runs", run.output.slice(-300));
ok(first?.report.reminders > 0 && first.report.reminders === remindersAfter - remindersBefore, "pone en cola los recordatorios de las citas próximas", [first?.report.reminders, remindersAfter - remindersBefore]);
// Los primeros días del mes la pasada también pone en cola los informes mensuales: se cuentan, así la prueba no
// depende del día.
ok(
  Number(sql("select count(*) from notifications where status = 'queued'")) ===
    queuedBefore + first.report.reminders + reminderCopies() - copiesBefore + (first.report.monthlyReports ?? 0),
  "sin Gmail no envía nada: todo sigue en cola (recordatorios, sus copias y los informes del mes)",
);
ok(
  /Recordatorios: \d+ · invitaciones de calendario: \d+ · recordatorios de pago: \d+ · informes mensuales: \d+ · lista de espera: \d+ · encuestas: \d+ · controles: \d+ · reservas por la página: \d+ · pacientes nuevos del panel: \d+ · citas del panel: \d+ · series del panel: \d+ · series canceladas: \d+ · cambios de estado: \d+ · cambios de cuenta: \d+ · importaciones: \d+ · enviados/.test(run.output) &&
    // Los recordatorios del comprobante de pago (spec 039) y el cobro de las mensualidades (spec 029): sólo cifras.
    /· mensualidades: cobros \d+ · recordatorios \d+ · comprobantes \d+ \(borrados, más de 3 meses: \d+\)/.test(run.output) &&
    !/@/.test(run.output),
  "el registro (público en GitHub) sólo lleva cifras, ningún email",
  run.output.slice(-300),
);
// Además del de Gmail, los avisos de las reservas y los pacientes nuevos de los datos demo (recién creados) y,
// según la hora a la que corra la prueba, a qué negocios salió el resumen de las 8 o el de la mañana (spec 021).
const gmailNotice = received.find((n) => /no tiene acceso a Gmail/.test(n.title));
ok(
  gmailNotice?.priority === 4 &&
    received.every(
      (n) =>
        n === gmailNotice ||
        /^Agenda360: (reserva online|más reservas online|nueva cita|más citas|nuevo paciente|más pacientes nuevos|recordatorios de citas por cerrar enviados)$/.test(n.title),
    ),
  "avisa que faltan las credenciales de Gmail",
  received.map((n) => n.title),
);
ok(
  /avisos en la app: enviados 0 · fallidos 0 · aparatos dados de baja 0 \(sin envío: faltan VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY\)/.test(run.output) &&
    first.report.push?.sent === 0,
  "la línea suma los avisos en la app (spec 013): sin claves VAPID dice que no los envía",
  run.output.slice(-300),
);
ok(
  typeof first.report.push?.purged?.messages === "number" && typeof first.report.push?.purged?.devices === "number",
  "el registro anota lo que borró la limpieza de los avisos en la app",
  first.report.push,
);
ok(
  / · avisos del panel: \d+ \(borrados, más de 30 días: \d+\) · avisos en la app: /.test(run.output) &&
    first.report.panelNotices?.created === Number(sql("select count(*) from panel_notices")) &&
    first.report.panelNotices?.purged >= 1 &&
    sql(`select count(*) from panel_notices where id = '${oldPanelNotice}'`) === "0",
  "y los de la campana del panel (spec 014): cuántos guardó y que borra los de más de 30 días",
  [first.report.panelNotices, run.output.slice(-400)],
);
run = await runScript();
let second = lastRun();
ok(run.code === 0 && second.report.reminders === 0 && Math.abs(Date.parse(second.report.since) - Date.parse(first.ranAt)) < 1000, "la siguiente cuenta desde la anterior y no repite recordatorios", second.report);
sql("update businesses set timezone = 'America/Guayaquil' where slug = 'jhordan'");

sql("update notifications set status = 'sent', sent_at = now() where id = (select id from notifications where status = 'queued' order by created_at limit 1)");
await runScript();
ok(lastRun().report.sentSinceLastRun === 1, "cuenta los correos que la API envió al momento", lastRun().report);
const detail = lastRun().report.sentEmails;
ok(detail.length === 1 && /^[^@]{0,2}\*\*\*@/.test(detail[0].to) && detail[0].type, "y guarda cuál fue, con el destinatario enmascarado", detail);
await runScript();
ok(lastRun().report.sentSinceLastRun === 0, "y no los vuelve a contar", lastRun().report);

// El registro del cron se borra cada lunes al mediodía, hora de Ecuador (2026-10-19): la primera pasada
// desde las 12:00 borra todas las de antes. El último lunes a las 12:00, calculado aparte de la API:
const cutoff = `(select max(t) from (select (d::date + time '12:00') at time zone 'America/Guayaquil' as t
  from generate_series(current_date - 9, current_date + 1, interval '1 day') as d) as v
  where t <= now() and extract(isodow from t at time zone 'America/Guayaquil') = 1)`;
sql(`insert into cron_runs (ran_at, report) values (${cutoff} - interval '1 minute', '{"prueba": "11:59"}'), (${cutoff} + interval '1 minute', '{"prueba": "12:01"}')`);
await runScript();
const kept = sql("select string_agg(report->>'prueba', ',' order by ran_at) from cron_runs where report ? 'prueba'");
ok(kept === "12:01", "se borran las pasadas de antes del lunes a las 12:00 (la de las 11:59) y queda la de las 12:01", kept);
ok(Number(sql(`select count(*) from cron_runs where ran_at < ${cutoff}`)) === 0 && lastRun().report.sentSinceLastRun === 0, "nada de antes del lunes al mediodía; la última pasada sigue ahí", lastRun().report);
// Y devuelve el espacio (2026-10-27): antes guardaba la pasada nueva y después borraba, y la tabla seguía
// ocupando lo de toda la semana. Una semana de pasadas, todas de antes del lunes a las 12:00, de ~1,3 KB.
sql("delete from cron_runs");
sql(`insert into cron_runs (ran_at, report)
     select ${cutoff} - make_interval(mins => i),
            jsonb_build_object('prueba', 'semana', 'relleno', (select string_agg(md5(i::text || '-' || j::text), '') from generate_series(1, 40) j))
       from generate_series(1, 1500) i`);
const heapBefore = Number(sql("select pg_relation_size('cron_runs')"));
await runScript();
const heapAfter = Number(sql("select pg_relation_size('cron_runs')"));
ok(
  heapBefore > 1_000_000 && heapAfter <= 16_384,
  `la tabla devuelve el espacio: de ${Math.round(heapBefore / 1024)} KB a ${Math.round(heapAfter / 1024)} KB`,
  { heapBefore, heapAfter },
);
const cronLog = lastRun().report.cronLog;
ok(
  Number(sql("select count(*) from cron_runs")) === 1 && cronLog?.deleted === 1500 && cronLog?.vacuumed === true,
  "queda sólo la pasada nueva, que anota las 1.500 borradas y el VACUUM",
  cronLog,
);
await runScript();
ok(lastRun().report.cronLog === undefined, "la pasada siguiente no borra nada ni vuelve a hacer VACUUM", lastRun().report.cronLog);

console.log("Una limpieza que falla no corta la pasada (spec 070)");
// El archivo de un comprobante de hace 4 meses es una carpeta: borrarlo falla, como con el almacenamiento caído.
const brokenPath = `demo/cron-falla-${Date.now()}`;
const brokenDir = join(process.env.LOCAL_STORAGE_DIR, "comprobantes", brokenPath);
mkdirSync(brokenDir, { recursive: true });
const oldReceipt = sql(
  `with a as (insert into appointments (business_id, client_id, service_id, professional_id, date, start_time, end_time, status, price)
     select b.id,
            (select id from clients where business_id = b.id order by name limit 1),
            (select id from services where business_id = b.id order by name limit 1),
            (select id from professionals where business_id = b.id and display_name = 'Agenda del cron'),
            ((now() - interval '4 months') at time zone '${noonZone}')::date, '10:00', '10:30', 'confirmed', 0
       from businesses b where b.slug = 'jhordan' returning id, business_id)
   insert into payment_receipts (business_id, appointment_id, file_name, content_type, size_bytes, storage_path, status)
   select business_id, id, 'viejo.png', 'image/png', 10, '${brokenPath}', 'ready' from a returning id`,
).split("\n")[0];
const runsBefore = Number(sql("select count(*) from cron_runs"));
received.length = 0;
run = await runScript();
const broken = lastRun().report;
ok(run.code === 0 && Number(sql("select count(*) from cron_runs")) === runsBefore + 1, "con una limpieza fallando, la pasada termina y guarda su registro", run.output.slice(-600));
ok(
  broken.cleanupFailures?.length === 1 &&
    broken.cleanupFailures[0] === "comprobantes viejos" &&
    broken.receiptsPurged === 0 &&
    broken.push &&
    broken.analytics?.status !== "failed" &&
    broken.databaseStats?.status !== "failed",
  "el informe nombra la limpieza que falló y el cron siguió con los avisos, la analítica y la foto de la base",
  { failures: broken.cleanupFailures, analytics: broken.analytics?.status, databaseStats: broken.databaseStats?.status },
);
ok(
  received.some((n) => /Limpiezas que fallaron[^\n]*comprobantes viejos/.test(n.message ?? "")),
  "y avisa por ntfy, para que no pase inadvertida",
  received.map((n) => n.title),
);
ok(/limpiezas que fallaron: comprobantes viejos/.test(run.output), "la línea del cron la nombra", run.output.slice(-600));
ok(sql(`select count(*) from payment_receipts where id = '${oldReceipt}'`) === "1", "el comprobante queda para la próxima pasada");
rmSync(brokenDir, { recursive: true, force: true });
run = await runScript();
ok(
  run.code === 0 && sql(`select count(*) from payment_receipts where id = '${oldReceipt}'`) === "0" && lastRun().report.cleanupFailures === undefined,
  "en la pasada siguiente, ya sin la falla, se borra y no hay limpiezas fallidas",
  lastRun().report.cleanupFailures,
);

console.log("Alerta de intentos fallidos");
received.length = 0;
for (let i = 0; i < 10; i++) {
  await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "fetch", ...signedProxy(`198.51.100.${i + 1}`) },
    body: JSON.stringify({ email: "ricardo@demo.com", password: `mala-${i}`, remember: false }),
  });
}
run = await runScript();
const alert = received.find((n) => /intentos de adivinar/.test(n.title));
ok(alert && alert.priority === 4 && /ri\*\*\*@demo\.com: 10 intentos fallidos/.test(alert.message), "10 intentos fallidos en una hora: aviso por ntfy con el email enmascarado", alert);
ok(!/@/.test(run.output) && /alertas de seguridad: 1/.test(run.output), "el registro público no muestra la cuenta", run.output.slice(-400));
received.length = 0;
await runScript();
ok(!received.some((n) => /intentos de adivinar/.test(n.title)), "sin intentos nuevos no repite la alerta", received);

received.length = 0;
run = await runScript({ DATABASE_URL: "" });
ok(run.code === 1 && received.length === 1 && received[0].priority === 5 && /DATABASE_URL/.test(received[0].message), "sin base de datos: aviso urgente y el job falla", received[0]);
ntfy.close();

console.log("Aviso de ntfy");
const base = { reminders: 0, sentSinceLastRun: 0, sentEmails: [], since: null, pending: 0, durationMs: 10 };
const emails = (patch) => ({ sent: 0, retrying: 0, failed: 0, skipped: 0, waiting: 0, errors: [], ...patch });
const sentEmail = (type, to, clientName = null, date = null, startTime = null, businessName = "Dra. Nadia", appointmentId = null) => ({
  type,
  to,
  clientName,
  date,
  startTime,
  businessName,
  appointmentId,
});
const sample = [
  sentEmail("appointment_reminder", "ma***@gmail.com", "María L.", "2026-10-07", "10:00", "Dra. Nadia", "a1"),
  sentEmail("booking_received", "dr***@gmail.com", "Carlos M.", "2026-10-10", "09:00", "Dra. Nadia", "a2"),
  sentEmail("appointment_reminder", "ju***@hotmail.com", "Juan P.", "2026-10-07", "11:30", "Dra. Nadia", "a3"),
  sentEmail("plan_change_requested", "jh***@gmail.com", null, null, null, null),
];
ok(buildNotice({ ...base, emails: emails() }) === null, "sin novedades no avisa");
let notice = buildNotice({ ...base, reminders: 2, sentSinceLastRun: 4, sentEmails: sample, emails: emails({ sent: 2 }) });
ok(notice?.priority === 2 && notice.title === "Agenda360: 4 correos enviados" && notice.click === "/admin/activity", "correos enviados: aviso discreto que abre la actividad", notice);
const message = notice?.message ?? "";
ok(
  message.startsWith(
    "Recordatorios de cita · 2\n• Dra. Nadia · mié 7 oct 10:00 · María L. → ma***@gmail.com\n• Dra. Nadia · mié 7 oct 11:30 · Juan P. → ju***@hotmail.com",
  ),
  "agrupa por tipo (primero los recordatorios): negocio, cuándo, de quién y a qué correo salió",
  message,
);
ok(
  message.includes("Aviso de nueva reserva (al negocio) · 1\n• Dra. Nadia · reserva de Carlos M. para el sáb 10 oct 09:00 → dr***@gmail.com") &&
    message.includes("Solicitud de cambio de plan · 1\n• jh***@gmail.com"),
  "cada tipo con su descripción y su destinatario",
  message,
);
ok(!/[^*]@/.test(message) && !/María L[a-z]|Juan P[a-z]/.test(message), "los datos de los pacientes, a medias (ntfy lo lee quien conozca el tema)", message);

const withCopies = [
  sentEmail("appointment_confirmed", "pa***@gmail.com", "Pablo R.", "2026-10-14", "16:30", "Mente Abierta", "c1"),
  sentEmail("appointment_copy", "dr***@gmail.com", "Pablo R.", "2026-10-14", "16:30", "Mente Abierta", "c1"),
  sentEmail("appointment_cancelled", "pa***@gmail.com", "Pablo R.", "2026-10-14", "16:30", "Mente Abierta", "c1"),
  sentEmail("appointment_copy", "dr***@gmail.com", "Pablo R.", "2026-10-14", "16:30", "Mente Abierta", "c1"),
  sentEmail("appointment_copy", "dr***@gmail.com", "Ana T.", "2026-10-15", "09:00", "Mente Abierta", "c2"),
];
const copyLines = describeSentEmails(withCopies, 5).join("\n");
ok(
  copyLines.includes("Cita confirmada · 1\n• Mente Abierta · mié 14 oct 16:30 · Pablo R. → pa***@gmail.com · copia: dr***@gmail.com") &&
    copyLines.includes("Cita cancelada · 1\n• Mente Abierta · mié 14 oct 16:30 · Pablo R. → pa***@gmail.com · copia: dr***@gmail.com"),
  "la copia al profesional va en la línea del email al paciente (cada una con el suyo)",
  copyLines,
);
ok(
  copyLines.includes("Copia al profesional · 1\n• Mente Abierta · jue 15 oct 09:00 · Ana T. → dr***@gmail.com") && !/Copias al profesional/.test(copyLines),
  "sólo va aparte la copia cuyo email al paciente no está en esta tanda",
  copyLines,
);
const seriesEmails = [
  sentEmail("appointment_series", "an***@gmail.com", "Ana T.", "2026-10-20", "10:00", "Mente Abierta", "s1"),
  sentEmail("appointment_copy", "dr***@gmail.com", "Ana T.", "2026-10-20", "10:00", "Mente Abierta", "s1"),
  sentEmail("appointment_series_cancelled", "an***@gmail.com", "Ana T.", "2026-11-03", "10:00", "Mente Abierta", "s3"),
  sentEmail("appointment_copy", "dr***@gmail.com", "Ana T.", "2026-11-03", "10:00", "Mente Abierta", "s3"),
];
const seriesLines = describeSentEmails(seriesEmails, 4).join("\n");
ok(
  seriesLines.includes("Serie de citas · 1\n• Mente Abierta · mar 20 oct 10:00 · Ana T. → an***@gmail.com · copia: dr***@gmail.com") &&
    seriesLines.includes("Serie de citas cancelada · 1\n• Mente Abierta · mar 3 nov 10:00 · Ana T. → an***@gmail.com · copia: dr***@gmail.com") &&
    !/Copia al profesional/.test(seriesLines),
  "las series (spec 011): «Serie de citas» y «Serie de citas cancelada», con su copia en la misma línea",
  seriesLines,
);
ok(
  describeSentEmails(sample.slice(0, 1), 45).at(-1) === "…y 44 más (detalle en el panel: Actividad → Emails).",
  "si son muchos, dice cuántos faltan",
);
notice = buildNotice({ ...base, sentSinceLastRun: 1, sentEmails: sample.slice(0, 1), emails: emails({ retrying: 1, errors: ["Gmail: 454 Too many login attempts"] }) });
ok(notice?.priority === 3 && /1 correo no se pudo enviar/.test(notice.title) && /Too many login attempts/.test(notice.message), "reintentos: aviso normal con el error", notice);
ok(/Sí se enviaron \(1\):\n\nRecordatorio de cita · 1\n• Dra\. Nadia · mié 7 oct 10:00/.test(notice?.message ?? ""), "y también lista los que sí salieron", notice?.message);
notice = buildNotice({ ...base, pending: 4, emails: emails({ failed: 2, retrying: 1, errors: ["invalid_grant"] }) });
ok(notice?.priority === 4 && /3 correos no se pudieron enviar/.test(notice.title) && /No se enviarán.*2/.test(notice.message) && /Siguen en cola: 4/.test(notice.message), "fallos definitivos: prioridad alta", notice);
ok(buildNotice({ ...base, emails: emails() }, { gmailConfigured: false }) === null, "sin Gmail pero sin nada en cola: no avisa");
// Spec 015: el cupo de Gmail. Los que esperan van en la línea del aviso, pero solos no avisan (eso lo hace la API, una vez al día).
ok(buildNotice({ ...base, pending: 6, emails: emails({ waiting: 6 }) }) === null, "sólo con emails esperando el cupo de Gmail: no avisa en cada pasada");
notice = buildNotice({ ...base, pending: 6, sentSinceLastRun: 1, sentEmails: sample.slice(0, 1), emails: emails({ sent: 1, waiting: 6 }) });
ok(/Esperan el cupo diario de Gmail: 6 \(salen en cuanto haya cupo, sin perderse\)/.test(notice?.message ?? ""), "con envíos, dice cuántos esperan el cupo de Gmail", notice?.message);
ok(!/cupo/.test(buildNotice({ ...base, sentSinceLastRun: 1, sentEmails: sample.slice(0, 1), emails: emails({ sent: 1 }) })?.message ?? ""), "sin nadie esperando, no habla del cupo");

console.log("Avisos en la app que no salen (spec 013)");
const pushReport = (patch) => ({ queued: 0, sent: 0, retrying: 0, failed: 0, removedDevices: 0, errors: [], ...patch });
ok(buildPushNotice({ ...base, emails: emails() }) === null && buildPushNotice({ ...base, emails: emails(), push: pushReport() }) === null, "sin avisos fallidos no dice nada");
ok(buildPushNotice({ ...base, emails: emails(), push: pushReport({ sent: 3, failed: 2 }) }) === null, "si alguno salió, tampoco (un aparato suelto puede fallar)");
const pushNotice = buildPushNotice({ ...base, emails: emails(), push: pushReport({ failed: 4, errors: ["fcm.googleapis.com, 403"] }) });
ok(
  pushNotice?.title === "Agenda360: los avisos en la app no salen" &&
    pushNotice.message === "Fallaron 4 avisos en esta pasada (servicio: fcm.googleapis.com, 403). Revisa las claves VAPID en Vercel, Lambda y GitHub." &&
    pushNotice.priority === 4 && pushNotice.click === "/admin/activity",
  "si fallan y no sale ninguno: «los avisos en la app no salen», con el servicio y el código",
  pushNotice,
);
ok(
  describePushLine({ ...base, push: pushReport({ sent: 1, failed: 2, removedDevices: 3 }) }) === " · avisos en la app: enviados 1 · fallidos 2 · aparatos dados de baja 3" &&
    describePushLine(base) === "",
  "la línea del registro: sólo cifras",
);

console.log("Las mensualidades en el registro y en ntfy (spec 029)");
ok(
  describeBillingLine({ ...base, billing: { charges: 2, reminders: 1, receipts: 3, receiptsPurged: null } }) ===
    " · mensualidades: cobros 2 · recordatorios 1 · comprobantes 3 (borrados, más de 3 meses: sin almacenamiento)" && describeBillingLine(base) === "",
  "la línea del registro: sólo cifras",
);
const billingNotice = { title: "Agenda360: comprobante de mensualidad", message: "Centro\nMensualidad de noviembre: $9,99", priority: 3, tags: ["receipt"], click: "/admin/billing" };
const billingNotices = buildBookingNotices({ billing: { charges: 0, reminders: 0, receipts: 12, receiptsPurged: 0 }, billingReceiptNotices: Array.from({ length: 10 }, () => billingNotice) });
ok(
  billingNotices.length === 11 && /…y 2 comprobantes más de mensualidades por revisar/.test(billingNotices.at(-1)?.message ?? "") &&
    billingNotices.every((notice) => !/Centro/.test(notice.title)),
  "un ntfy por comprobante (hasta 10) y otro con cuántos faltan, sin el negocio en el título",
  billingNotices.at(-1),
);

console.log("IP real por el proxy del frontend");
const lookup = (headers) =>
  fetch(`${BASE}/public/businesses/jhordan/clients/lookup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "fetch", ...headers },
    body: JSON.stringify({ documentId: cedulaFor("proxy") }),
  }).then((res) => res.status);
const viaProxy = (ip, secret = PROXY_SECRET) => signedProxy(ip, secret);
const statuses = [];
for (let i = 0; i < 31; i++) statuses.push(await lookup(viaProxy("203.0.113.7")));
ok(statuses.slice(0, 30).every((s) => s === 200) && statuses[30] === 429, "cada visitante tiene su propio límite (30 búsquedas)", statuses.slice(28));
ok((await lookup(viaProxy("203.0.113.8"))) === 200, "otro visitante detrás del mismo proxy no queda bloqueado");
ok((await lookup(viaProxy("203.0.113.7", "secreto-falso-de-mas-de-24-caracteres"))) === 200, "sin la firma correcta, la cabecera se ignora (no se puede falsear la IP)");

console.log(failures ? `\n${failures} prueba(s) fallaron` : "\nTodas las pruebas del cron pasaron");
process.exitCode = failures ? 1 : 0;
