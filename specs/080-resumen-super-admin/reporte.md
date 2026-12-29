# Reporte final: el Resumen del super admin, como centro de control

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-29, PR back #131, front #127 y #128) · **Fecha**: 2026-12-29 · **Repos**: los dos · **Migración**: ninguna

## Resumen

Al entrar a `/admin`, lo primero es lo que hay por resolver. Después, las cifras del mes con su mini gráfica, la tarjeta grande con el día a
día, lo cobrado por mes, las citas por negocio, los planes, las oportunidades y la salud del sistema en una sola tarjeta.

## Comprobación

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001, RF-002 – Lo cobrado | Cumple | `admin-overview.test.ts`: coincide con «Cobrado» en Cobros y compara los mismos días |
| RF-003 – Lo mismo que el menú | Cumple | `admin-pending.test.ts` y `check:overview` |
| RF-004, RF-005 – La salud | Cumple | `check:overview` y recorrido con fallas simuladas |
| RF-006 – Colores de la paleta | Cumple | Recorrido en claro y en oscuro |
| RF-007 – De 320 a 1440 px | Cumple | Siete anchos en los dos modos: nada se sale |
| RF-008 – Sin datos de pacientes | Cumple | La respuesta sólo suma cifras y nombres de negocios |
| CE-001 – Menos de 1.400 px a 1440 | Cumple | 1.394 px (antes 2.695) |
| CE-002 – Menos de 3.000 px a 390 | Cumple | 2.976 px (antes 4.202) |
| CE-003 – Lo pendiente y lo cobrado, sin deslizar | Cumple | Captura a 1440 × 900 |

**Recorrido en local**, con datos inventados: 19 casos (cambiar de cifra, detalles, enlaces, sin nada pendiente, sin cobros, con la API
anterior, con fallas, con descuentos y con la hoja de Google caída).

## Cambios respecto a la propuesta

- «Citas agendadas» va sólo en la tarjeta grande: en la fila de cifras se repetía.
- Los descuentos por referidos salen al final y sólo si hay alguno sin aplicar.
- Las solicitudes de plan se responden en «Planes»; desde el Resumen, con un toque.

## Publicación

1. PR `dev` → `main` del backend y después el del front. Sin migración ni variables.
