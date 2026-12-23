# Reporte: avisos por WhatsApp a los profesionales

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-23, PR backend #110 y front #104) · **Fecha**: 2026-12-22

## Resumen

Los profesionales reciben por WhatsApp los avisos de su agenda desde un chip aparte de Agenda360, sin Meta y sin
servidor encendido. El cron de GitHub se conecta con Baileys en cada pasada, envía y se desconecta. Llegan:
- los mismos avisos que por Telegram;
- la agenda de la mañana;
- un recordatorio 1 hora antes de cada cita.

El chip se vincula desde el panel del super admin, y cada negocio se habilita en su ficha. Hay una migración, la 068,
y cambios en los dos repos.

## Qué se entrega

**Backend:**

| Parte | Qué hace | Archivos |
|---|---|---|
| Datos | `whatsapp_device` (el chip, la sesión cifrada y el cerrojo), `businesses.whatsapp_team`, `whatsapp_team_opt_outs` y `whatsapp_team_messages` | `db/migrations/068_whatsapp_equipo.sql` |
| La cola | `queueTeamNotice` sustituye a `queueTelegramNotice` en los 6 puntos de guardado y pone los dos avisos. Pone en cola la agenda de la mañana y el recordatorio 1 hora antes | `src/modules/whatsapp-team/team-queue.ts` y los 6 servicios de citas, reserva, «Tu cita» y pagos |
| Los textos | Los de Telegram pasados al formato de WhatsApp, con la línea de pendiente propia, el enlace a la cita y «👤 Agenda de …» si va al teléfono del negocio | `team-text.ts` |
| WhatsApp | Baileys «a ratos», como el prototipo: vincular con código, conectar, recibir, enviar con la confirmación del servidor y desconectar. Hay un WhatsApp falso para las pruebas | `team-transport.ts` |
| La pasada | Cerrojo, vincular y desvincular, BAJA/ALTA, topes (200 por pasada, 1.000 al día, 2 a 4 s entre mensajes, 3 minutos), lo vencido, la sesión que se cierra y la limpieza de 30 días | `team-pass.ts`, `team-link.ts`, `team-session.ts` |
| El panel | `GET /admin/whatsapp-team`, `POST …/link`, `POST …/unlink` y `PUT /admin/businesses/:id/whatsapp-team` | `team-admin.ts`, `routes.ts` |
| El cron | La pasada va después de Telegram, con su línea en el registro y avisos por ntfy (vinculado, el código venció, se desvinculó) | `src/jobs/scheduled-tasks.ts`, `scripts/cron.ts`, `.github/workflows/cron.yml` |
| Configuración | `WHATSAPP_SESSION_KEY` (solo el cron). Si es corta, avisa y queda apagado sin detener el cron | `src/core/config.ts`, `README.md` |

**Front:**
- la tarjeta «WhatsApp del equipo» en /admin → Configuración: vincular, el código con los pasos, el estado y
  desvincular; se actualiza cada 5 s mientras espera;
- «Avisos por WhatsApp al equipo» en la ficha del negocio;
- los tipos y las llamadas a la API.

**Constitución:** pasa a 1.64.0 en los dos repos.

## Comprobación

| Requisito | Cómo se comprobó |
|---|---|
| Historia 1, RF-001, RF-002, CE-001 | `whatsapp-team.test.ts` pide vincular desde el panel. El cron deja el código «PRUE-BA12», que el panel muestra, y al «escribirlo» queda vinculado. La sesión se guarda cifrada (`v1.`, sin texto en claro). Se prueban también el código vencido, la vinculación repetida (409), desvincular (cierra el dispositivo y borra la sesión) y cancelar un pedido que no empezó. Cada paso va a la actividad y a ntfy. |
| Historia 2, RF-004, RF-005, CE-002 | La reserva llega al celular de Valeria y la de Andrés, que no tiene usuario, al teléfono del negocio, con «👤 Agenda de Dr. Andrés Vega». Llega la cita que agendó Elena; la que Valeria agendó en su propia agenda, no. La cita cancelada antes de salir no sale, pero su cancelación sí, sin enlace. Lo que se envió no se repite. |
| Historia 2, CE-003 | El recordatorio sale para la cita de dentro de una hora, no para la creada con menos margen, y no se repite. La agenda de la mañana sale una vez. La prueba usa una zona horaria donde ahora son las 3 o las 8, así no depende de la hora en que corre. |
| Historia 2.4 y 2.5 | Un aviso de más de un día queda como «viejo». Lo que estaba en cola de un negocio apagado no sale, y con el negocio apagado no se pone nada en cola. |
| Historia 3, RF-006, CE-004 | «Baja 🙏» guarda la baja, se confirma y va a la actividad, y desde ahí nada le llega a ese número. «alta.» la quita. Otro número recibe la respuesta automática una vez al día. Un mensaje sin número se ignora. |
| Historia 4, RF-007 | Solo el super admin cambia el interruptor (403 al propietario). Va a la actividad sin repetirse, y la página pública no lo muestra. |
| CE-005 | Con la sesión cerrada por WhatsApp: «Se desvinculó», sin sesión, aviso por ntfy y actividad. Los avisos esperan y salen al volver a vincular. |
| RF-003 | Con otra pasada usando la sesión (el cerrojo), esta espera y lo pendiente sale en la siguiente. A un número sin WhatsApp no le sale nada y queda anotado. |
| RF-008 | El registro del cron no lleva el número, el nombre del paciente ni la clave. Las respuestas de la API y la actividad llevan el número enmascarado (`+593•••••••30`). |
| La ruta real | Una pasada local con la sesión del prototipo y el transporte de verdad: conectó en 5,5 s, envió un mensaje de prueba al celular del dueño en 0,6 s (con confirmación del servidor) y guardó la sesión (187 KB). La vinculación real con código ya se había probado en el prototipo. |
| Lo demás | Las suites `whatsapp-team` (64 comprobaciones), `telegram`, `cron`, `appointment-series`, `payments`, `pending-payments` y `booking-notice` pasaron. `api-routes` se actualizó con las 4 rutas nuevas. La suite completa (91 suites) pasó. `typecheck` OK. `check:modules` sin nada nuevo. Front: `tsc -b`, los 23 `check:*`, `check:icons` y el build, todos OK. |

## Cambios respecto al plan

- **La fila del chip se crea si falta** (`ensureDevice`). La migración la inserta, pero una base vaciada, como la de
  las pruebas, puede no tenerla.
- **Si `WHATSAPP_SESSION_KEY` es corta, el cron no se detiene.** Avisa y deja WhatsApp apagado: una configuración mal
  puesta no corta los emails.
- **Si una vinculación se corta a medias** (un `pairing` que quedó colgado), la pasada siguiente la da por vencida.
- **Si la conexión se cae mientras envía**, el aviso queda pendiente sin gastar uno de sus 3 intentos y sale en la
  pasada siguiente (`ConnectionClosed`; la prueba usa el modo «se-cae» del transporte falso).
- **Las 3 tablas nuevas están en «Base de datos»** (`TABLE_INFO`), con su plazo de borrado.

## Pasos para publicar

1. **El dueño aplica la migración 068 en producción**, antes de fusionar.
2. **El secreto `WHATSAPP_SESSION_KEY`** en GitHub: 32 caracteres al azar o más.
3. **Fusionar:** el PR del backend `dev` → `main` y luego el del front.
4. **Vincular el chip** desde /admin → Configuración → «WhatsApp del equipo».
5. **Habilitar** el negocio del dueño en su ficha → Ajustes.
6. **Después:** quitar en el chip el dispositivo del prototipo, en «Dispositivos vinculados», que ya no hace falta.

## Ampliación (2026-12-23): avisar si WhatsApp bloquea el número

**Estado**: Publicada (2026-12-23, PR backend #112 y front #107) · **Migración**: No

- **Backend:** `markBlocked`, `SendRejected`, `noteOffline` y los cuatro avisos de `WHATSAPP_TEAM_ALERTS` (bloqueado,
  restringido, horas sin conectar y volvió a funcionar). El de «se desvinculó» ahora dice que revise si la cuenta está
  bloqueada, porque un bloqueo también puede llegar así.
- **Front:** «Bloqueado por WhatsApp» en la tarjeta del chip y el motivo sobre el chat (`whatsapp-team-errors.ts`).
- **Comprobación:** 15 casos nuevos en `whatsapp-team.test.ts` y el panel con un bloqueo simulado.
- **Límite:** un bloqueo de verdad no se puede provocar. Los códigos 402, 403 y 406 salen de cómo los nombran las
  bibliotecas de WhatsApp Web; si llegara con otro, lo cubre el aviso de 2 horas sin conectar.
