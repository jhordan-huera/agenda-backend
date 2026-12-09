# Reporte final: El motivo de la cancelación de una cita

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-09, PR back #92 y front #77) · **Fecha**: 2026-12-09

**Repos**: los dos · **Migración**: Sí: `063_motivo_cancelacion.sql`

## Resumen

Cuando el equipo cancela una cita, ahora elige por qué: «El paciente avisó que no puede», «El profesional no puede
atender», «Se cambió a otra fecha» u «Otro», con una nota opcional de hasta 300 caracteres. Sin motivo no se cancela,
cancele desde donde cancele: la ficha, «ésta y las siguientes», el formulario, «Por cerrar» o la corrección de una
atendida. El paciente, desde «Tu cita», puede decir su motivo o no. La ficha muestra el motivo, la nota, quién canceló
y cuándo; el historial del paciente, el motivo; la actividad, el motivo sin la nota. Nada de esto sale en los emails,
los avisos ni el WhatsApp.

## Qué se entrega

| Historia | Prioridad | Estado | Notas |
|---|---|---|---|
| H1 – El equipo cancela con motivo | P1 | Hecha | La ficha, el formulario y «Por cerrar» (estos dos, ver «Cambios respecto al plan») |
| H2 – La serie y la corrección | P2 | Hecha | |
| H3 – El paciente dice su motivo | P3 | Hecha | Opcional |
| Descarga de datos | — | Hecha | Dos columnas nuevas en `citas.xlsx` |

## Comprobación

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – la ficha pide uno de los cuatro motivos, con nota opcional de hasta 300 | Cumple | Recorrido en Chromium: los cuatro motivos, «Otro» sin nota, una nota de 300 que se guarda entera y el campo que no deja escribir la 301. Prueba `cancel-reasons`: sin motivo, con un motivo de otra lista, con cada motivo y una nota de 301 |
| RF-002 – «ésta y las siguientes» con el mismo motivo y nota | Cumple | Recorrido en los dos navegadores: las 3 citas siguientes quedan con el mismo motivo y la misma nota, y la anterior no cambia. Prueba `cancel-reasons` |
| RF-003 – la corrección a «Cancelada» pide el motivo; su texto es la nota | Cumple | Recorrido en los dos: sin motivo no corrige; con motivo, la nota es el texto de la corrección. Prueba y `check:cancel-reasons` |
| RF-004 – la API rechaza la cancelación del panel sin motivo y pide actualizar la página | Cumple | Prueba `cancel-reasons`: la ficha, la serie, la corrección, el formulario al crear y al editar, y «Por cerrar», todos con el mensaje «Elige el motivo de la cancelación. Si no ves dónde, actualiza la página.»; la cita no cambia. El recorrido no simuló un panel viejo: lo cubre la prueba |
| RF-005 – quién puede cancelar no cambia | Cumple | Sin cambios en los permisos. Pasan `multi-agenda` y `security-scope`, y la prueba de una profesional que no ve la cita de otra agenda |
| RF-006 – «Tu cita» con motivo y nota opcionales, con «Lo verá el consultorio» | Cumple | Recorrido: con motivo y nota (Chromium), con motivo sin nota (WebKit) y sin motivo (los dos). Prueba `cancel-reasons` |
| RF-007 – las reglas de «Tu cita» no cambian | Cumple | `appointment-page` pasa igual. El recorrido canceló citas con más de 24 h de antelación |
| RF-008 – la ficha muestra motivo, nota, quién y cuándo | Cumple | Recorrido: «Motivo: …», la nota y «Cancelada por (nombre) el …»; las del paciente, «Motivo del paciente: …» y «Cancelada por el paciente desde su email el …». Una del paciente sin motivo sólo dice quién y cuándo |
| RF-009 – el historial muestra el motivo al lado de «Cancelada» | Cumple | Recorrido: en el computador, en la tabla, bajo «Cancelada»; en el celular, en la tarjeta. Entero, sin recortar |
| RF-010 – la actividad registra el motivo; de la nota, sólo que la hubo | Cumple | Recorrido: «Motivo de la cancelación: — → …» y «Nota de la cancelación: modificado», sin ninguna nota copiada. Prueba: la ficha, la serie, la corrección, el formulario y «Tu cita». El texto de la corrección sigue saliendo como motivo de la corrección (spec 020), como dice el plan |
| RF-011 – la descarga lleva el motivo y la nota | Cumple | Prueba de `GET …/export/appointments` y `check:cancel-reasons` (`citas.xlsx`, también con un backend anterior que no los manda) |
| RF-012 – motivo y nota fuera de emails, copias, WhatsApp, invitaciones, avisos y analítica | Cumple | Prueba `cancel-reasons`: asunto, texto, HTML y calendario de los emails, y los avisos al celular. Recorrido: los 12 emails, la campana, los avisos al celular y las invitaciones de la base local, sin ningún motivo ni nota. El WhatsApp, la analítica y ntfy no leen los campos nuevos |
| RF-013 – al dejar de estar cancelada se quitan; la actividad conserva el motivo | Cumple | Prueba: volver a Confirmada deja las cinco columnas vacías y la actividad dice «El profesional no puede atender → —» |
| RF-014 – las canceladas de antes no muestran nada | Cumple | Recorrido: la ficha de una cancelada de antes no tiene el bloque del motivo. La migración no rellena nada |
| RF-015 – claro y oscuro, celular y computador, Geist Mono, contraste, foco, teclado, un toque | Cumple | 43 capturas en Chromium 1440 claro y WebKit 390 oscuro. Con el teclado: Tab llega a los motivos, las flechas eligen, Tab pasa a la nota, Enter confirma y Escape cierra sin cancelar. El foco es un anillo de 3 px, medido en el estilo (capturas 24 y 25). `check:contrast` pasa |
| RF-016 – elegir el motivo no hace saltar el diálogo | Cumple (medido) | El botón de confirmar, la nota y el diálogo quedan en la misma posición antes y después de elegir, en los dos navegadores (y=675 → 675 y 640 → 640). La nota está a la vista desde que se abre |
| RF-017 – la constitución recoge la regla | Cumple | 1.56.0 en los dos repos, iguales (principios II y III) |
| CE-001 – las pruebas del backend | Cumple | Suite nueva `cancel-reasons` (51 comprobaciones) y 16 suites ajustadas |
| CE-002 – como mucho un toque más | Cumple (medido: 3 toques, antes 2) | Recorrido: «Cancelar cita», el motivo y confirmar. Antes, «Cancelar cita» y confirmar (`ConfirmDialog` en `HEAD`) |
| CE-003 – recorrido con capturas | Cumple | 117 de 121 comprobaciones en el guion completo; las 4 que fallaron eran comprobaciones mal escritas (ver abajo) y pasan 10 de 10 al repetirlas. Sin errores en la consola ni desbordes de lado |
| CE-004 – las comprobaciones pasan | Cumple | Ver «Pruebas automáticas» |
| CE-005 – el dueño ve las capturas y aprueba | Sin comprobar | Las capturas están listas para que el dueño del producto las vea |

**Las 4 comprobaciones del recorrido que fallaron** eran del guion, no de la app:
- el historial: tomó primero la tarjeta del celular, que en el computador está oculta;
- la nota larga en el celular: midió también el alto, y la ficha se desplaza; de lado no se sale;
- la actividad, en los dos navegadores: contó como nota copiada el texto de la corrección, que sale ahí desde la
  spec 020 como motivo de la corrección.

Se corrigieron en el guion y se repitieron sin cambiar datos (10 de 10).

**Pruebas automáticas**:
- agenda-backend: `npm run typecheck` sin errores; `npm test` 83 de 83 suites; la migración 063 aplicada en local
  por `npm run dev:local`.
- agenda-front: `npm run build` y `npm run lint` sin errores; los 17 `check:*` pasan, con el nuevo
  `check:cancel-reasons` (47 comprobaciones).
- `npm run sync:shared`: el código compartido ya estaba igual en los dos repos.

## Cambios respecto al plan

- **El formulario sigue ofreciendo «Cancelada» y pide ahí el motivo.** El plan lo quitaba, pero chocaba con una
  decisión guardada del dueño (2026-10-17): una sesión que ya pasó se puede registrar como Completada, No asistió o
  Cancelada. Al elegir «Cancelada» salen los mismos motivos y la nota bajo el estado.
- **«Por cerrar» pide el motivo.** Era una sexta forma de cancelar que el plan no listaba: su botón «Cancelada», en la
  lista y en la pantalla que bloquea el panel, abre el mismo diálogo.
- **El historial en el computador** es una tabla que el plan no nombraba. El motivo va bajo «Cancelada». En la
  tarjeta del celular ya no se recorta.
- **La actividad de «ésta y las siguientes»** guardaba el motivo con el valor anterior vacío, y la pantalla lo
  mostraba como «modificado». Ahora dice «— → motivo», como las demás.
- **Las suites que cancelan** mandan el motivo cada una; no hizo falta una función común.
- **La migración se probó con `npm run dev:local`**, que la aplica al arrancar, y no con `npm run db:migrate`, que
  lee la base del `.env`.
- **Los emails del recorrido sí salieron**: con la cuenta de Gmail en el `.env`, `dev:local` los envía todos al buzón
  de pruebas del dueño. Fueron 12 (cancelación y copia al profesional del formulario y de «Tu cita»).

## Pendientes y riesgos

- **El orden de publicación importa**: el front antes que el backend. Con el backend nuevo y el front de antes, el
  panel no puede cancelar y muestra el mensaje de actualizar la página.
- **El texto de la corrección queda en la actividad**, como desde la spec 020, y ahora también es la nota de la
  cancelación. Lo escribe el propietario para explicar la corrección; el plan lo dejó así.
- **El diálogo de la corrección en el celular** se desplaza por dentro con los motivos: el título y el botón quedan
  fuera de la vista hasta desplazar.
- **Los motivos son fijos.** Otro motivo necesita una spec corta con su migración.
- **Las alertas de seguridad de Dependabot** (cross-spawn y terser) se cierran al llegar a main con el próximo PR.

## Commits

Sin commits todavía: los cambios están en dev, sin confirmar, en los dos repos.

| Repo | Commit | Mensaje |
|---|---|---|
| agenda-backend | — | — |
| agenda-front | — | — |

## Cómo publicarlo

1. El dueño del producto aplica la migración 063 con `npm run db:migrate` en agenda-backend, antes que lo demás.
   Sólo añade columnas vacías y sus `check`: las citas de hoy los cumplen.
2. PR `dev` → `main` del **front** primero. Esperar a que Vercel lo publique («Ready»).
3. Después, el PR `dev` → `main` del **backend** (Lambda y, de respaldo, Vercel).
4. Después de publicar, sólo mirando: cancelar una cita en el panel pide el motivo, la ficha lo muestra, y «Tu cita»
   ofrece el motivo opcional.

## Texto para el PR

Spec 058: al cancelar una cita, el equipo elige el motivo (cuatro fijos y una nota opcional de hasta 300 caracteres)
en la ficha, la serie, el formulario, «Por cerrar» y la corrección; el paciente puede decir el suyo desde «Tu cita».
La ficha, el historial, la actividad (sin la nota) y la descarga lo muestran; los emails y los avisos no. **Migración
063** (aplicarla antes) y **el front antes que el backend**. Reporte:
https://github.com/jhordan-huera/agenda-backend/blob/main/specs/058-motivo-cancelacion/reporte.md
