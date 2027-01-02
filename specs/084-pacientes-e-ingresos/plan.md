# Plan: pacientes e ingresos en la analítica

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2027-01-01

## Constitución

- **II (privacidad):** sólo cuentas por negocio. ✓
- **III (analítica):** la prepara el cron, sin negocios suspendidos, con la gama de la marca y sin donas. Pasa a seis pestañas. ✓
- **VIII:** archivos nuevos junto a los de la analítica: `analytics-patients.ts` y `features/admin/analytics/patients/`. ✓

## Servidor

- `buildPatients`: seis consultas agregadas, para «desde el inicio», 30 días, 90 días y cada mes.
- **Sin migración:** va en `patients`, dentro de la foto de 30 días de hoy. Al prepararla, las fotos de antes la sueltan, para no repetirla.
- `GET /admin/analytics/patients?period=all|30|90|AAAA-MM`: sólo viaja el periodo pedido.
- Si falla, lo demás de la analítica queda y se reintenta en la próxima pasada.

## Pantalla

- Ocho cifras y ocho gráficas: área con columnas, columnas apiladas, columnas, línea, barras, embudo, mapa de calor y distribución. Debajo, la
  tabla de negocios, que en el celular son tarjetas.
- En el celular las pestañas van en dos filas de tres; con menos de 1536 px, con su nombre corto.

## Pruebas

`analytics-patients.test.ts`, `check:analytics-patients` y el recorrido de 280 a 2560 px.
