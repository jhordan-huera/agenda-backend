# Plan de implementación: El paso «Pago» en la reserva y el logo del negocio en el panel

**Rama**: `dev` · **Fecha**: 2026-12-03 · **Spec**: [spec.md](./spec.md)

**Sin migración.**
- **agenda-backend:** la página pública suma tres sí/no y sus pruebas.
- **agenda-front:** el paso «Pago» (en `src/features/booking/`) y el logo del menú (en `src/components/`).
- **Encima de la 055:** front `8717f19`, backend `587f017`.
- **Al publicar, primero el backend y después el front:** así la página nueva ya encuentra los sí/no. Si el front
  llegara antes, el paso «Pago» igual aparece al confirmar (lo decide la respuesta de la reserva). Sólo faltaría el
  círculo desde el inicio.

## Decisiones que salen del código

- **Con el precio oculto, la página pública recibe `price: 0` y `homeVisitFee: 0`** (`toPublicService`). Por eso no
  basta con mirar el precio en el navegador. La API suma, calculados antes de ocultar el precio:
  - **a cada servicio,** `hasPrice` (precio mayor que 0) y `hasHomeVisitFee` (recargo a domicilio mayor que 0);
  - **a cada profesional,** `acceptsTransfers` (tiene al menos una cuenta).

  No salen números de cuenta ni montos (RF-003). Los tipos se cambian en `agenda-front/src/types` y se copian con
  `npm run sync:shared` (principio V).
- **La respuesta de la reserva manda.** Hoy `toConfirmation` ya trae `payment`, con las cuentas, el token y
  `receiptsEnabled`, cuando la agenda tiene cuentas y la cita tiene precio. También trae `paymentByEmail` cuando es
  la misma reserva otra vez.
  - **Con `payment`,** el paso «Pago».
  - **Sin `payment`,** «¡Cita reservada!».

  Los sí/no nuevos sólo sirven para dibujar el círculo desde el inicio (RF-002 y RF-004). Si alguna vez no
  coinciden (p. ej. «el primero disponible» quedó con una agenda sin cuentas), gana la respuesta.
- **«Pago» es una fase del flujo, no una página.** Cuando hay `confirmation`, el flujo ya no vuelve a los pasos
  anteriores: hoy pinta la pantalla final. Ahora, con `payment`, pinta primero el paso «Pago» con la misma tarjeta y
  los mismos círculos, y después la pantalla final.
  - Al recargar empieza de nuevo, como hoy tras reservar.
  - El email de confirmación ya trae el botón «Enviar el comprobante».
- **La subida es la de hoy:** `useUploadReceipt(token)`, con la misma comprobación del tipo y el peso, la foto
  reducida y un comprobante por cita. Por eso sigue confirmando la asistencia, avisando al profesional (email y
  aviso) y quedando en la actividad sin tocar el backend (CE-003). No hay acción nueva que auditar.
- **Se reutilizan las piezas de `bank-transfer-card.tsx`:**
  - **`TransferAccounts`,** las cuentas con «Copiar» y el monto;
  - **`ReceiptUploadButton`,** con una forma nueva de recuadro grande;
  - **`BankTransferCard`** queda sólo para la página del enlace de pago (`/pago/:token`). La pantalla final de la
    reserva ya no la usa: las cuentas se ven en el paso «Pago».
- **El logo del menú va en un hueco fijo de 36 px.** El menú abierto tiene unos 150 px para el logo, «Agenda360» y
  la campana, así que la placa es cuadrada:
  - un logo ancho se ve entero pero pequeño, y se revisa en las capturas;
  - el calendario de siempre (28 px) va centrado en el mismo hueco: cambiar del uno al otro no mueve nada (RF-016);
  - el panel ya espera al negocio antes de mostrarse (`coreLoaded`), así que el logo no llega tarde.
- **De paso, la constitución corrige «Letra Sora»:** dice Geist Mono, la letra desde el 2026-11-16.

## Diseño

### Backend

1. **Los tipos** (en `agenda-front/src/types/index.ts`, copiados con `sync:shared`):
   - `PublicProfessional` suma `acceptsTransfers: boolean`;
   - `PublicService` suma `hasPrice: boolean` y `hasHomeVisitFee: boolean`.

2. **`src/services/public-booking-service.ts`:**
   - **`toPublicProfessional`:** `acceptsTransfers: professional.bankAccounts.length > 0`.
   - **`toPublicService`:** `hasPrice: service.price > 0` y `hasHomeVisitFee: service.homeVisitFee > 0`, con el
     servicio real, antes de poner los montos en 0.

   La página pública se sigue guardando unos segundos en la CDN, como hoy.

3. **Las pruebas:**
   - **`tests/security.test.ts`,** junto a la del precio oculto: con el precio oculto, `price` sigue en 0 y
     `hasPrice` es true. El perfil público no lleva `bankAccounts`, `bankAccount` ni ningún número de cuenta.
   - **`tests/payments.test.ts`:**
     - la agenda demo con 2 cuentas sale con `acceptsTransfers: true`;
     - sin cuentas, sale con `false`;
     - un servicio sin precio sale con `hasPrice: false`.

### Front: el paso «Pago»

4. **`payment-expectation.ts`** (nuevo, sin React): `expectsPayment(service, agendas, place)` dice si la cita se
   cobrará por transferencia.
   - **Se cobra** si `hasPrice`, o si tiene `hasHomeVisitFee` y la cita es a domicilio. Mientras no se sabe el
     lugar, cuenta el recargo sólo si el servicio se hace sólo a domicilio.
   - **Por transferencia** si alguna de las agendas posibles tiene `acceptsTransfers`: la elegida, o todas las que
     hacen el servicio con «el primero disponible».
   - **Sin servicio elegido,** el flujo pregunta si algún servicio lo cumple, como el paso Profesional de la 055.
   - **Si falta el sí/no** (página guardada de antes), cuenta como «no».

5. **Los pasos** (`booking-steps.tsx`):
   - **`BookingStep` suma `"payment"`,** con la etiqueta «Pago»; cuadrícula de 4, 5 o 6 columnas.
   - **El prop nuevo `locked`:** los hechos se ven con su check pero no son botones (RF-008). Su `aria-label`
     sigue diciendo «hecho».
   - **Con 6 círculos en menos de 640 px,** los círculos bajan a 28 px y la línea deja 1rem a cada lado, para que se
     siga viendo a 320 px. Desde 640 px, como hoy.

6. **El flujo** (`booking-flow.tsx`):
   - **`STEP_ORDER` suma `"payment"`.** `STEP_COPY.payment` lleva el título «Pago por transferencia» y el texto «Tu
     cita quedó reservada. Si ya transferiste, envía el comprobante.».
   - **Los círculos:** los de hoy, más «Pago» al final si `expectsPayment(…)` o si la reserva trajo `payment`.
   - **El estado nuevo `afterBooking`:** `"payment"` mientras se ve el paso, y después `{ receipt: "sent" | "later"
     | "whatsapp" }`.
     - **Al reservar:** con `booked.payment`, se va a `"payment"`; sin `payment`, directo a la pantalla final.
     - **«Reservar otra cita»** lo borra con lo demás.
   - **En la fase «Pago»:**
     - la tarjeta lleva los círculos con `current="payment"` y `locked`, y el contenido entra deslizándose como
       cualquier paso;
     - **«Tu reserva»** muestra la cita reservada: la agenda que quedó (`confirmation.professionalId`), la fecha y la
       hora de la confirmación y el lugar elegido;
     - no hay barra del celular ni lista de espera.

7. **`payment-step.tsx`** (nuevo), con lo que trae `confirmation.payment`:
   - **El monto,** si el precio se muestra, **y las cuentas** con `TransferAccounts`.
   - **La subida,** si `receiptsEnabled`: `ReceiptUploadButton` con la forma `area`, un recuadro de borde punteado de
     todo el ancho con «Sube tu comprobante» y «Foto o PDF, hasta 10 MB».
     - En el computador también acepta soltar el archivo encima. Así no se abre el archivo en la pestaña y no se
       pierde el paso.
     - Al terminar: el check y «Comprobante enviado» (`role="status"`), y a los 1,2 s la pantalla final.
     - Aquí no sale además el aviso flotante de «Comprobante enviado» (el prop nuevo `notifySent={false}`).
   - **«Enviar por WhatsApp»,** si el negocio tiene teléfono, con `getReceiptWhatsAppUrl` como hoy. Al tocarlo, el
     botón para seguir cambia de «Lo subo después» a «Listo».
   - **«Lo subo después»** (o «Listo», o «Continuar» si no hay ni subida ni WhatsApp) lleva a la pantalla final.

8. **`bank-transfer-card.tsx`:**
   - `ReceiptUploadButton` suma `variant?: "button" | "area"` y `notifySent?: boolean` (por defecto, como hoy);
   - la comprobación del archivo pasa a una función que recibe un `File`, para usarla al elegirlo y al soltarlo;
   - `BankTransferCard` y la mensualidad no cambian.

9. **La pantalla final** (`booking-success.tsx`):
   - **Sin `BankTransferCard` ni las dos columnas:** siempre una columna, `max-w-xl`.
   - **Con `receipt`, una nota del pago** debajo del talón:
     - **`"sent"`:** el check y «Comprobante enviado. El negocio lo revisará y confirmará tu pago.»;
     - **`"later"`:** «Pago pendiente.» y, con el email enviado, «Te enviamos por email los datos y el enlace para
       subir el comprobante.»; sin email, «Puedes enviarlo ahora o por WhatsApp.»;
     - **`"whatsapp"`:** «Si ya enviaste el comprobante por WhatsApp, el negocio lo revisará.»;
     - con `"later"` y `"whatsapp"`, el botón «Ver los datos del pago» vuelve al paso «Pago» (`onShowPayment`).
   - **`paymentByEmail`** (la misma reserva otra vez) sigue como hoy.

10. **`check:booking-page`** suma los casos de `expectsPayment`:
    - con y sin precio, y con el precio oculto;
    - el recargo a domicilio con el lugar elegido y sin elegir;
    - una agenda con y sin cuentas;
    - «el primero disponible» con agendas mixtas;
    - un perfil viejo sin los sí/no.

### Front: el logo en el panel

11. **`src/components/shared/business-logo-mark.tsx`** (nuevo): `BusinessLogoMark({ name, logoUrl })`.
    - **Un hueco de 36 px** (`size-9`).
    - **Con logo:** la placa blanca con borde, también en el oscuro, y la imagen entera (`object-contain`, `p-1`),
      como `BusinessMark` del super admin.
    - **Sin logo, o si la imagen falla** (`onError`, recordado por dirección: un logo nuevo se vuelve a intentar): el
      `BrandMark` de siempre, centrado.

12. **`logo.tsx`:** `Logo` suma `mark?: ReactNode` (en lugar de `BrandMark`) y `label?: string` (el `aria-label`;
    por defecto, «Agenda360»).

13. **Dónde se usa:**
    - **`sidebar-content.tsx`,** en el menú abierto y el encogido, con el negocio de `useCurrentBusiness`:
      `mark={<BusinessLogoMark …/>}` y `label="{negocio}, Agenda360"`;
    - **`app-shell.tsx`** suma los props `mark` y `markLabel` para la barra del celular;
      `dashboard-layout.tsx` se los pasa;
    - **`admin-layout.tsx`** no los pasa, así que `/admin` sigue con el calendario (RF-014);
    - **en modo soporte,** `useCurrentBusiness` ya es el negocio atendido;
    - **al guardar Ajustes,** `useUpdateBusiness` ya pone el negocio nuevo en la caché, y el menú cambia sin
      recargar.
    - **Las demás pantallas con el logo de Agenda360** no cambian (fuera de alcance).

### Para las dos partes

14. **La constitución 1.54.0, en los dos repos:**
    - **«Pago»:** el último paso, opcional, sólo con algo que pagar por transferencia; la página pública sabe si
      se cobra y si se recibe transferencia sin montos ni cuentas;
    - **el panel** lleva el logo del negocio en el menú (el calendario si no tiene);
    - «Letra Sora» pasa a Geist Mono.

**No se hace:**
- el pago con tarjeta;
- el comprobante obligatorio;
- las cuentas antes de reservar;
- el logo en otras pantallas;
- la beta.

## Comprobación contra la constitución

| Principio | ¿Cumple? | Cómo |
|---|---|---|
| I. Todo en español | Sí | Textos, `aria-label`, código, pruebas y spec en español |
| II. Privacidad | Sí | La página pública sólo suma tres sí/no: ni cuentas ni montos ocultos. Nada nuevo en logs, avisos ni commits |
| III. Decisiones de producto | Sí | El comprobante sigue siendo uno por cita y confirma la asistencia; «Pedir el comprobante» (039) no cambia; el paso es opcional, como pidió el dueño; /admin con el calendario |
| IV. Se comprueba en local | Sí | `dev:local` con la demo; nada en Vercel |
| V. Código compartido | Sí | Los tipos se cambian en el front y se copian con `sync:shared` |
| VI. Sencillo y barato | Sí | Sin migración, sin librerías, sin llamadas nuevas a la API: la subida es la de hoy |
| VII. Diseño | Sí | Geist Mono; tokens del negocio; placa blanca en claro y oscuro; 320 px con 6 círculos; foco visible; menos movimiento |
| Velocidad (2026-11-15) | Sí | El círculo «Pago» está desde el inicio; el logo en un hueco fijo; nada empuja lo de abajo |

## Pruebas

- **Backend:** todas las suites (`npm test`), con las comprobaciones nuevas en `security` y `payments`.
- **Front:** build, lint y todos los `check:*`, con `check:booking-page` ampliado.
- **Recorrido en el navegador** (Playwright, `dev:local` con la demo, Chromium a 1440 px en claro y WebKit a 390 px
  en oscuro):
  - **Sin emails reales:** en local, una reserva real manda emails a tu correo de pruebas. Por eso el recorrido
    simula la respuesta de la reserva y la de la subida, como en la 055.
  - **Lo que hace la subida en el panel lo prueba el backend:** el comprobante en la cita, «Confirmó que va», el
    aviso y la actividad (`payments`). Es la misma subida (CE-003).
  - **Los casos de la spec (CE-001):**
    - una cuenta y varias;
    - el precio oculto;
    - subir el comprobante;
    - «Lo subo después» y «Ver los datos del pago»;
    - WhatsApp y «Listo»;
    - sin precio y sin cuentas;
    - «el primero disponible» mixto;
    - «Reservar esta hora».
  - **Cuántos círculos (CE-002):** se cuentan al abrir y en el paso «Pago».
  - **Soltar un archivo** en el recuadro no abre otra página.
  - **Con menos movimiento,** nada se anima; a 320 px, nada se sale.
- **El panel (CE-005):** capturas del menú abierto, encogido y en el celular, en claro y en oscuro, con cuatro logos
  de prueba en la base local (ancho, alto, cuadrado y transparente oscuro) y sin logo; más `/admin` y el modo
  soporte. Los saltos de pantalla se miden al entrar, como el 2026-11-15.

## Riesgos

- **Un logo muy ancho se ve pequeño** en el hueco de 36 px. Va en las capturas para que lo veas. Si no convence, se
  puede dar más ancho al logo en el menú abierto quitando el texto «Agenda360».
- **Quien recarga en el paso «Pago» pierde la pantalla.** Si dio un email, tiene el enlace para subir el
  comprobante; si no, el comprobante se envía por WhatsApp, como hoy.
- **«El primero disponible» con agendas mixtas** muestra el círculo «Pago» y puede terminar sin él. Es lo acordado
  en la spec: se ve «¡Cita reservada!» y nunca se pide pagar.
- **La página guardada en la CDN** puede tardar unos segundos en traer los sí/no tras publicar el backend. Mientras
  tanto, el paso aparece igual al confirmar.
