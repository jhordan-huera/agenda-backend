# Reporte final: la lista del día de los prospectos

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (PR back #129, front #125) · **Fecha**: 2026-12-29 · **Repos**: los dos · **Migración**: 075

## Resumen

Cada mañana llega un aviso con cuántos prospectos hay para escribirles. Al tocarlo se abre la lista, con un negocio a la vez y su
mensaje listo. El mensaje siempre lo envía el dueño.

## Comprobación

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – El sistema no escribe | Cumple | Sólo se abre WhatsApp al tocar el botón; nada pone mensajes en la cola del chip |
| RF-002 a RF-004 – A quién elige | Cumple | `check:prospects`, 12 comprobaciones |
| RF-005 – Una vez y sin nombres | Cumple | `prospects-daily.test.ts`: segundo pedido, registros, campana y ntfy |
| RF-006 – Las mismas cifras | Cumple | Un solo archivo de reglas para la web y la API |
| RF-007 – Configurable | Cumple | Recorrido en local y 6 casos que no se guardan |
| RF-008 – Sin contactos | Cumple | La base, los registros y la actividad, revisados en la prueba |
| CE-001, CE-002 | Cumple en local | Falta verlo con la hoja de verdad y en el celular del dueño |

**Recorrido en local** con una hoja de Google de mentira: 1295 × 900 en claro y 390 × 844 en claro y en oscuro.

## Cambios respecto al plan

En el Excel del sistema (sin hoja de Google) el aviso va sin cifras.

## Publicación

1. El dueño pone `PROSPECTS_CRON_SECRET` en Lambda y en los secretos de GitHub, con el mismo valor.
2. Se aplica la migración 075.
3. PR `dev` → `main` del backend y después el del front.
