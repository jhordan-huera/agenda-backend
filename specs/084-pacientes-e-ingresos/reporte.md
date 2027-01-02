# Reporte: pacientes e ingresos en la analítica

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Fecha**: 2027-01-01 · **Estado**: Terminada y publicada (2027-01-01, PR back #138, front #139)

## Qué se entregó

La pestaña «Pacientes e ingresos», la primera de Analítica: ocho cifras, ocho gráficas, la tabla de negocios y el Excel.

## Cómo se comprobó

| Requisito | Prueba |
|---|---|
| RF-001 a RF-003 y RF-005 | `analytics-patients.test.ts`, con cifras contadas a mano |
| RF-004 | `check:analytics-patients` |
| RF-006 | En la página: se mueve al abrir la pestaña; al elegir un negocio o con «reducir movimiento», nada |
| RF-007 | Recorrido en 10 anchos, de 280 a 2560 px; en oscuro, a 390 y 1280 px |

Las 108 suites del servidor y las 30 comprobaciones de la web pasan. Las mismas consultas, sólo en lectura, se compararon con los totales de
producción y coinciden.

## Cómo publicarla

Sin migración. Primero el servidor y después la web. Las cifras salen con la primera pasada del cron que ya tenga este código.
