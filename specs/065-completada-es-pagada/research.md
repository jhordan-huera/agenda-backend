# Investigación: Completada es pagada

## §1. Dónde se pone la regla

**Decisión:**
- una función, `syncCompletionPayment`, en `src/modules/appointments/completion-payment.ts`;
- la llaman `saveStatusChange`, `create` y `update`, al final, después de su entrada en la actividad.

**Por qué:**
- Son los tres caminos por donde una cita entra en Completada o sale de ella:
  - `saveStatusChange` cubre la ficha, «Por cerrar» (una por una y «Cerrar todas», que llama a
    `changeAppointmentStatus`), «Corregir estado» (`correctStatus`), «Escanear» de la fidelización y Telegram;
  - `create` cubre registrar una sesión que ya pasó;
  - `update` cubre el formulario «Editar» cuando cambia el estado.
- La fidelización (`onAppointmentStatus`) ya se engancha en esos mismos tres puntos por el mismo motivo (el sello al
  completar).
- Las series (`appointment-series-service.ts`) sólo aceptan Pendiente o Confirmada (`seriesAppointmentSchema`).
  Su cancelación en bloque no sale de Completada, porque una completada queda fija (spec 020).
- Una cita completada sólo sale de ese estado por «Corregir estado». `assertStatusChange` lo impide en los demás
  caminos, así que quitar el pago sólo pasa ahí, aunque la función lo comprueba en los tres.

**Alternativas:**
- **Un trigger en la base:** cubriría todo sin tocar el código, pero no sabe quién hizo el cambio. La actividad lo
  necesita. Descartado.
- **Dentro de `saveAppointment`:** `create` no lo usa (hace su propio `insert`) y la entrada de la actividad
  quedaría antes de la del estado. Descartado.

## §2. Cómo se guarda de dónde vino el pago

**Decisión:** `appointments.paid_origin text`, que sólo acepta `completion` o `backfill`.
- Vacía es «a mano».
- Sólo cuenta si `paid_at` tiene fecha.
- No hay restricción entre las dos columnas.

**Por qué:**
- Los pagos que ya existen son todos a mano: no hay que tocarlos.
- Hay que distinguir «al completar» de «las de antes» para poder deshacer la migración sin tocar lo demás (RF-009).
- Una restricción del tipo «origen sólo con fecha» haría fallar el «Quitar el pago» del código viejo durante los
  minutos entre la migración y el código nuevo.

**Alternativas:**
- **Una columna booleana:** no separa las de antes.
- **Una tabla aparte con la lista de la migración:** dos cosas para un solo dato.

## §3. Las completadas de antes

**Decisión:** en la migración 066 hay un solo `update` con `returning`, que alimenta dos cosas:
- la entrada por negocio en la actividad: autor «Agenda360», sin usuario, `entity_type = 'business'`;
- el borrado de las fotos de esos meses en `analytics_month_snapshots`.

La fecha del pago es el final de la cita en la zona horaria del negocio: `(date + end_time) at time zone
timezone`. `end_time` puede ser `24:00`, y PostgreSQL lo convierte en la medianoche siguiente.

**Por qué:**
- Las migraciones las aplica el dueño antes del código (`npm run db:migrate`); no hace falta otro paso.
- Los meses pasados de la analítica no se recalculan solos (spec 057). `refreshMonths` prepara los que faltan, hasta
  24 por pasada, en la primera pasada del cron después de las 06:00. La foto de 30 y 90 días se rehace igual cada
  mañana.
- `npm run analytics:refresh` no sirve contra producción desde la Mac: se niega, a propósito.
- La actividad no se puede borrar (014), así que la entrada queda. La limpieza de los 5 meses la borra después; la
  lista para deshacer está en `paid_origin`, no en la actividad.

**Alternativas:**
- **Un script que corra el dueño:** sería un paso más y sin la garantía de que corre una sola vez.
- **`paid_at = now()`:** diría que todo se pagó el día de la publicación.

## §4. Lo que ve el paciente (opción A)

**Decisión:** la regla compartida `isPaymentConfirmed(cita) = paidAt !== null && paidOrigin === null`.
- En el backend reemplaza `paidAt` donde el resultado es para el paciente:
  - `paid` de la página de pago (`payment-service.ts`);
  - `payment` de «Tu cita» (`appointment-page-service.ts`);
  - los datos de pago de los correos (`notifications.ts`).
- En el front, la usan:
  - el enlace de pago del aviso de WhatsApp (`whatsapp-notice.tsx`, que en «Gracias por la visita» lleva el enlace);
  - la marca «Comprobante recibido» del tablero y de la lista;
  - el canje de premios.

**Por qué:** el dueño eligió la A. Lo que el negocio considera cobrado y lo que el paciente ve como confirmado son
dos cosas distintas. Sin la regla, el paciente que transfiere después de la sesión perdería las cuentas y el enlace.

La subida del comprobante no mira `paid_at` en el servidor (`requestUpload` sólo rechaza las canceladas y las
«No asistió»). Sólo la esconde el front, que lee `paid`.

## §5. El tablero

**Decisión:** en `boardMove`, al atender una cita abierta:
- la acción es `{ status: "completed", paid: null }`;
- `lands` es `paid`.

**Por qué:**
- El servidor ya pone el pago.
- Enviar `paid: true` convertiría el pago en «a mano» y el paciente vería «Pago confirmado».
- `boardTargets` ya deja una sola opción cuando dos columnas hacen lo mismo («una confirmada que ya se pagó queda en
  «Pagadas» al atenderla»).

## §6. Lo que no cambia

| Qué | Por qué no cambia |
|---|---|
| Los recordatorios del comprobante (spec 039, `notifications.ts:953`, `payment-reminders.ts`) | Sólo miran citas futuras Pendientes o Confirmadas |
| El correo «Gracias por tu visita» (`appointmentCompleted`) | No lleva datos de pago |
| `PENDING_PAYMENTS_SINCE` y el criterio de «Por cobrar» | Siguen mirando `paid_at`, como pidió el dueño |
| El calendario del super admin, Reportes, el reporte mensual y la analítica | Cuentan `paid_at` o el estado, sin el origen |
| La descarga de datos | Sigue diciendo «Pagada» sí o no |
