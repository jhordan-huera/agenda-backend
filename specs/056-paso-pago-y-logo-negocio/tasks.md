# Tareas: El paso «Pago» en la reserva y el logo del negocio en el panel

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

Rutas: `front/` = agenda-front; `back/` = agenda-backend. Sin migración. La beta no cambia.

## Fase 1: La base (los sí/no de la página pública)

- [X] T001 front/src/types/index.ts: `PublicProfessional` suma `acceptsTransfers: boolean` y `PublicService` suma `hasPrice: boolean` y `hasHomeVisitFee: boolean`; copiados con `npm run sync:shared` en back/ (back/src/shared/types/index.ts no se edita a mano)
- [X] T002 back/src/services/public-booking-service.ts: `toPublicProfessional` con `acceptsTransfers: bankAccounts.length > 0`; `toPublicService` con `hasPrice: price > 0` y `hasHomeVisitFee: homeVisitFee > 0`, calculados con el servicio real antes de poner los montos en 0
- [X] T003 [P] back/tests/security.test.ts: con el precio oculto, `price` 0 y `hasPrice` true; el perfil público no lleva `bankAccounts`, `bankAccount` ni números de cuenta
- [X] T004 [P] back/tests/payments.test.ts: la agenda demo con cuentas sale con `acceptsTransfers: true` y sin cuentas con `false`; un servicio sin precio con `hasPrice: false`
- [X] T005 [P] front/src/features/booking/payment-expectation.ts: `expectsPayment(service, agendas, place)`, sin React (se cobra: `hasPrice`, o `hasHomeVisitFee` a domicilio, o con el lugar sin elegir sólo si el servicio es sólo a domicilio; por transferencia: alguna agenda posible con `acceptsTransfers`; sin el sí/no, «no»)

## Fase 2: Historia 1, el paciente envía el comprobante al reservar (P1)

- [X] T006 [P] [US1] front/src/features/payments/bank-transfer-card.tsx: `ReceiptUploadButton` con `variant?: "button" | "area"` (recuadro punteado de todo el ancho, «Sube tu comprobante» y «Foto o PDF, hasta 10 MB», que acepta soltar el archivo encima) y `notifySent?: boolean`; la comprobación del archivo en una función que recibe un `File`; `BankTransferCard` y la mensualidad sin cambios
- [X] T007 [P] [US1] front/src/features/booking/booking-steps.tsx: el paso `"payment"` con la etiqueta «Pago», 4, 5 o 6 columnas, el prop `locked` (los hechos con check, sin ser botones) y, con 6 círculos debajo de 640 px, círculos de 28 px y la línea con 1rem a cada lado
- [X] T008 [US1] front/src/features/booking/payment-step.tsx (nuevo): el monto (si se muestra) y las cuentas con `TransferAccounts`; la subida en recuadro si `receiptsEnabled`, con el check y «Comprobante enviado» y la pantalla final a los 1,2 s; «Enviar por WhatsApp» con `getReceiptWhatsAppUrl`; «Lo subo después», «Listo» tras WhatsApp o «Continuar» sin subida ni WhatsApp
- [X] T009 [US1] front/src/features/booking/booking-flow.tsx: `"payment"` en `STEP_ORDER` y `STEP_COPY` («Pago por transferencia» / «Tu cita quedó reservada. Si ya transferiste, envía el comprobante.»); el estado `paymentStage` (`"payment"`, `"sent"`, `"later"` o `"whatsapp"`), que se borra con «Reservar otra cita»; con `booked.payment`, la fase «Pago» con los círculos `locked`, «Tu reserva» con la cita reservada (su agenda, fecha, hora y lugar), sin la barra del celular ni la lista de espera
- [X] T010 [US1] front/src/features/booking/booking-success.tsx: sin `BankTransferCard` ni las dos columnas; la nota del pago según `receipt` («Comprobante enviado…», «Pago pendiente…» con o sin email, «Si ya enviaste el comprobante por WhatsApp…») y «Ver los datos del pago» (`onShowPayment`) con `"later"` y `"whatsapp"`; `paymentByEmail` como hoy

## Fase 3: Historia 2, el paso sólo cuando hay algo que pagar (P1)

- [X] T011 [US2] front/src/features/booking/booking-flow.tsx: los círculos con «Pago» si `expectsPayment` (la agenda elegida o las que hacen el servicio; el lugar de `pendingInput` al confirmar; sin servicio, si algún servicio lo cumple) o si la reserva trajo `payment`
- [X] T012 [US2] front/scripts/check-booking-page.ts: los casos de `expectsPayment` (con y sin precio, precio oculto, recargo a domicilio con el lugar elegido y sin elegir, agenda con y sin cuentas, «el primero disponible» mixto, perfil viejo sin los sí/no)

## Fase 4: Historia 3, el panel con el logo del negocio (P2)

- [X] T013 [P] [US3] front/src/components/shared/business-logo-mark.tsx (nuevo): `BusinessLogoMark({ logoUrl })` en un hueco de 36 px (`size-9`); con logo, placa blanca con borde también en el oscuro y la imagen entera (`object-contain`, `p-1`); sin logo o si falla (`onError`, recordado por dirección), el `BrandMark` centrado
- [X] T014 [US3] front/src/components/shared/logo.tsx: `Logo` con `mark?: ReactNode` (en lugar de `BrandMark`) y `label?: string` (el `aria-label`, por defecto «Agenda360»)
- [X] T015 [US3] front/src/components/layout/sidebar-content.tsx, app-shell.tsx y dashboard-layout.tsx: el menú abierto y el encogido con `BusinessLogoMark` y `label="{negocio}, Agenda360"`; `AppShell` con `mark` y `markLabel` para la barra del celular, que pasa el panel del negocio; admin-layout.tsx sin cambios (`/admin` con el calendario)

## Fase 5: Comprobación

- [X] T016 Constitución 1.54.0 en los dos repos (.specify/memory/constitution.md): el paso «Pago», los sí/no públicos sin montos ni cuentas, el logo del negocio en el menú del panel y «Letra Sora» → Geist Mono
- [X] T017 Back: todas las suites (`npm test`)
- [X] T018 Front: build, lint y todos los `check:*`
- [X] T019 Recorrido de la reserva en Chromium a 1440 px en claro y en WebKit a 390 px en oscuro (y 320 px con 6 círculos), con `dev:local` y la reserva y la subida simuladas (sin emails): una cuenta y varias, precio oculto, subir, «Lo subo después» y «Ver los datos del pago», WhatsApp y «Listo», sin precio y sin cuentas, «el primero disponible» mixto, «Reservar esta hora», soltar un archivo, menos movimiento; los círculos al abrir y en «Pago»; capturas para el dueño (revisadas y borradas: no se guardan en el repo)
- [X] T020 Capturas del panel (menú abierto, encogido y celular, claro y oscuro) con un logo ancho, uno alto, uno cuadrado, uno oscuro transparente y sin logo, más `/admin` y el modo soporte; saltos de pantalla al entrar al panel

### Lo que salió en la comprobación (2026-12-03)

- **T017**: 81 de 81 suites. `cron.test.mjs` fallaba también en el commit anterior, sin la 056: los primeros días
  del mes la pasada del cron pone en cola los informes mensuales y la prueba no los contaba. Ahora los cuenta
  (`report.monthlyReports`), así no depende del día.
- **T018**: build, lint y los 15 `check:*`, también después de los dos arreglos de abajo.
- **T019**: 47 de 47 (Chromium a 1440 px y 320 px, WebKit a 390 px en oscuro), sin errores en la consola; el caso
  de una sola cuenta se sumó al hacer el reporte. A 390 px
  el número de cuenta se partía entre dos dígitos («22000000 / 00»): en `DataList` (bank-transfer-card.tsx), un
  número que no cabe al lado de la etiqueta baja entero a su línea, a la derecha; el recorrido comprueba que
  ninguno se parte a 320 y 390 px.
- **T020**: 54 de 54 con los cinco logos, en claro y en oscuro, con el menú abierto y encogido y en el celular,
  más un logo que no carga y el modo soporte. Un logo alto (100 × 260) salía recortado: la imagen medía 26 × 68
  dentro del hueco de 36 px porque la fila de la cuadrícula crecía con ella. `BusinessLogoMark` lleva ahora
  `grid-cols-1 grid-rows-1`, y el recorrido comprueba que la imagen entra entera en el hueco. `/admin` (con el
  calendario) y los saltos se midieron en el build (`vite preview` con la API 300 ms más lenta y el logo 1 s más
  lento): CLS de 0 a 0,0035 en Inicio y Agenda, igual con logo y sin él. El Vite de desarrollo tenía dependencias
  viejas para `/admin` (504 «Outdated Optimize Dep»).
- La demo local tiene citas de noviembre sin cerrar: los recorridos simulan el contador «Por cerrar» en 0 para
  entrar al panel, sin tocar la base.
- Las capturas se revisaron y después se borraron a pedido del dueño: no se guardan en el repo.

## Dependencias

- T001 va primero: lo usan T002, T005 y el front. T003 y T004 dependen de T002.
- T008 depende de T006; T009 depende de T007 y T008; T010 va con T009 (el flujo le pasa `receipt` y `onShowPayment`).
- T011 depende de T005 y T009; T012 de T005.
- T014 antes de T015; T013 es independiente.
- La fase 5 va al final.

## Estrategia

Lo mínimo que ya se puede mostrar es la historia 1 con la 2: el paso «Pago» completo y los círculos correctos desde
el inicio. El logo (historia 3) es independiente y se puede mostrar por separado. Las capturas van al dueño antes del
PR.
