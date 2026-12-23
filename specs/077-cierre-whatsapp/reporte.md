# Reporte final: el cierre del día por WhatsApp

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Hecha; publicación autorizada por el dueño el 2026-12-23 · **Fecha**: 2026-12-23 · **Repos**: los dos · **Migración**: 071

## Resumen

Al terminar la jornada, cada profesional recibe por WhatsApp sus citas de hoy sin marcar, con botones dentro del chat:
«Asistió», «Asistió, no pagó» y «No asistió». Al tocar uno, la cita cambia en la agenda y el chip contesta cómo quedó.

## Qué se entrega

| Historia | Prioridad | Estado |
|---|---|---|
| H1 – Marcar las citas del día sin entrar al panel | P1 | Hecha |
| H2 – Si los botones no se ven | P1 | Hecha |
| H3 – Verlo en el panel | P2 | Hecha |

- **agenda-backend:** migración 071, `team-closing.ts`, los botones en el envío y la lectura, la espera conectada
  (`scripts/whatsapp-cierre.ts` y su paso en el cron) y «Asistió, no pagó» sin marcar el pago.
- **agenda-front:** los botones en el chat de /admin → WhatsApp y el texto de la tarjeta del negocio.
- **Constitución:** 1.75.0 en los dos repos.

## Comprobación

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – Una vez al día, al cierre | Cumple | Antes de la hora no sale nada; después, una sola vez |
| RF-002, CE-003 – Sólo lo que falta marcar | Cumple | Lo marcado en el panel no sale |
| RF-003 – Sólo negocios encendidos | Cumple | Con el negocio apagado no se pone en cola |
| RF-004 – Botones dentro del chat | Cumple | Vistos y tocados en el celular del dueño, con citas inventadas |
| RF-005 – Cambia como en el panel, sin escribir al paciente | Cumple | Estado y pago de cada respuesta; los emails de la cita, iguales antes y después |
| RF-006 – A la actividad | Cumple | Con el profesional o «WhatsApp del negocio», y «(por WhatsApp)» |
| RF-007, CE-002 – Sólo el número de la agenda | Cumple | El botón tocado desde otros dos números no cambia nada |
| RF-008 – Conectado mientras falten respuestas | Cumple | Termina al contestar la última, y no se conecta si no hay nada que esperar |
| RF-009 – A medias y sin datos en el registro | Cumple | Textos con «Martina Z.»; el registro, sólo con cifras |
| CE-001 – Menos de 10 segundos | En la prueba del celular | Llegó en segundos con el chip conectado. Falta verlo con el cron publicado |

**Recorrido en local** con Playwright: 1440 × 900 en claro y 390 × 844 en oscuro, sin errores en la consola. Las capturas
quedaron fuera del repo.

**Pruebas automáticas:** backend, todas las suites, `typecheck` y `check:modules`; front, `tsc -b`, oxlint, los 24 `check:*` y
el build.

## Cambios respecto al plan

- **Un error encontrado por la prueba:** la consulta que pone el cierre en cola fallaba por los tipos de los datos y no habría
  salido ninguno. Corregido antes de publicar.

## Pendientes y riesgos

- **Los botones no son oficiales:** WhatsApp puede dejar de mostrarlos. Queda responder «sí», «no pagó» o «no».
- **El primer cierre real** se revisa el día de la publicación: las pruebas usan un WhatsApp falso.
- **Más tiempo conectado:** el chip pasa conectado hasta 2 horas por la tarde si alguien no contesta. Puede subir el riesgo de
  bloqueo, que el dueño aceptó en la spec 071.
