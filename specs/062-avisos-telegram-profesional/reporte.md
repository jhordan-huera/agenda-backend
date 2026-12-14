# Reporte final: Avisos al profesional por Telegram, y su agenda en el calendario del celular

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Investigación**: [research.md](./research.md)

**Estado**: Implementada en dev (2026-12-10); se publica el 2026-12-14 con Telegram apagado · **Fecha**: 2026-12-14

**Repos**: los dos · **Migración**: Sí: `065_avisos_telegram.sql` (también trae la tabla de la spec 063)

## Resumen

El profesional conecta su Telegram una vez, con un QR desde su agenda. Desde ahí le llegan al momento sus citas
nuevas, movidas y canceladas, la confirmación del paciente y el comprobante de pago con la foto. Las reservas por
confirmar traen «✅ Confirmar», que hace lo mismo que confirmar en el panel. Además, cualquier profesional puede
suscribir su agenda al calendario del celular una sola vez: las citas aparecen, se mueven y se borran solas.

**Primera publicación (2026-12-14), decidida por el dueño:** sale sólo el calendario. Telegram queda apagado porque
no se ponen sus claves. Así el dueño puede probar el calendario con un profesional real antes de crear el grupo de
soporte y activar el bot.

## Qué se entrega

| Historia | Prioridad | Estado | Notas |
|---|---|---|---|
| H1 – El profesional activa Telegram una vez | P1 | Hecha | Apagada en producción hasta poner las claves |
| H2 – Los avisos de su agenda llegan al momento | P1 | Hecha | Apagada en producción hasta poner las claves |
| H3 – Su agenda en el calendario del celular | P1 | Hecha | Activa desde esta publicación; falta probarla en un celular real |
| H4 – La agenda del día y los comandos | P2 | Hecha | Apagada en producción hasta poner las claves |

No hay `tasks.md`: se implementó siguiendo el plan, con el dueño revisando cada decisión en el chat.

## Comprobación

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – «Activar avisos por Telegram» con QR y código de 15 minutos | Cumple | `telegram.test.ts`: «el panel da el enlace del QR (t.me/<bot>?start=<código>), por 15 minutos», «la base guarda sólo su huella»; permisos: el propietario ve la de cualquiera, recepción y otra agenda 403. La tarjeta está en «Tu agenda» y en la ficha del profesional; en local se usó la de «Tu agenda» |
| RF-002 – El chat queda unido a esa ficha, y el bot lo confirma | Cumple | «con el bueno queda conectada: «Listo, Valeria ✅» con el negocio»; código usado, inventado, vencido o reemplazado no sirven; un chat, una ficha por negocio (decisión del dueño del 2026-12-10) |
| RF-003 – El estado en el panel | Cumple | «el panel muestra «Conectado como Valeria Cruz»»; en local, la tarjeta del dueño dijo «Conectado como Jhordan, desde el 10 dic 2026» |
| RF-004 – Desconectar desde el panel, con `/stop` o bloqueando | Cumple | «Desconectar» en el panel (204), «/stop desconecta», «bloquear el bot (my_chat_member «kicked») desconecta», y un 403 o «chat not found» también |
| RF-005 – A la actividad | Cumple | Vincular, desconectar (por cada camino) y cambiar el enlace del calendario quedan en la actividad; lo de Telegram, a nombre del profesional |
| RF-006 – La entrada del bot sólo con su clave | Cumple | 401 sin la cabecera y con otra clave; en Lambda pasa la puerta sin la firma del proxy, pero sin su clave → 401 |
| RF-007 – Los avisos de cada cambio | Cumple | Una prueba por enganche (cita del panel, reserva online, movida, otra agenda, cancelada por el equipo y por el paciente, confirmó, comprobante); nunca a quien hizo el cambio. Prueba del dueño con el bot real (2026-12-10): reserva, comprobante, «Confirmo que voy» y cancelación |
| RF-008 – Qué dice cada aviso y qué no | Cumple | «sin el apellido, el email, el teléfono, las notas ni el precio», la cancelación sin motivo ni nota, los botones de cada caso; el comprobante como foto (JPG, PNG, WebP) o archivo (PDF) |
| RF-022 – «✅ Confirmar» igual que en el panel | Cumple | Confirma, sale el email al paciente, la actividad «(por Telegram)», el mensaje se rearma; rechaza si ya no está pendiente, si empezó o si es de otra agenda o negocio. El dueño lo probó con el bot real |
| RF-009 – Los emails no cambian | Cumple | Las suites del email pasan sin cambiar lo que comprueban |
| RF-010 – Telegram caído no frena nada | Cumple | 429 con `retry_after`, Telegram caído, el cron envía lo que quedó y descarta lo de una cita que ya empezó |
| RF-011 – Registro de cada aviso, sin el texto | Cumple | Tabla `telegram_messages` con tipo, estado, motivo e intentos; «la fila no guarda al paciente» |
| RF-012 – La agenda de la mañana | Cumple | «la agenda de la mañana sale una sola vez por día», también a una ficha sin email |
| RF-013 – Los comandos | Cumple | `/hoy`, `/manana` (y `/mañana`), `/calendario`, `/stop` y un comando desconocido → la lista. Con la 063, el texto libre va al soporte |
| RF-014 – La suscripción por ficha, sin descargar archivos | Cumple en pruebas | La página `/calendario/:token` recibe el nombre y las direcciones webcal y Google; en un iPhone real, sin comprobar (se prueba en producción) |
| RF-015 – Qué muestra el calendario | Cumple | El `.ics`: text/calendar, el nombre del negocio, el paciente a medias, «(Por confirmar)», «(No asistió)», «✓», sin canceladas, de 30 días atrás a 90 adelante |
| RF-016 – Sin botón de calendario en los avisos | Cumple | Los botones de cada aviso son sólo los de RF-008 |
| RF-017 – El enlace secreto se puede cambiar | Cumple | «Valeria cambia el enlace del calendario»: el anterior da 404, el nuevo sí; recepción no lo cambia (403); queda en la actividad |
| RF-018 – Claves como secretos | Cumple en el código | Ninguna en el repositorio; la API y `cron.yml` las leen de secretos. Falta el `/revoke` del token de prueba antes de activar Telegram |
| RF-019 – Registros sin pacientes | Cumple | «su registro no lleva pacientes ni el token», en el cron y en la Lambda |
| RF-020 – La página de privacidad | Cumple | `privacy-page.tsx`, sección 8: Telegram, la foto del comprobante, el calendario y el soporte |
| RF-021 – Sin costo | Cumple por diseño | Sin servidor nuevo: la Lambda y el cron de GitHub. El calendario pasa por el mismo proxy de `/api` que el resto de la web |
| CE-001 – Aviso en menos de 30 s | Cumple en local | En la prueba del dueño los avisos salieron en segundos; en producción, sin medir |
| CE-002 – 0 avisos a quien no está conectado a ese negocio | Cumple | Pruebas de aislamiento con dos negocios, un profesional en los dos y códigos vencidos, usados e inventados |
| CE-003 – Activar en menos de 1 minuto y 3 toques | Cumple en local | El dueño lo conectó con el QR e «Iniciar» |
| CE-004 – Suscribir en el iPhone en 2 toques | Sin comprobar | Necesita la dirección pública: se prueba en producción con el profesional |
| CE-005 – Un cambio aparece en el calendario sin hacer nada | Cumple en pruebas | El `.ics` refleja cada cambio; el celular decide cuándo lo relee |
| CE-006 – Los emails no cambian | Cumple | Igual que RF-009 |
| CE-007 – $0 al mes | Cumple por diseño | |
| CE-008 – Nada del paciente fuera de lo permitido | Cumple | Pruebas de los avisos, la agenda, el `.ics` y los registros |

**Pruebas automáticas** (2026-12-14, en local, con las actualizaciones de Dependabot ya en `dev`):
- **agenda-backend:** `npm run typecheck` sin errores; `npm test`: 87 de 87 suites (entre ellas `telegram.test.ts`, con
  Telegram falso); `npm run check:modules`: interno 0, base 0, entrada 0, ciclo 0, puerta 0 (tamaño 7 y pendiente 2,
  los de antes: el módulo `telegram` no suma avisos).
- **agenda-front:** `npm run build` y `npm run lint` sin errores; los 17 `check` en verde.
- **GitHub Actions:** «Pruebas» en verde en `dev` en los dos repos.

**Prueba del dueño en local** (2026-12-10, con el bot real y pacientes inventados): `/hoy`, `/manana`, una reserva
online, el comprobante con su foto, «✅ Confirmar», «Confirmo que voy» y la cancelación del paciente. Todos los
avisos quedaron «enviados», ninguno fallido.

## Cambios respecto al plan

- **Un chat, una ficha por negocio** (decisión del dueño, 2026-12-10). Si un chat se conecta a otra ficha del mismo
  negocio, la anterior se desconecta y queda en la actividad. En negocios distintos se mantienen las dos. Lo pidió
  después de que la revisión encontrara que un chat podía seguir recibiendo los avisos de la ficha anterior.
- **Sin las claves, la tarjeta de Telegram se ve «Sin configurar»**, sólo para el propietario, con «Los avisos por
  Telegram todavía no están activos en Agenda360». El plan lo decía así; la spec suponía que no aparecería.
- **`scripts/telegram-poll.ts`**, para probar en local sin webhook (lee los mensajes con `getUpdates`). No estaba en
  el plan.
- **La foto del comprobante** se manda con `sendPhoto` (o `sendDocument` si es PDF o HEIC); si Telegram no acepta el
  archivo, sale el aviso de texto con sus botones.

## Pendientes y riesgos

- **Para activar Telegram** (cuando el dueño lo decida):
  - `/revoke` del token de prueba en BotFather, porque quedó escrito en el chat;
  - las claves en la Lambda y en GitHub: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET` y
    `API_PUBLIC_URL` (y `TELEGRAM_SUPPORT_CHAT_ID`, spec 063);
  - la siguiente pasada del cron configura el webhook y los comandos;
  - mirar `getWebhookInfo` (`last_error_message` vacío).
- **Mientras tanto**, el propietario ve la tarjeta «Sin configurar» en «Tu agenda».
- **El calendario en un celular real** (CE-004 y CE-005): lo prueba el dueño con un profesional.
- **El iPhone y Google deciden cuándo releen la suscripción**: de 15 minutos a horas. Está dicho en la página.
- **Límite de lecturas**: 120 cada 15 minutos por dirección IP. Google lee desde sus propias direcciones: si muchos
  profesionales usan Google Calendar, puede hacer falta subirlo.

## Commits

| Repo | Commit | Mensaje |
|---|---|---|
| agenda-backend | `c0c96b7` | Specs 062 y 063: avisos al profesional por Telegram, su agenda en el calendario del celular y el soporte por el mismo bot. |
| agenda-backend | `d24e39b` | Spec 062: un chat recibe los avisos de una sola ficha por negocio… |
| agenda-front | `7188f90` | Specs 062 y 063: la parte de la web de los avisos por Telegram… |

## Cómo publicarlo

1. **La migración 065**, como paso aparte (`npm run db:migrate`). El dueño la aplicó el 2026-12-14.
2. **El PR del backend** (`dev` → `main`). Sin las claves de Telegram, el bot y el soporte quedan apagados y el cron
   no hace nada de Telegram. El calendario funciona.
3. **El PR del front** (`dev` → `main`).
4. **Después, sólo mirando:** en «Tu agenda», la tarjeta del calendario con «Agregar mi agenda al calendario».

## Texto para el PR

Spec 062, avisos al profesional por Telegram y su agenda en el calendario del celular. Esta vez sale con Telegram
apagado (sin sus claves): queda activo el calendario, para probarlo con un profesional. Con la migración 065, ya
aplicada. Reporte:
https://github.com/jhordan-huera/agenda-backend/blob/main/specs/062-avisos-telegram-profesional/reporte.md
