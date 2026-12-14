# Reporte final: Soporte de Agenda360 por Telegram

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

**Estado**: Implementada en dev (2026-12-10); se publica el 2026-12-14 apagada, con la 062 · **Fecha**: 2026-12-14

**Repos**: los dos · **Migración**: Sí, en la de la spec 062: `065_avisos_telegram.sql` (`telegram_support_messages`)

## Resumen

El profesional que tiene su Telegram conectado (spec 062) puede escribirle al equipo de Agenda360 en el mismo chat
del bot, con texto, fotos o archivos. El mensaje llega al grupo de soporte del equipo con su nombre y su negocio. El
equipo responde ahí mismo y la respuesta le llega por el bot, firmada «Soporte de Agenda360». Agenda360 no guarda
los mensajes.

**Primera publicación (2026-12-14):** sale apagada, como la parte de Telegram de la 062. Se activa al poner las
claves del bot y `TELEGRAM_SUPPORT_CHAT_ID`.

## Qué se entrega

| Historia | Prioridad | Estado | Notas |
|---|---|---|---|
| H1 – El profesional le escribe al soporte desde el bot | P1 | Hecha | Apagada en producción |
| H2 – El equipo responde desde el grupo | P1 | Hecha | Apagada en producción |
| H3 – El dueño elige el grupo de soporte | P1 | Hecha | Falta crear el grupo |

No hay `tasks.md`: se implementó siguiendo el plan.

## Comprobación

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Escribir al soporte con texto, fotos o archivos | Cumple | `telegram.test.ts`: «el texto libre de Valeria llega al grupo…», «una captura también llega (con su línea)» |
| RF-002 – `/soporte` explica cómo | Cumple | «/soporte explica cómo escribir, que se responde aquí y que no envíe datos clínicos (y no va al grupo)»; el comando está en la lista |
| RF-003 – La línea con el nombre y el negocio, y el mensaje debajo | Cumple | La línea y la copia (`copyMessage`); cada negocio escribe con su línea («el del otro negocio también escribe (su línea dice su negocio)») |
| RF-004 – La confirmación, como mucho cada 10 minutos | Cumple | «la confirmación no se repite antes de 10 minutos», «pasados 10 minutos, vuelve a salir» |
| RF-005 – Más de 30 en una hora no llegan | Cumple | «más de 30 mensajes en una hora: no llega al grupo y le pide esperar» |
| RF-006 – Sin conexión no hay soporte | Cumple | «quien no está conectado no llega al soporte», «ni con una foto» |
| RF-007 – La respuesta le llega a ese profesional, sin quién respondió | Cumple | «la respuesta en el grupo le llega a Valeria, firmada «💬 Soporte de Agenda360»», «y a nadie más», «cada respuesta va al chat de su mensaje». En local, la respuesta del grupo llegó al chat real del dueño |
| RF-008 – Respuestas con foto o archivo | Cumple | «responder a la línea con el nombre, con una foto: le llega al otro» |
| RF-009 – 👍 al entregar y aviso si no se pudo | Cumple | «el bot le pone 👍», y los avisos en el grupo por bloqueo, desconexión o mensaje de más de 30 días |
| RF-010 – Lo que no responde a un profesional no sale | Cumple | «lo que el equipo conversa en el grupo (sin responder a nadie) no sale» y las respuestas a otros mensajes del bot |
| RF-011 – El grupo lo elige el dueño en la configuración | Cumple | Sin `TELEGRAM_SUPPORT_CHAT_ID`, «le dice que el soporte no está disponible (y no se reenvía a ningún lado)» |
| RF-012 – `/soporteaqui` sólo da el id | Cumple | «sólo responde con su id y cómo usarlo», «y no lo convierte en el de soporte» |
| RF-013 – No lee otros grupos | Cumple | «otro grupo: no se lee» |
| RF-014 – Sin el texto ni los archivos en la base | Cumple | «sin el texto ni los archivos: la base no tiene dónde guardarlos»; el cron borra la relación a los 30 días |
| RF-015 – Registros sin texto ni nombres | Cumple | «el registro no lleva los mensajes ni los nombres» |
| RF-016 – La página de privacidad | Cumple | `privacy-page.tsx`, sección 8 |
| RF-017 – Sin costo ni servidor nuevo | Cumple por diseño | El mismo bot y la misma entrada de la 062 |
| RF-018 – No cambia el resto | Cumple | Las pruebas de la 062 pasan; sólo cambia la respuesta al texto libre |
| CE-001 – El mensaje aparece en el grupo en menos de 5 s | Sin comprobar | `copyMessage` necesita un mensaje real: el dueño no llegó a escribirle al bot en la prueba local. Se prueba al activar Telegram |
| CE-002 – La respuesta llega en menos de 5 s | Cumple en local | La respuesta del grupo llegó al momento al chat del dueño (2026-12-10) |
| CE-003 – El 100 % de las respuestas llega al correcto o se avisa | Cumple | Pruebas de entrega y de cada aviso de fallo |
| CE-004 – 0 mensajes guardados | Cumple | La tabla sólo tiene ids y fechas |
| CE-005 – 0 de grupos ajenos y 0 de no conectados | Cumple | Pruebas de otros grupos y de chats sin conexión |
| CE-006 – Las pruebas de antes siguen igual | Cumple | Todas las suites pasan |

**Pruebas automáticas:** las mismas de la spec 062 (van en `tests/telegram.test.ts`), ver su
[reporte](../062-avisos-telegram-profesional/reporte.md).

## Cambios respecto al plan

Ninguno.

## Pendientes y riesgos

- **Para activarlo:**
  - el dueño crea el grupo de soporte, agrega a @agenda360bot y escribe `/soporteaqui`;
  - pone ese id en `TELEGRAM_SUPPORT_CHAT_ID`, en la Lambda y en GitHub, junto a las claves de la 062;
  - prueba con un mensaje real (CE-001).
- **Telegram no cifra de punta a punta los chats con bots**: por eso el bot pide no enviar datos clínicos.

## Commits

| Repo | Commit | Mensaje |
|---|---|---|
| agenda-backend | `c0c96b7` | Specs 062 y 063: avisos al profesional por Telegram, su agenda en el calendario del celular y el soporte por el mismo bot. |
| agenda-front | `7188f90` | Specs 062 y 063: la parte de la web de los avisos por Telegram… |

## Cómo publicarlo

Va junto con la spec 062: la misma migración, el mismo PR del backend y el mismo del front. Sale apagada hasta poner
las claves y el grupo.

## Texto para el PR

Spec 063, soporte de Agenda360 por el bot de Telegram: el profesional escribe en el chat, el equipo responde desde el
grupo de soporte, sin guardar los mensajes. Sale apagada, con la 062. Reporte:
https://github.com/jhordan-huera/agenda-backend/blob/main/specs/063-soporte-telegram/reporte.md
