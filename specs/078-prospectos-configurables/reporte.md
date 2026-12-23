# Reporte final: configurar los prospectos

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada el 2026-12-23 (PR back #119, front #115) · **Fecha**: 2026-12-23 · **Repos**: los dos · **Migración**: 073

## Resumen

Los prospectos tienen el estado «No respondió», y ninguna lista está escrita en el código: los estados, lo que sigue en cada uno,
lo que se anota, las prioridades y los mensajes se cambian en /admin → Prospectos → Más opciones → Configurar.

## Qué se entrega

| Historia | Prioridad | Estado |
|---|---|---|
| H1 – Marcar a quien no respondió | P1 | Hecha |
| H2 – Cambiar las listas sin tocar el código | P1 | Hecha |
| H3 – La hoja de Google sigue al panel | P2 | Hecha |

- **agenda-backend:** migración 073, `options.ts`, tres rutas nuevas y la versión 2 del código de la hoja.
- **agenda-front:** la ventana «Configurar», la de «Actualizar la hoja», y las reglas, la ficha, los filtros y el Excel con lo
  configurado.
- **Constitución:** 1.77.0 en los dos repos.

## Comprobación

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – «No respondió» | Cumple | En la ficha y al anotar, con su próximo paso en 7 días |
| RF-002 – Nada en el código | Cumple | La prueba busca los nombres en el código, en el de la hoja y en la plantilla |
| RF-003 – Lo de antes se conserva | Cumple | Las comprobaciones anteriores, iguales; los mensajes, comparados en 12 especialidades |
| RF-004 – Avanza y no retrocede | Cumple | A un interesado, «No respondió» sólo le pone el próximo paso |
| RF-005 – Lo que no tiene sentido no se guarda | Cumple | 17 casos, cada uno con su mensaje |
| RF-006 – Sólo el super admin, sin contactos ni actividad | Cumple | 403 y 401; la base y la actividad, revisadas |
| RF-007 – Sin volver a pegar el código | Cumple | Con la versión 1 se lee, se escribe y avisa |
| CE-001, CE-002 | Cumple | Recorrido en local |
| CE-003 – Los negocios quedan igual | Falta verlo publicado | En local, con 34 negocios de mentira, quedan igual |

**Recorrido en local** con Playwright y una hoja de Google de mentira: 1295 × 900 en claro y 390 × 844 en oscuro, sin errores en
la consola. La hoja de verdad se prueba con el dueño, al pegar el código nuevo.

## Cambios respecto al plan

Ninguno.

## Publicación

1. El dueño aplica la migración 073.
2. PR `dev` → `main` del backend, y después el del front.
3. El dueño pega el código nuevo en su hoja: «Actualizar la hoja», en la página de Prospectos.
