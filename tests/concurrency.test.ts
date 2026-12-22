// Reservas simultáneas a la misma hora: gana una y las demás reciben «horario ocupado» (409). Cada reserva llega
// desde su propia IP por el proxy firmado (spec 070): así un 429 del límite de peticiones no pasa por perdedora y la
// prueba mide de verdad la carrera.
import { cedulaFor } from "./helpers/cedula.mjs";
import { viaProxy } from "./helpers/proxy.mjs";
import { sql } from "./helpers/harness.ts";
import { getAvailableSlots } from "../src/shared/lib/availability.ts";
import { addDaysISO, getZonedNow } from "../src/shared/lib/time.ts";

const BASE = process.env.TEST_API_URL ?? "http://localhost:4100/api";
let failures = 0;
const ok = (cond: unknown, label: string, extra?: unknown) => {
  if (cond) console.log("  ✓", label);
  else {
    failures++;
    console.log("  ✗", label, extra === undefined ? "" : JSON.stringify(extra).slice(0, 500));
  }
};

const profile = await (await fetch(`${BASE}/public/businesses/jhordan`, { headers: viaProxy("198.18.70.1") })).json();
const service = profile.services[0];
const now = getZonedNow(profile.business.timezone);
let slot: { date: string; startTime: string } | null = null;
for (let d = 1; d < 30 && !slot; d++) {
  const date = addDaysISO(now.date, d);
  const slots = getAvailableSlots(date, service.durationMinutes, { ...profile, settings: profile.business.bookingSettings, now });
  if (slots.length) slot = { date, startTime: slots[0] };
}
ok(slot !== null, "hay un hueco libre en los próximos 30 días", slot);

console.log("8 personas distintas, cada una desde su IP, a la misma hora y a la vez");
const results = await Promise.all(
  [1, 2, 3, 4, 5, 6, 7, 8].map((i) =>
    fetch(`${BASE}/public/businesses/jhordan/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Requested-With": "fetch", ...viaProxy(`198.18.70.${10 + i}`) },
      body: JSON.stringify({
        documentId: cedulaFor(`sim${i}@example.com`),
        serviceId: service.id,
        ...slot,
        name: `Simultáneo ${i}`,
        email: `sim${i}@example.com`,
        phone: "+593 99 111 5555",
        notes: "",
      }),
    }).then(async (r) => ({ status: r.status, body: await r.json() })),
  ),
);
const statuses = results.map((r) => r.status);
ok(statuses.filter((status) => status === 200).length === 1, "gana una sola", statuses);
ok(statuses.filter((status) => status === 409).length === 7, "las otras 7 reciben 409 (horario ocupado), ninguna un 429", results.filter((r) => r.status !== 200).map((r) => r.body));

const overlaps = sql(`select count(*) from appointments a join appointments b on a.id < b.id and a.business_id = b.business_id
  and a.professional_id = b.professional_id and a.date = b.date and a.start_time < b.end_time and b.start_time < a.end_time
  where a.status in ('pending','confirmed','completed') and b.status in ('pending','confirmed','completed')`);
ok(overlaps === "0", "en la base no hay dos citas activas que se solapen", overlaps);
const booked = sql(`select count(*) from appointments a join clients c on c.id = a.client_id
  where c.email like 'sim_@example.com' and a.status in ('pending','confirmed')`);
ok(booked === "1", "y queda exactamente una cita de las 8 personas", booked);

console.log(failures ? `\n${failures} prueba(s) fallaron` : "\nTodas las pruebas de las reservas simultáneas pasaron");
process.exitCode = failures ? 1 : 0;
