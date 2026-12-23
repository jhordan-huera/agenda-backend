# Reporte final: los mensajes del WhatsApp del equipo, como un chat

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-23, PR backend #111 y front #105). Los colores de WhatsApp, también (front #106); a los desconocidos ya no se les contesta (backend #116) · **Fecha**: 2026-12-23

**Repos**: los dos · **Migración**: 069

## Resumen

/admin → WhatsApp muestra lo que envía el chip del equipo y lo que responden los profesionales, como un chat: la lista a la
izquierda y la conversación a la derecha; en el celular, primero la lista. Es sólo para ver.

## Qué se entrega

| Historia | Prioridad | Estado |
|---|---|---|
| H1 – Ver lo que se le envió a cada profesional | P1 | Hecha |
| H2 – Ver lo que responden | P1 | Hecha |
| H3 – En el celular | P2 | Hecha |

- **agenda-backend:** migración 069 (`body` y `received`), el texto guardado al enviar, las respuestas de los
  profesionales, `team-chats.ts` y sus dos rutas de lectura.
- **agenda-front:** la página, el menú «WhatsApp», «Ver los mensajes» en la tarjeta del chip y `check:whatsapp-chat`.
- **Constitución:** 1.67.0 en los dos repos.

## Comprobación

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Sólo el super admin | Cumple | 403 al propietario; 404 con un chat que no existe |
| RF-002, CE-001 – El texto que se ve es el que salió | Cumple | La prueba compara todos los textos enviados por el WhatsApp falso con los del chat |
| RF-003, CE-003 – Sólo las respuestas de los profesionales | Cumple | Guardada una vez aunque llegue dos, con la hora en que se escribió; la de un desconocido y la de un negocio apagado, no |
| RF-004 – Sólo para ver | Cumple | La página lo dice y no tiene dónde escribir |
| RF-005 – Número tapado, pacientes a medias | Cumple | Las respuestas de la API no traen el número ni el apellido |
| RF-006 – Se borran al empezar el mes (cambiado el 2026-12-23) | Cumple | `whatsapp-team.test.ts`, con fechas fijas: el 31 siguen; el 1 se borran, menos las últimas 24 horas; el 2, todos |
| RF-007 – El registro del cron, sin textos ni números | Cumple | La prueba lo busca en el registro |
| RF-008 – No va a la actividad | Cumple | La actividad queda igual |
| H1 – En cola, no enviado y anteriores | Cumple | Con el texto que saldría; con su motivo; «su texto no se guardó» |
| H3 – En el celular | Cumple | 390 × 844: la lista, el chat en lo último, la flecha y «atrás» |

**Recorrido en local** con Playwright: 1440 × 900 en claro y 390 × 844 en oscuro, sin errores en la consola. Las capturas
quedaron fuera del repo.

**Pruebas automáticas:** backend, las 93 suites, `typecheck` y `check:modules`; front, `tsc -b`, oxlint, los 23 `check:*` y el
build.

## Cambios respecto al plan

- **Los colores de WhatsApp en el recuadro** (pedido del dueño ya publicada): `whatsapp-colors.css`, sólo en el front. Los
  grises, el azul de los enlaces y el rojo van un poco más marcados para que se lean: `check:whatsapp-chat` mide 4,5:1.
- **Los enlaces de los mensajes se ven pero no se abren:** llevan al panel del negocio, donde el super admin no entra así.
- **La prueba de la agenda de la mañana (spec 071)** fallaba de 6:00 a 11:00 de Ecuador, también con el código publicado:
  la agenda ya había salido en un paso anterior. Corregida.

## Pendientes y riesgos

- **Las respuestas reales se comprueban al publicar:** las pruebas usan un WhatsApp falso. El id y la hora de cada mensaje
  salen de Baileys.
- Un profesional puede escribir datos de un paciente: sólo lo ve el super admin y se borra al empezar el mes siguiente.

## Cómo publicarlo

1. Aplicar la migración 069 (`npm run db:migrate`).
2. PR `dev` → `main`, primero en agenda-backend y después en agenda-front.
3. Para probarlo: /admin → WhatsApp.

## Texto para el PR

Spec 074: los mensajes del WhatsApp del equipo como un chat en /admin → WhatsApp, con lo que se envió y lo que respondieron
los profesionales. Migración 069 antes de fusionar. Reporte: `specs/074-whatsapp-chat/reporte.md`.
