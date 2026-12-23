# Plan: el cierre del día por WhatsApp

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2026-12-23

## Resumen

El cierre usa la cola del WhatsApp del equipo (`whatsapp_team_messages`), con un tipo nuevo. La pasada del cron lo pone en
cola y lo envía. Un paso nuevo, al final del mismo trabajo de GitHub, deja el chip conectado mientras haya respuestas por
llegar.

## Constitución

- **I (SDD):** plan aprobado antes del código; reporte al final. ✓
- **II (privacidad):** el paciente a medias; nada en los registros salvo cifras; sólo vale el número de la agenda. ✓
- **III (producto):** regla nueva: el cierre del día por WhatsApp. Versión 1.75.0 en los dos repos. ✓
- **Auditoría:** cada cambio va a la actividad, con su prueba. ✓
- **Servicios:** sin Meta, sin pagar y sin servidor encendido. ✓

## Diseño

### Backend

1. **Migración 071:** `closing` en el `check` de `kind`.
2. **`team-closing.ts` (nuevo):**
   - `queueTeamClosings`: qué agendas cerraron, un mensaje de entrada y uno por cita (`dedupe_key` por día);
   - `prepareClosing`: el texto y los botones al enviar, o por qué ya no sale;
   - `answerClosing`: de quién es la respuesta y a qué cita va; la guarda con `changeAppointmentStatus`;
   - `waitingClosings`: cuántas esperan respuesta.
3. **`team-transport.ts`:** enviar botones, y leer el botón tocado y el mensaje citado.
4. **`team-pass.ts`:** el cierre en la pasada y `listenTeamClosings`, la espera conectada.
5. **`completion-payment.ts`:** «Asistió, no pagó» completa la cita sin marcarla pagada.
6. **`scripts/whatsapp-cierre.ts`** y su paso en `.github/workflows/cron.yml`: escucha hasta 8,5 minutos después del inicio
   del trabajo (su tope es de 10) y, si no hay nada que esperar, termina sin conectarse.

`changeAppointmentStatus` llega como parámetro: `appointments` depende de `whatsapp-team`, no al revés.

### Front

1. `WhatsAppTeamMessage` suma `closing` y `buttons`.
2. El chat de /admin → WhatsApp dibuja los botones bajo el mensaje, sin que se puedan tocar.
3. La tarjeta del negocio dice que también llega el cierre del día.

## Pruebas

- `tests/whatsapp-cierre.test.ts`: cuándo sale, los tres botones, las respuestas escritas, otro número, lo repetido, lo
  vencido, el teléfono del negocio, BAJA, el negocio apagado, más de 10 citas, la espera conectada y el chat del panel. El
  negocio de prueba usa una zona horaria donde son las 13:00: no depende de la hora.
- Todas las suites, `typecheck` y `check:modules`. Front: `tsc -b`, oxlint, `check:*`, build y recorrido.

## Publicación

Migración 071 antes de fusionar. Después el backend y el front.
