# Plan: el Pulso

**Spec**: [spec.md](./spec.md) · **Rama**: `dev` · **Fecha**: 2027-01-01

- **Servidor:** `days` en cada negocio de «Pacientes e ingresos», sólo los días con algo. La preparación lleva versión: la de antes se rehace en
  la siguiente pasada del cron. Sin migración. La ruta da también `from` y `to`.
- **Página:** `pulse-view.ts` (las cuentas), `pulse-panel.tsx` (la gráfica) y `patients-tab.tsx` (el Resumen). El oscuro sale de
  `modeContainer`, con el modo de las gráficas fijado en oscuro. Las demás vistas no cambian: sólo se agrupan, y los enlaces con `?pestana=`
  siguen sirviendo.
- **Constitución:** cambia el «Tablero compacto» (1.87.0), a pedido del dueño.
- **Pruebas:** `analytics-patients.test.ts`, `check:analytics-patients` y el recorrido de 280 a 2560 px con clics y teclado.
