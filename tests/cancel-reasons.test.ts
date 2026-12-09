// El motivo de la cancelación de una cita (spec 058): el equipo lo elige siempre que cancela desde el panel (la
// ficha, «Por cerrar», «ésta y las siguientes», «Corregir estado» y el formulario), el paciente puede elegir el
// suyo en «Tu cita», y queda en la cita, la actividad (la nota, sin su texto) y la descarga de datos. No sale en
// los emails, las copias, las invitaciones ni los avisos al celular, y se quita si la cita deja de estar cancelada.
import { cedulaFor } from "./helpers/cedula.mjs";
import { agent, checks, count, login, sql, type Reply } from "./helpers/harness.ts";
import { TEAM_CANCEL_REASON_MESSAGE } from "../src/shared/lib/constants/appointment-status.ts";
import type { Appointment, DataExportAppointment, Professional } from "../src/shared/types/index.ts";

const { ok, done } = checks();

let ipCounter = 40;
const nextIp = () => `203.0.113.${ipCounter++}`;
const ricardo = await login("ricardo@demo.com", { ip: nextIp() }); // propietario
const elena = await login("elena@demo.com", { ip: nextIp() }); // recepción
const valeria = await login("valeria@demo.com", { ip: nextIp() }); // rol Profesional
const businessId: string = ricardo.session.businessId;
const B = `/businesses/${businessId}`;
const tag = Date.now().toString(36);
const nameOf = (userId: string) => sql(`select first_name || ' ' || last_name from users where id = '${userId}'`);
const ricardoName = nameOf(ricardo.session.userId);
const elenaName = nameOf(elena.session.userId);

const professionals: Professional[] = (await ricardo("GET", `${B}/professionals`)).body;
const ricardoAgenda = professionals.find((p) => p.userId === ricardo.session.userId)!;
const valeriaAgenda = professionals.find((p) => p.userId === valeria.session.userId)!;
const service = sql(
  `select s.id from services s
    where s.business_id = '${businessId}' and s.is_active
      and (not exists (select 1 from professional_services ps where ps.professional_id = '${ricardoAgenda.id}')
           or exists (select 1 from professional_services ps where ps.professional_id = '${ricardoAgenda.id}' and ps.service_id = s.id))
    order by s.created_at limit 1`,
);
const duration = Number(sql(`select duration_minutes from services where id = '${service}'`));
// «Tu cita» deja cancelar con 24 h de antelación.
sql(
  `update businesses set booking_settings = booking_settings || '{"allowCancellations": true, "cancellationNoticeHours": 24}'
    where id = '${businessId}'`,
);

let seq = 0;
const patient = (name: string) => {
  const email = `motivo.${++seq}.${tag}@example.com`;
  return sql(
    `insert into clients (business_id, name, document_id, email, phone)
     values ('${businessId}', '${name}', '${cedulaFor(email)}', '${email}', '') returning id`,
  ).split("\n")[0];
};
const ana = patient("Ana Motivo");
/** Una cita de la noche, en días distintos para que no choquen. `days`: desde hoy (negativo: ya pasó). */
const appointment = (options: { days?: number; status?: string; agenda?: string; series?: [string, number] } = {}) => {
  const days = options.days ?? 300 + ++seq;
  const [seriesId, index] = options.series ?? [null, null];
  return sql(
    `insert into appointments (business_id, client_id, service_id, professional_id, date, start_time, end_time, status, price,
                               source, series_id, series_index)
     values ('${businessId}', '${ana}', '${service}', '${options.agenda ?? ricardoAgenda.id}',
             (now() at time zone 'America/Guayaquil')::date + ${days}, '22:00', '22:30', '${options.status ?? "confirmed"}', 25,
             'dashboard', ${seriesId ? `'${seriesId}'` : "null"}, ${index ?? "null"})
     returning id`,
  ).split("\n")[0];
};
/** Las columnas del motivo: «source|reason|note|by|¿hora?». */
const stored = (id: string) =>
  sql(
    `select concat_ws('|', status, coalesce(cancel_source, '-'), coalesce(cancel_reason, '-'), coalesce(cancel_note, '-'),
                      coalesce(cancelled_by_name, '-'), (cancelled_at is not null)::text)
       from appointments where id = '${id}'`,
  );
const setStatus = (who: typeof ricardo, id: string, body: Record<string, unknown>) =>
  who("PATCH", `${B}/appointments/${id}/status`, { notify: true, ...body });
/** Los cambios de la última entrada de la actividad de la cita: «etiqueta: antes → después». */
const lastChanges = (id: string, action?: string) =>
  sql(
    `select coalesce(string_agg(ch->>'label' || ': ' || coalesce(ch->>'before', '∅') || ' → ' || coalesce(ch->>'after', '∅'), E'\\n'), '')
       from (select changes from audit_logs where entity_id = '${id}' ${action ? `and action = '${action}'` : ""}
              order by created_at desc, id desc limit 1) l, jsonb_array_elements(l.changes) ch`,
  );
const isValidation = (r: Reply, message?: string) =>
  r.status === 400 && r.body?.error?.code === "validation" && (message === undefined || r.body.error.message === message);

/* ======================================================================================== */
console.log("Cancelar desde la ficha pide el motivo");
const first = appointment();
let r = await setStatus(ricardo, first, { status: "cancelled" });
ok(isValidation(r, TEAM_CANCEL_REASON_MESSAGE) && stored(first).startsWith("confirmed|"), "sin motivo (un panel de antes): 400 que pide actualizar la página, y la cita no cambia", r.body);
r = await setStatus(ricardo, first, { status: "cancelled", cancel: {} });
ok(isValidation(r, TEAM_CANCEL_REASON_MESSAGE), "con el motivo vacío: 400", r.body);
r = await setStatus(ricardo, first, { status: "cancelled", cancel: { reason: "prefers_other_date" } });
ok(isValidation(r) && stored(first).startsWith("confirmed|"), "con un motivo de la lista del paciente: 400", r.body);
r = await setStatus(ricardo, first, { status: "cancelled", cancel: { reason: "other", note: "x".repeat(301) } });
ok(isValidation(r, "La nota puede tener hasta 300 caracteres"), "con una nota de 301 caracteres: 400", r.body);

const reasons = {
  patient_notified: "El paciente avisó que no puede",
  professional_unavailable: "El profesional no puede atender",
  rescheduled: "Se cambió a otra fecha",
  other: "Otro",
} as const;
const privateNote = `NOTA-PRIVADA-${tag}`;
const cancelledIds: string[] = [];
for (const [reason, label] of Object.entries(reasons)) {
  const id = reason === "patient_notified" ? first : appointment();
  const note = reason === "professional_unavailable" ? `  ${privateNote}\u0007 ` : reason === "rescheduled" ? "   " : undefined;
  r = await setStatus(ricardo, id, { status: "cancelled", cancel: { reason, ...(note === undefined ? {} : { note }) } });
  const details = (r.body as Appointment)?.cancelDetails;
  const expectedNote = reason === "professional_unavailable" ? privateNote : null;
  ok(
    r.status === 200 &&
      details?.source === "team" &&
      details.reason === reason &&
      details.note === expectedNote &&
      details.byName === ricardoName &&
      typeof details.at === "string" &&
      stored(id) === `cancelled|team|${reason}|${expectedNote ?? "-"}|${ricardoName}|true`,
    `«${label}»${reason === "professional_unavailable" ? ", con la nota recortada y sin caracteres de control" : reason === "rescheduled" ? ", con una nota de sólo espacios (cuenta como sin nota)" : ""}`,
    { status: r.status, details, stored: stored(id) },
  );
  const changes = lastChanges(id);
  ok(
    changes.includes(`Motivo de la cancelación: — → ${label}`) &&
      (expectedNote ? changes.includes("Nota de la cancelación: ∅ → ∅") : !changes.includes("Nota de la cancelación")),
    `  la actividad dice el motivo${expectedNote ? " y que hubo una nota, sin su texto" : ""}`,
    changes,
  );
  cancelledIds.push(id);
}
const withNote = cancelledIds[1];
r = await ricardo("GET", `${B}/appointments/${withNote}`);
ok(r.status === 200 && r.body.cancelDetails?.note === privateNote, "la cita trae su motivo al abrirla", r.body?.cancelDetails);
r = await ricardo("GET", `${B}/appointments?clientId=${ana}`);
ok(r.status === 200 && r.body.find((a: Appointment) => a.id === withNote)?.cancelDetails?.reason === "professional_unavailable", "y en la lista de citas (el historial del paciente)");
ok(count(`select count(*) from audit_logs where business_id = '${businessId}' and (summary like '%${privateNote}%' or changes::text like '%${privateNote}%')`) === 0, "el texto de la nota no queda en la actividad");

console.log("\nDos personas cancelan la misma cita");
r = await setStatus(elena, withNote, { status: "cancelled", cancel: { reason: "other", note: "Otra nota" } });
ok(r.status === 200 && stored(withNote) === `cancelled|team|professional_unavailable|${privateNote}|${ricardoName}|true`, "la segunda no cambia el motivo de la primera", stored(withNote));

console.log("\nLa cita deja de estar cancelada");
r = await setStatus(ricardo, withNote, { status: "confirmed", notify: false });
ok(r.status === 200 && r.body.cancelDetails === null && stored(withNote) === "confirmed|-|-|-|-|false", "vuelve a Confirmada: el motivo y la nota se quitan de la cita", stored(withNote));
ok(lastChanges(withNote).includes("Motivo de la cancelación: El profesional no puede atender → —"), "y la actividad conserva el motivo", lastChanges(withNote));
r = await setStatus(ricardo, withNote, { status: "cancelled" });
ok(isValidation(r, TEAM_CANCEL_REASON_MESSAGE), "volver a cancelarla pide un motivo nuevo", r.body);
r = await setStatus(elena, withNote, { status: "cancelled", cancel: { reason: "patient_notified" } });
ok(r.status === 200 && stored(withNote) === `cancelled|team|patient_notified|-|${elenaName}|true`, "y queda con el nuevo, de quien la canceló ahora (recepción)", stored(withNote));
let rejected = "";
try {
  sql(`update appointments set cancel_reason = 'other' where id = '${first}'; update appointments set status = 'confirmed' where id = '${first}'`);
} catch (error) {
  rejected = String((error as { stderr?: string }).stderr ?? error);
}
ok(/appointments_cancel_only_cancelled/.test(rejected), "la base no deja una cita no cancelada con motivo", rejected.slice(0, 200));
try {
  rejected = "";
  sql(`update appointments set cancel_reason = 'cannot_attend' where id = '${first}'`);
} catch (error) {
  rejected = String((error as { stderr?: string }).stderr ?? error);
}
ok(/appointments_cancel_reason_valid/.test(rejected), "ni un motivo del paciente en una cancelación del equipo", rejected.slice(0, 200));

console.log("\n«Por cerrar» también pide el motivo");
const toClose = appointment({ days: -2 });
r = await setStatus(elena, toClose, { status: "cancelled", onlyIfOpen: true, notify: false });
ok(isValidation(r, TEAM_CANCEL_REASON_MESSAGE) && stored(toClose).startsWith("confirmed|"), "sin motivo: 400", r.body);
r = await setStatus(elena, toClose, { status: "cancelled", onlyIfOpen: true, notify: false, cancel: { reason: "patient_notified" } });
ok(r.status === 200 && stored(toClose) === `cancelled|team|patient_notified|-|${elenaName}|true`, "con motivo: cerrada como Cancelada", stored(toClose));
r = await setStatus(elena, appointment({ days: -3 }), { status: "no_show", onlyIfOpen: true, notify: false });
ok(r.status === 200 && r.body.cancelDetails === null, "«No asistió» no pide motivo", r.body?.cancelDetails);

/* ======================================================================================== */
console.log("\n«Cancelar ésta y las siguientes»");
const seriesId = sql(
  `insert into appointment_series (business_id, frequency, requested_count, created_count)
   values ('${businessId}', 'weekly', 6, 6) returning id`,
).split("\n")[0];
const seriesIds = [1, 2, 3, 4, 5, 6].map((index) => appointment({ days: 400 + index * 7, series: [seriesId, index] }));
sql(`update appointments set status = 'completed' where id = '${seriesIds[3]}'`);
r = await ricardo("POST", `${B}/appointments/${seriesIds[1]}/cancel-following`, { notify: true });
ok(isValidation(r, TEAM_CANCEL_REASON_MESSAGE) && stored(seriesIds[1]).startsWith("confirmed|"), "sin motivo: 400 y ninguna cambia", r.body);
const seriesNote = `SERIE-PRIVADA-${tag}`;
r = await ricardo("POST", `${B}/appointments/${seriesIds[1]}/cancel-following`, {
  notify: true,
  cancel: { reason: "rescheduled", note: seriesNote },
});
const expectedSeries = `cancelled|team|rescheduled|${seriesNote}|${ricardoName}|true`;
ok(
  r.status === 200 &&
    r.body.cancelled.length === 4 &&
    [1, 2, 4, 5].every((i) => stored(seriesIds[i]) === expectedSeries) &&
    stored(seriesIds[0]).startsWith("confirmed|-") &&
    stored(seriesIds[3]).startsWith("completed|-"),
  "las 4 que se cancelan quedan con el mismo motivo y la misma nota; la anterior y la atendida, no",
  seriesIds.map(stored),
);
const seriesChanges = lastChanges(seriesId, "appointment.series_cancelled");
ok(
  seriesChanges.includes("Motivo de la cancelación: — → Se cambió a otra fecha") &&
    seriesChanges.includes("Nota de la cancelación: ∅ → ∅") &&
    !seriesChanges.includes(seriesNote),
  "la actividad dice el motivo y que hubo una nota, sin su texto",
  seriesChanges,
);

/* ======================================================================================== */
console.log("\n«Corregir estado» a Cancelada");
const completed = appointment({ days: -5, status: "completed" });
const correction = "El paciente avisó por teléfono que no venía.";
r = await ricardo("POST", `${B}/appointments/${completed}/correct-status`, { status: "cancelled", reason: correction });
ok(isValidation(r, TEAM_CANCEL_REASON_MESSAGE) && stored(completed).startsWith("completed|"), "sin el motivo de la lista: 400", r.body);
r = await ricardo("POST", `${B}/appointments/${completed}/correct-status`, {
  status: "cancelled",
  reason: correction,
  cancelReason: "patient_notified",
});
ok(
  r.status === 200 && stored(completed) === `cancelled|team|patient_notified|${correction}|${ricardoName}|true`,
  "con él: el texto de la corrección queda como la nota",
  stored(completed),
);
const toNoShow = appointment({ days: -6, status: "completed" });
r = await ricardo("POST", `${B}/appointments/${toNoShow}/correct-status`, { status: "no_show", reason: correction });
ok(r.status === 200 && stored(toNoShow) === "no_show|-|-|-|-|false", "a «No asistió» no pide motivo", stored(toNoShow));

/* ======================================================================================== */
console.log("\nEl formulario: crear y editar a Cancelada");
const formInput = (fields: Record<string, unknown>) => ({
  clientId: ana,
  extraClientIds: [],
  serviceId: service,
  date: sql(`select to_char((now() at time zone 'America/Guayaquil')::date - 10, 'YYYY-MM-DD')`),
  startTime: "21:00",
  durationMinutes: duration,
  price: 25,
  status: "cancelled",
  notes: "",
  homeVisit: null,
  isVirtual: false,
  professionalId: ricardoAgenda.id,
  ...fields,
});
r = await ricardo("POST", `${B}/appointments`, formInput({}));
ok(isValidation(r, TEAM_CANCEL_REASON_MESSAGE), "registrar una sesión cancelada sin motivo: 400", r.body);
r = await ricardo("POST", `${B}/appointments`, formInput({ cancel: { reason: "professional_unavailable" } }));
const created = r.body as Appointment;
ok(
  r.status === 200 && stored(created.id) === `cancelled|team|professional_unavailable|-|${ricardoName}|true`,
  "con motivo: se registra con él",
  { status: r.status, body: r.body },
);
ok(lastChanges(created.id, "appointment.created").includes("Motivo de la cancelación: — → El profesional no puede atender"), "y la actividad lo dice", lastChanges(created.id));
r = await ricardo("PUT", `${B}/appointments/${created.id}`, formInput({ notes: "Se registró después" }));
ok(r.status === 200 && stored(created.id) === `cancelled|team|professional_unavailable|-|${ricardoName}|true`, "editar sus notas no pide motivo y conserva el suyo", stored(created.id));
const toEdit = appointment();
const editDate = sql(`select to_char(date, 'YYYY-MM-DD') from appointments where id = '${toEdit}'`);
r = await ricardo("PUT", `${B}/appointments/${toEdit}`, formInput({ date: editDate, startTime: "22:00" }));
ok(isValidation(r, TEAM_CANCEL_REASON_MESSAGE) && stored(toEdit).startsWith("confirmed|"), "editar a Cancelada sin motivo: 400", r.body);
r = await ricardo("PUT", `${B}/appointments/${toEdit}`, formInput({ date: editDate, startTime: "22:00", cancel: { reason: "other" } }));
ok(r.status === 200 && stored(toEdit) === `cancelled|team|other|-|${ricardoName}|true`, "con motivo: queda cancelada con él", stored(toEdit));

/* ======================================================================================== */
console.log("\nEl paciente cancela desde «Tu cita»");
const visitor = agent({ ip: nextIp() });
const tokenOf = (id: string) => sql(`select payment_token from appointments where id = '${id}'`);
const noReason = appointment({ days: 10 });
r = await visitor("POST", `/public/appointments/${tokenOf(noReason)}/cancel`);
ok(r.status === 200 && stored(noReason) === "cancelled|patient|-|-|Paciente (desde su email)|true", "sin cuerpo (una página de antes): cancela sin motivo", stored(noReason));
const patientNote = `PACIENTE-PRIVADA-${tag}`;
const withReason = appointment({ days: 11 });
r = await visitor("POST", `/public/appointments/${tokenOf(withReason)}/cancel`, { reason: "prefers_other_date", note: patientNote });
ok(
  r.status === 200 && stored(withReason) === `cancelled|patient|prefers_other_date|${patientNote}|Paciente (desde su email)|true`,
  "con motivo y nota: quedan como del paciente",
  stored(withReason),
);
ok(!JSON.stringify(r.body).includes(patientNote) && !JSON.stringify(r.body).includes("cancelDetails"), "«Tu cita» no devuelve el motivo", r.body);
ok(
  lastChanges(withReason, "appointment.client_cancelled").includes("Motivo de la cancelación: — → Prefiero otra fecha") &&
    lastChanges(withReason, "appointment.client_cancelled").includes("Nota de la cancelación: ∅ → ∅"),
  "la actividad dice su motivo y que hubo una nota",
  lastChanges(withReason),
);
const teamReason = appointment({ days: 12 });
r = await visitor("POST", `/public/appointments/${tokenOf(teamReason)}/cancel`, { reason: "rescheduled" });
ok(isValidation(r) && stored(teamReason).startsWith("confirmed|"), "un motivo del equipo: 400", r.body);
r = await visitor("POST", `/public/appointments/${tokenOf(teamReason)}/cancel`, { note: "y".repeat(301) });
ok(isValidation(r) && stored(teamReason).startsWith("confirmed|"), "una nota de 301 caracteres: 400", r.body);
r = await visitor("GET", `/public/appointments/${tokenOf(withReason)}`);
ok(r.status === 200 && !JSON.stringify(r.body).includes(patientNote), "al volver a abrir «Tu cita», tampoco", r.body);
r = await ricardo("GET", `${B}/appointments/${withReason}`);
ok(r.body?.cancelDetails?.source === "patient" && r.body.cancelDetails.reason === "prefers_other_date", "el panel ve el motivo del paciente", r.body?.cancelDetails);

/* ======================================================================================== */
console.log("\nEl motivo es interno");
const notes = [privateNote, seriesNote, patientNote];
const labels = [...Object.values(reasons).filter((label) => label !== "Otro"), "Prefiero otra fecha"];
const leaks = (text: string) => [...notes, ...labels].filter((value) => text.includes(value));
const emails = sql(
  `select coalesce(string_agg(concat_ws(' ', subject, body, html, calendar), E'\\n'), '') from notifications where business_id = '${businessId}'`,
);
ok(
  count(`select count(*) from notifications where appointment_id in (${[first, ...cancelledIds, ...seriesIds, withReason].map((id) => `'${id}'`).join(",")})`) > 0 &&
    leaks(emails).length === 0,
  "ni los emails al paciente, ni sus copias, ni las invitaciones de calendario llevan el motivo o la nota",
  leaks(emails),
);
const pushes = sql(`select coalesce(string_agg(title || ' ' || body, E'\\n'), '') from push_messages where business_id = '${businessId}'`);
ok(leaks(pushes).length === 0, "ni los avisos al celular", leaks(pushes));

/* ======================================================================================== */
console.log("\nEl alcance del rol Profesional");
const ricardoOnly = cancelledIds[0];
r = await valeria("GET", `${B}/appointments/${ricardoOnly}`);
ok(r.status === 200 && r.body === null, "Valeria no abre una cita de otra agenda (ni su motivo)", r.body);
r = await valeria("GET", `${B}/appointments?clientId=${ana}`);
ok(r.status === 200 && r.body.every((a: Appointment) => a.professionalId === valeriaAgenda.id), "ni la ve en el historial", r.body?.length);
r = await setStatus(valeria, appointment(), { status: "cancelled", cancel: { reason: "other" } });
ok(r.status === 404 || r.status === 403, "ni la cancela", r.body);

/* ======================================================================================== */
console.log("\nLa descarga de datos");
const exported: DataExportAppointment[] = [];
for (let cursor: string | null = null, page = 0; page < 20; page++) {
  const reply: Reply = await ricardo("GET", `${B}/export/appointments${cursor ? `?cursor=${cursor}` : ""}`);
  if (reply.status !== 200) {
    ok(false, "la descarga de las citas responde", reply.body);
    break;
  }
  exported.push(...reply.body.items);
  cursor = reply.body.nextCursor;
  if (!cursor) break;
}
const row = (id: string) => exported.find((item) => item.id === id);
ok(
  row(seriesIds[1])?.cancelReason === "Se cambió a otra fecha" &&
    row(seriesIds[1])?.cancelNote === seriesNote &&
    row(withReason)?.cancelReason === "Prefiero otra fecha" &&
    row(withReason)?.cancelNote === patientNote &&
    row(noReason)?.cancelReason === "" &&
    row(seriesIds[0])?.cancelReason === "" &&
    row(seriesIds[0])?.cancelNote === "",
  "citas.xlsx lleva el motivo y la nota de las canceladas (y nada en las demás)",
  [seriesIds[1], withReason, noReason, seriesIds[0]].map((id) => row(id)),
);

done("del motivo de la cancelación");
