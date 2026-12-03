# Reporte final: El paso «Pago» en la reserva y el logo del negocio en el panel

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-03, PR back #86 y front #71) · **Fecha**: 2026-12-03

**Repos**: los dos · **Migración**: No

## Resumen

**El paso «Pago».** Después de confirmar la cita, si la cita se cobra y el negocio recibe transferencias, el paciente
ve un paso «Pago» con las cuentas para copiar y puede subir ahí mismo la foto o el PDF del comprobante. Es opcional:
con «Lo subo después» la cita queda igual de reservada, y en la pantalla final puede volver con «Ver los datos del
pago». El círculo «Pago» se ve desde el inicio, así el número de pasos no cambia al confirmar.

**El logo del negocio en el panel.** El menú del panel muestra el logo del negocio en lugar del calendario de
Agenda360. Sin logo se ve el calendario de siempre, y el super admin sigue viendo el calendario.

## Qué se entrega

| Historia | Prioridad | Estado | Notas |
|---|---|---|---|
| H1 – El paciente envía el comprobante al reservar | P1 | Hecha | |
| H2 – El paso «Pago» sólo aparece cuando hay algo que pagar | P1 | Hecha | |
| H3 – El panel con el logo del negocio | P2 | Hecha | Un logo muy ancho se ve pequeño en el hueco de 36 px |

## Comprobación

**Cómo se recorrió.** Los recorridos se hicieron en local con `dev:local`. La reserva y la subida del comprobante
fueron simuladas en el navegador, para no enviar emails. La página pública sí se pidió a la API real.

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – el paso «Pago» cuando se cobra y hay transferencia | Cumple | Recorrido: con precio y cuentas sale el paso «Pago»; sin precio o sin cuentas, directo a «¡Cita reservada!»; `check:booking-page` con el recargo a domicilio |
| RF-002 – el círculo «Pago» desde el inicio | Cumple | Recorrido: 5 círculos al abrir y los mismos en «Pago»; 6 con varias agendas. Con «el primero disponible» sale si alguna agenda tiene cuentas, y se va al elegir una agenda sin cuentas |
| RF-003 – los sí/no sin cuentas ni precio oculto | Cumple | `security.test.ts` y `payments.test.ts`; el recorrido lo comprobó contra la API real: trae los sí/no y no trae las cuentas |
| RF-004 – la cita queda hecha antes; decide la respuesta | Cumple | Recorrido: una página de antes, sin los sí/no, muestra 4 círculos y aun así sale el paso «Pago» si la respuesta de la reserva trae el pago; si la agenda que quedó no tiene cuentas, va directo a «¡Cita reservada!» |
| RF-005 – lo que muestra el paso | Cumple | Recorrido: «Tu cita quedó reservada», una cuenta con «Copiar todos los datos» y dos con «Copiar los datos», el monto (no sale con el precio oculto), la subida, «Enviar por WhatsApp» y «Lo subo después» |
| RF-006 – la misma subida de hoy | Cumple | El paso usa `useUploadReceipt` con el token del pago de la reserva y la misma comprobación del archivo. El recorrido vio un solo pedido de subida (PDF), también al soltar el archivo en el recuadro |
| RF-007 – siempre opcional | Cumple | Recorrido: «Lo subo después» lleva a «Pago pendiente» y «Ver los datos del pago» vuelve al paso; tras WhatsApp, «Listo» |
| RF-008 – los círculos hechos no se tocan en «Pago» | Cumple | Recorrido: los círculos hechos ya no son botones |
| RF-009 – la pantalla final dice cómo quedó el pago | Cumple | Recorrido: «Comprobante enviado» sin repetir las cuentas ni «Ver los datos del pago»; «Pago pendiente» con el aviso del email; la nota de WhatsApp |
| RF-010 – recordatorios, email y enlace de pago igual | Cumple | El backend de pagos no cambió; `payments.test.ts` y las demás suites pasan. `BankTransferCard` sigue igual, salvo el número de cuenta que ya no se parte |
| RF-011 – el logo en el menú, entero, en un hueco fijo | Cumple | Recorrido del panel con logos ancho, alto, cuadrado y oscuro transparente: el hueco mide 36 × 36 abierto, encogido y en el celular, y la imagen entra entera |
| RF-012 – sin logo o si no carga, el calendario | Cumple | Recorrido: sin logo y con un logo que responde 404 se ve el calendario en el mismo hueco |
| RF-013 – «Agenda360» al lado del logo | Cumple | Capturas del menú y de la barra del celular; el enlace se lee «{negocio}, Agenda360» |
| RF-014 – /admin con el calendario; modo soporte con el logo atendido | Cumple | `/admin` comprobado en el build; el modo soporte, simulado en la sesión, muestra el logo del negocio |
| RF-015 – claro y oscuro, Geist Mono, AA, foco, nada cortado | Cumple | Capturas en los dos modos; `check:contrast`; a 320 y 390 px nada se sale y ningún número de cuenta se parte |
| RF-016 – nada empuja lo de abajo | Cumple | El círculo «Pago» está desde el inicio. Al entrar al panel, con la API 300 ms y el logo 1 s más lentos, el CLS fue de 0 a 0,0035, igual con logo y sin él |
| RF-017 – sólo esas animaciones | Cumple | Recorrido con «menos movimiento»: el paso «Pago» no se anima (`none`) |
| RF-018 – constitución | Cumple | 1.54.0 en los dos repos |
| CE-001 – recorrido de la reserva | Cumple | 47 de 47 (Chromium a 1440 y 320 px, WebKit a 390 px en oscuro): una cuenta («Datos para transferir») y varias, precio oculto, subir, «Lo subo después» y volver, sin precio, sin cuentas, «el primero disponible» mixto y «Reservar esta hora»; sin errores en la consola |
| CE-002 – los mismos círculos al abrir y en «Pago» | Cumple | Recorrido (RF-002 y RF-004) |
| CE-003 – el comprobante llega a la cita como desde el enlace | Cumple, por la misma ruta | El paso llama a la misma subida que el enlace de pago, con el token de la cita recién reservada. `payments.test.ts` comprueba que esa subida marca «Confirmó que va» y avisa. No se subió un comprobante real en local para no enviar emails |
| CE-004 – pruebas de los sí/no | Cumple | `security.test.ts` (precio oculto, recargo oculto, sin cuentas) y `payments.test.ts` (con y sin cuentas, servicio gratis) |
| CE-005 – capturas del panel y saltos | Cumple | 54 de 54 en el panel; `/admin` y saltos en el build (RF-014 y RF-016) |
| CE-006 – todas las comprobaciones | Cumple | Ver abajo |
| CE-007 – el dueño aprueba | Cumple | Vio el resultado y pidió los commits el 2026-12-03 |

**Pruebas automáticas**:
- Back: `npm run typecheck` sin errores; `npm test` 81 de 81 suites.
- Front: `npm run build` y `npm run lint` sin errores; los 15 `check:*` pasan, entre ellos `check:booking-page`, que
  suma 12 casos de `expectsPayment`.
- «Comprobar» de GitHub pasó en el front con las actualizaciones de Dependabot (#70) unidas a dev.

## Cambios respecto al plan

- **El estado del flujo se llama `paymentStage`**: vale `"payment"`, `"sent"`, `"later"` o `"whatsapp"`. El plan lo
  llamaba `afterBooking`, con un objeto. Hace lo mismo.
- **`BusinessLogoMark` recibe `logoUrl` (y `className`)**, sin el nombre. El nombre lo dice el enlace del menú
  («{negocio}, Agenda360»).
- **Dos arreglos que salieron en los recorridos:**
  - el número de cuenta se partía entre dos dígitos en el celular. En la lista de datos de la transferencia, un
    número que no cabe al lado de la etiqueta ahora baja entero a su línea. Vale también para el enlace de pago;
  - un logo alto salía recortado en el menú. El hueco ahora tiene una fila y una columna fijas.
- **Fuera de la spec, en su propio commit:** la prueba del cron fallaba los primeros días de cada mes, también sin la
  056, porque no contaba los informes mensuales. Ahora los cuenta.

## Pendientes y riesgos

- **Un logo muy ancho** (de 4 × 1, por ejemplo) se ve entero pero pequeño en el hueco de 36 px. Conviene que esos
  negocios suban una versión cuadrada.
- **El comprobante sigue siendo opcional** en todos los negocios, como pide la spec.

## Commits

| Repo | Commit | Mensaje |
|---|---|---|
| agenda-front | 84cba35 | Spec 056: el paso «Pago» con la subida en recuadro, los círculos desde el inicio, la pantalla final con la nota del pago, el logo del negocio en el menú y el número de cuenta que no se parte |
| agenda-backend | c255997 | Spec 056: `hasPrice`, `hasHomeVisitFee` y `acceptsTransfers` en la página pública, sus pruebas, la spec y la constitución 1.54.0 |
| agenda-backend | 9f2db7e | Prueba del cron sin depender del día (cambio suelto, fuera de la spec) |

## Cómo publicarlo

1. Sin migración.
2. PR `dev` → `main`: **primero el backend**. Sin él, la página pública no trae los sí/no y el front nuevo no muestra
   el círculo «Pago» al abrir; el paso igual aparece al confirmar, porque decide la respuesta de la reserva. Después,
   el front.
3. Después de publicar:
   - abrir la página de reservas de un negocio con cuentas y un servicio con precio, y ver el círculo «Pago»;
   - entrar al panel de un negocio con logo y ver el logo en el menú.

## Texto para el PR

**Spec 056 · El paso «Pago» y el logo del negocio.** Después de «Confirmar», si la cita se cobra y el negocio recibe
transferencias, el paciente ve las cuentas y puede subir el comprobante ahí mismo, o dejarlo para después. El menú
del panel muestra el logo del negocio. Sin migración; primero el backend. Reporte:
specs/056-paso-pago-y-logo-negocio/reporte.md.
