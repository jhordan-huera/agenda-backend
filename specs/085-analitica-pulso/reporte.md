# Reporte: el Pulso

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Fecha**: 2027-01-01 · **Estado**: Terminada, sin publicar

| Requisito | Prueba |
|---|---|
| RF-001 | Las cinco vistas de antes, abiertas una por una. «Registrados por mes» pasó a la gráfica grande; sus cifras siguen en el Excel |
| RF-002 | `analytics-patients.test.ts` (los días suman lo mismo que las cifras en seis periodos) y `check:analytics-patients` |
| RF-003 y RF-005 | Recorrido en 9 anchos, de 280 a 2560 px; con la pantalla en oscuro, a 390 y 1280 px |
| RF-004 | En la página: animaciones en marcha al abrir, ninguna al cambiar de cifra ni con «reducir movimiento» |

Pasan todas las suites del servidor y las comprobaciones de la web. Para publicarla: el servidor, una pasada del cron y después la web.
