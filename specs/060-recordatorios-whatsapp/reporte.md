# Reporte final: Recordatorios de cita por WhatsApp

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-09, PR back #93 y front #78) · **Fecha**: 2026-12-09

**Repos**: los dos · **Migración**: Sí: `064_recordatorios_whatsapp.sql`

## Resumen

Los pacientes que lo aceptan reciben, además del email, un WhatsApp que les recuerda la cita, desde un número aparte
de Agenda360. Lo aceptan con una casilla en la reserva online o lo marca el equipo en su ficha; para dejar de
recibirlos responden «BAJA». El super admin habilita los negocios uno por uno y ve en su panel si el número está
conectado. El servidor de WhatsApp va en una máquina gratis de Oracle, con la guía `infra/whatsapp/GUIA.md`. Mientras
no se configure, todo queda apagado y nada cambia para nadie.

## Qué se entrega

| Historia | Prioridad | Estado | Notas |
|---|---|---|---|
| H1 – El paciente recibe el recordatorio por WhatsApp | P1 | Hecha | Falta la prueba con el número real (paso 9 de la guía) |
| H2 – Sólo a quien aceptó, y con baja fácil | P1 | Hecha | |
| H3 – El super admin conecta el número y habilita los negocios | P1 | Hecha | |
| H4 – El servidor de WhatsApp gratis y fácil de instalar | P2 | Hecha (los archivos y la guía) | La instalación en Oracle la hace el dueño |

## Comprobación

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Sólo con las cuatro condiciones | Cumple | `whatsapp-reminders.test.ts`, «Sólo con las cuatro condiciones»: nada sin habilitar, con los recordatorios apagados, con el negocio suspendido ni sin configurar; con todo, sí |
| RF-002 – Las mismas reglas de tiempo que el email | Cumple | «Al mover la cita, uno nuevo…» (`rescheduled`) y «Horas de silencio (21:00 a 7:00) y confirmaciones»; usa `reminderIsDue` de `reminder-rules.ts`, la misma regla del email |
| RF-003 – El texto, sin servicio, notas, precio ni historia | Cumple | «El envío y el texto»: el texto exacto (saludo, negocio, día, hora, profesional, «Tu cita» y BAJA) y las unidades de `reminderText` («mañana», videollamada, «a domicilio») |
| RF-004 – El email no cambia | Cumple | `runReminderJob` sigue igual (sólo se extrajo `reminderIsDue`); las suites del email pasan sin cambiar lo que comprueban |
| RF-005 – Espaciados, con tope por pasada y por día | Cumple | «Los topes y las esperas»: 15 a 25 s entre uno y otro, 12 por pasada, 150 al día con su aviso una sola vez, y la pasada se corta a tiempo |
| RF-006 – Registro de cada WhatsApp y la lista del negocio | Cumple | Tabla `whatsapp_messages`; «Lo que ve el propietario» y el recorrido (la lista «WhatsApp enviados» con Enviado, En cola, No salió y Falló, y el motivo, sin teléfonos) |
| RF-007 – La casilla en la reserva | Cumple | Recorrido: sin marcar, con «Te escribiremos al {teléfono} desde el +593 99 000 0000. Para dejar de recibirlos, responde BAJA.», en las cuatro combinaciones |
| RF-008 – La marca en la ficha, desde cuándo y cómo | Cumple | Recorrido: «Lo aceptó al reservar online el …», «Lo marcó el equipo el …, a pedido del paciente», «Lo quitó el equipo el …»; Recepción la cambia |
| RF-009 – A la actividad | Cumple | Recorrido: la aceptación de la reserva (1 entrada) y las dos del equipo (2 entradas); la baja como «Paciente (por WhatsApp)» en `whatsapp-inbox.test.ts` |
| RF-010 – BAJA y la respuesta automática | Cumple | `whatsapp-inbox.test.ts`, «La baja» (en los dos negocios, sin tocar a quien sólo termina igual, con dedupe) y «La respuesta automática» (una al día, con el contacto, tope de 50) |
| RF-011 – Lo de fábrica es «no» | Cumple | Recorrido: la reserva sin casilla deja la ficha sin la marca; prueba: sin casilla, con otro teléfono o en un negocio no habilitado, no |
| RF-012 – El interruptor del super admin, a su actividad | Cumple | Recorrido: apagado al empezar, «Recordatorios por WhatsApp activados» y una entrada `platform.whatsapp_reminders_changed`; prueba: 403 al propietario, 400 |
| RF-013 – El estado del número en el panel | Cumple | Recorrido: «Conectado», «+593 99 000 0000», «Enviados hoy N de 150», la última comprobación, el último envío y los negocios habilitados |
| RF-014 – Aviso por ntfy al caer y al volver | Cumple | «El cron avisa el cambio del número»: «Agenda360: WhatsApp desconectado» (prioridad 4) y «…conectado otra vez», una vez cada cambio |
| RF-015 – La nota en los avisos del propietario | Cumple | Recorrido: «También por WhatsApp a 1 paciente que lo aceptó» / «a 4 pacientes que lo aceptaron»; Recepción no ve la pestaña |
| RF-016 – Guía en español y archivos listos | Cumple en los archivos | `infra/whatsapp/` (docker-compose, Caddyfile, .env.example y GUIA.md); sin instalar todavía en Oracle |
| RF-017 – El servidor no guarda historial | Cumple en los archivos | `DATABASE_SAVE_*` en false salvo la instancia, en `docker-compose.yml` |
| RF-018 – Claves como secretos | Cumple | `cron.yml` y la API las leen de secretos; ninguna en el repositorio (`.env.example` vacío) |
| RF-019 – La entrada sólo con su clave | Cumple | «Lo que llega al número: la clave»: 401 sin clave, con otra y con una más corta; en Lambda pasa la puerta sólo el `POST` y con su clave (`public-abuse.test.ts`) |
| RF-020 – La página de privacidad | Cumple | `privacy-page.tsx`: los recordatorios por WhatsApp si se aceptan, la baja, WhatsApp (Meta) y Oracle como proveedores y los 180 días; build y lint en verde |
| RF-021 – Sin teléfonos ni nombres en ntfy ni en el registro | Cumple | «el registro dice el estado y las cifras, sin teléfonos ni nombres» y los títulos de ntfy sin datos |
| RF-022 – Sin gasto nuevo de AWS ni de Vercel | Cumple | El envío lo hace el cron de GitHub; a Lambda sólo llega la entrada de mensajes (unas pocas llamadas al día) |
| CE-001 – 0 WhatsApp a quien no aceptó | Cumple | Cada camino probado: reserva sin casilla, ficha sin marca, baja, negocio no habilitado, recordatorios apagados |
| CE-002 – Llega en la misma pasada que el email | Sin comprobar | Necesita el número real (paso 9 de la guía). En pruebas, el WhatsApp se pone en cola y sale en la misma pasada |
| CE-003 – Confirmación de la baja en menos de 1 minuto | Cumple en pruebas | La confirmación sale en la misma petición del webhook; con el número real, sin comprobar |
| CE-004 – Aviso por ntfy en menos de 20 minutos | Cumple | El aviso sale en la primera pasada que ve el cambio, y el cron pasa cada 10 minutos |
| CE-005 – Los emails no cambian | Cumple | Las suites del email pasan sin cambiar lo que comprueban |
| CE-006 – $0 al mes | Cumple por diseño | Oracle Always Free, el cron de GitHub y Lambda sólo para la entrada; sin facturas que mirar todavía |
| CE-007 – 15 s entre dos y los topes | Cumple | «nunca menos de 15 s entre mensajes», «el tope por pasada», «el tope del día» |
| CE-008 – Instalar en menos de una hora | Sin comprobar | Lo mide el dueño al seguir la guía |

**Pruebas automáticas** (2026-12-09, en local):
- **agenda-backend:**
  - `npm run typecheck` sin errores;
  - `npm test`: 86 de 86 suites. En la primera vuelta falló `database-stats` porque faltaba la tabla
    `whatsapp_messages` en `TABLE_INFO`; se agregó y la vuelta completa siguiente pasó entera;
  - `npm run check:modules`: interno 0, base 0, entrada 0, ciclo 0, puerta 0. Tamaño 7 y pendiente 2 son los de
    antes de esta spec; el módulo nuevo no suma avisos.
- **agenda-front:** `npm run build` y `npm run lint` sin errores; los 17 `check` en verde.
- **Recorrido con Playwright** (base local, API en el puerto 4181 y Vite en el 4180):
  - Chromium a 1280 px en claro y WebKit a 390 px en oscuro hacen todo: el interruptor del super admin, una reserva
    con la casilla y otra sin ella, la marca del propietario (poner y quitar), la nota, la lista y Recepción.
  - Chromium a 1280 px en oscuro y WebKit a 390 px en claro miran las mismas pantallas.
  - Guion completo: 65 de 66. La única falla fue del propio guion: a mitad del pase de Chromium a 1280 px en claro,
    los mensajes de prueba que mete en la base para la lista chocaron con los de una pasada anterior (la misma
    clave). Ese pase, repetido entero: 18 de 18.
  - Sin errores en la consola y sin desplazamiento lateral a 390 px.
  - Las capturas quedaron fuera del repo, en el scratchpad de la sesión (`capturas-060`).

## Cambios respecto al plan

- **La columna de la descarga** se llama «Recordatorios por WhatsApp» y no «Acepta WhatsApp»: es el mismo nombre de la
  ficha.
- **La lista de WhatsApp** va en su propio archivo, `features/settings/whatsapp-outbox.tsx`, debajo de los emails, y
  no dentro de `email-outbox.tsx`: sólo se muestra en los negocios habilitados.
- **La tarjeta del super admin** es un componente aparte, `features/admin/whatsapp-status-card.tsx`. Si el número está
  sin configurar, dice que se siga `infra/whatsapp/GUIA.md` del backend, sin enlace: la guía no está publicada en la
  web.
- **`consentSummary`** quedó en `whatsapp-admin.ts`, junto al estado del número, y no en `whatsapp-consent.ts`.
- **Los textos de la ficha y de la nota** se escribieron como frases («Lo aceptó al reservar online el 9 de diciembre
  de 2026.», «También por WhatsApp a 3 pacientes que lo aceptaron.») en lugar de «Desde el 9 dic. 2026 · Reserva
  online».
- **El motivo `rescheduled`** (la cita cambió de fecha u hora) se agregó a la migración, aunque la tarea T001 no lo
  nombraba: así la lista dice por qué no salió el de la hora anterior.
- **La puerta de Lambda** (`src/app.ts`) deja pasar sin la firma del proxy sólo el `POST /api/whatsapp/webhook`, que
  exige su propia clave. Sin esto, Evolution no podría avisar las respuestas «BAJA».
- **El número se muestra agrupado** («+593 99 000 0000») en la casilla de la reserva y en el panel. Se vio en el
  recorrido que «+593990000000» costaba leerlo.
- **Arreglos en las pruebas:**
  - `scripts/test.ts` pasa `UPDATE_ROUTES` a las suites: sin eso no se podía rehacer la foto de las rutas;
  - el Evolution falso tiene el modo `sin-envio` (responde el estado pero falla al enviar);
  - las dos suites de WhatsApp cierran la conexión a la base al terminar, para que no se queden esperando.
- **`TABLE_INFO`** (la página de la base del super admin) nombra la tabla nueva con su regla: 180 días.

## Pendientes y riesgos

- **Pasos del dueño fuera del código:**
  - instalar el servidor en Oracle con la guía;
  - vincular el número aparte;
  - guardar las claves en GitHub y en Lambda;
  - hacer la prueba con el número real (CE-002, CE-003 y CE-008).
- **Capacidad de Oracle:** el 2026-12-09 la región de Bogotá no tenía máquinas Ampere libres («Out of capacity»). Hay
  que reintentar; si no sale, las alternativas están al final de la guía.
- **Riesgo aceptado:** WhatsApp puede bloquear el número. Si pasa, el panel dice «Desconectado», llega el aviso por
  ntfy y los emails siguen.
- **Lo no confirmado de Evolution** (research §1): el formato exacto del webhook. El código lee los dos formatos
  posibles y el paso 9 de la guía lo comprueba.
- **Si el equipo cambia el teléfono de la ficha, la marca se queda.** El plan decía anotarlo en la ayuda del
  interruptor y no se hizo: la ficha muestra el teléfono justo arriba de la marca.

## Commits

| Repo | Commit | Mensaje |
|---|---|---|
| agenda-backend | `0594c9b` | Spec 060: recordatorios de cita por WhatsApp con Evolution API, sólo a quien los acepte. |
| agenda-front | `c8987cd` | Spec 060: recordatorios de cita por WhatsApp, la parte de la web. |

## Cómo publicarlo

1. **La migración 064**, como paso aparte. La aplica el dueño en agenda-backend:

   ```
   npm run db:migrate
   ```

2. **El PR del backend** (`dev` → `main`). Sin las claves no cambia nada: el estado dice «Sin configurar», el cron no
   pone nada en cola y la reserva no muestra la casilla.
3. **El PR del front** (`dev` → `main`).
4. **El servidor**, con `infra/whatsapp/GUIA.md`: la máquina de Oracle, la instalación, vincular el número, las claves
   en GitHub y en Lambda, y la prueba.
5. **El super admin habilita los negocios**, uno por uno, en la ficha de cada negocio (pestaña Ajustes).
6. **Después de publicar, sólo mirando:**
   - en /admin → Configuración, la tarjeta «WhatsApp» dice «Conectado» después de la primera pasada del cron;
   - el registro del cron dice el estado y las cifras, sin teléfonos.

## Texto para el PR

Spec 060, recordatorios de cita por WhatsApp. Desde un número aparte de Agenda360 (Evolution API en una máquina
gratis de Oracle), sólo a los pacientes que lo aceptan en la reserva online o en su ficha, con baja respondiendo
BAJA. El super admin habilita cada negocio y ve el estado del número. Con migración 064, que se aplica antes. Sin
las claves del servidor queda apagado. Reporte:
https://github.com/jhordan-huera/agenda-backend/blob/main/specs/060-recordatorios-whatsapp/reporte.md
