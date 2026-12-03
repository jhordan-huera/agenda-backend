# Plan de implementación: Página de reservas «Cabecera de marca»

**Rama**: `dev` · **Fecha**: 2026-12-02 · **Spec**: [spec.md](./spec.md)

**Sin migración ni cambios en el backend.** Todo es de `agenda-front`: la página `/book/:slug` y sus piezas en
`src/features/booking/`. La [captura aprobada](./prototipo/cabecera-de-marca-computador.png) y el lienzo de la
propuesta A son la referencia de medidas, textos y movimientos.

## Decisiones

- **El color de la franja es `--hero` con su texto `--hero-foreground`**, los tokens que ya usan las cabeceras del
  panel. En claro es el color principal del negocio. En oscuro es un tono oscuro del mismo color, calculado para que
  el texto claro llegue a 4,5:1. `check:contrast` ya prueba ese par con todas las paletas y los colores extremos, así
  que no hace falta un color nuevo.
- **La próxima hora libre sale de las mismas funciones** que el paso «Fecha y hora» (`getAvailableSlotsForAny` con
  los horarios, bloqueos, citas y anticipación de la página). Así no puede decir una hora que luego no aparece
  (CE-002). Se busca día por día desde hoy y se para en el primero con hora; con 10 servicios y 365 días sin
  horas siguen siendo milisegundos.
- **Las animaciones van en una hoja propia, `booking.css`**, que sólo carga la página de reservas (ya es una ruta
  aparte). Todas las animaciones son de CSS, sin librerías. Un único `@media (prefers-reduced-motion: reduce)` las
  apaga.
- **El talón con muescas se hace con una máscara de CSS** (dos semicírculos y la línea de corte). Deja ver el fondo
  que haya detrás, en claro y en oscuro, sin piezas encima.
- **El check de «¡Cita reservada correctamente!» va al principio de la tarjeta, que queda montada sobre la franja.** Precisión
  respecto a la spec, que lo ponía en la franja. La pantalla final la arma el flujo, no la página, y así no hace
  falta subir el estado de la reserva hasta la cabecera. Se ve igual: el check y el título quedan sobre el color del
  negocio.

## Diseño

1. **La página** (`src/pages/booking-page.tsx`):
   - la cabecera nueva arriba;
   - `main` sube sobre la franja con un margen negativo, así la tarjeta y «Tu reserva» quedan montadas encima;
   - importa `booking.css`;
   - **la pantalla de carga** tiene la misma forma: una franja gris con el lugar del logo y del nombre, y la tarjeta y
     el talón montados encima. Cuando llegan los datos sólo cambian los colores, nada se mueve (RF-014);
   - **la página no encontrada, el negocio sin servicios y el error** no cambian de contenido.

2. **La cabecera** (`booking-header.tsx`, se rehace) sobre `bg-hero text-hero-foreground`, con:
   - el logo en su placa blanca (si tiene);
   - el nombre, grande;
   - **el profesional:**
     - con una agenda, su foto con `UserAvatar` (o sus iniciales), su nombre y su título;
     - con varias, hasta 3 fotos superpuestas y los nombres, o «N profesionales», como hoy;
   - la descripción;
   - la dirección (a Google Maps) y el teléfono (`tel:`) como botones redondos;
   - «Escríbenos por WhatsApp» en un botón claro.

   En el celular todo va en una columna y los botones redondos parten de línea; nada se corta.

3. **Los pasos** (`booking-steps.tsx`, se rehace). Recibe lo mismo que hoy (pasos, el actual y `onStepClick`).
   - Una cuadrícula de 4 o 5 columnas, con un círculo de 36 px por paso (32 en el celular). Entre cada círculo y el
     siguiente, una línea que se llena (`scaleX`) cuando el paso queda hecho.
   - **Los estados:**
     - el actual, pintado con `--ink`, número claro y un aro de `--highlight`;
     - el hecho, pintado con un check y como botón para volver;
     - el que falta, en blanco con el borde y el número en gris, desactivado.
   - **El orden del movimiento:** la línea se llena en 0,45 s y el color del círculo siguiente llega con 0,35 s de
     retraso. El check aparece con un pequeño rebote.
   - **En el celular** se ven todos los círculos y sólo el nombre del paso actual. Los demás conservan su
     `aria-label` («Paso 2: Fecha y hora, hecho»).

4. **El flujo** (`booking-flow.tsx`):
   - **La tarjeta del paso** con esquinas grandes y una sombra teñida del color del negocio.
   - **El contenido de cada paso** lleva `key` por paso para que entre deslizándose: desde la derecha al avanzar y
     desde la izquierda al volver.
   - **Al elegir un servicio,** primero se marca (check y resaltador) y el cambio de paso espera 400 ms. El
     temporizador se cancela si se toca otro servicio o se sale. Con menos movimiento avanza al instante.
   - **La próxima hora libre** de cada servicio y la más próxima del negocio se calculan una vez con el perfil que
     ya tiene la página (`effectiveProfile`) y se pasan a la lista y al talón.
   - **En el celular,** el «Continuar» del paso «Fecha y hora» se esconde porque está en la barra de abajo;
     «Cambiar servicio» sigue en la tarjeta.
   - Lo demás no cambia:
     - «Reservar esta hora», «Reservar mi control» y la lista de espera;
     - el CAPTCHA;
     - los errores y el aviso de respuesta perdida;
     - el desplazamiento al paso nuevo.

5. **La próxima hora libre** (`next-free-slot.ts`, nuevo, sin React):
   - `findNextFreeSlot(profile, durationMinutes, agendaIds, now)` devuelve el primer día y hora, o nada;
   - `describeNextFreeSlot(slot, today)` da el texto:
     - «Hoy a las 17:30»;
     - «Mañana, jueves 3, a las 09:00»;
     - «Viernes 4 a las 10:30», para los próximos 6 días;
     - «Lunes 14 de diciembre a las 09:00», para más adelante;
   - `isRedundantDescription(name, description)` compara sin mayúsculas, tildes ni espacios de más.

   Las agendas de cada servicio son las que lo atienden (la unión, como «el primero disponible»).

6. **Los servicios** (`service-step.tsx`):
   - debajo de los datos de hoy, la línea de la próxima hora con su punto del color del negocio, o «Sin horas libres
     por ahora»;
   - sin la descripción cuando repite el nombre;
   - **el elegido** lleva fondo `--accent`, un check que aparece con rebote y el resaltador `.marker marker-sweep`
     en el nombre (el de la agenda de hoy).

7. **La fecha y la hora:**
   - **`booking-calendar.tsx`** (reescrito; cambio del dueño del 2026-12-03, en vez de `week-strip.tsx`): el
     calendario del mes con el estilo nuevo, en una cuadrícula de dos columnas desde 768 px (calendario de 19rem a
     la izquierda, horas a la derecha) y una debajo de otra en el celular.
     - Los días con horas van con fondo `--accent` y letra `--ink`; el elegido, `--primary`; hoy, subrayado.
     - Los días sin horas quedan apagados y desactivados; el `aria-label` dice cuántas horas libres le quedan.
     - Las flechas «Mes anterior» y «Mes siguiente» no pasan del mes de hoy ni del de la anticipación del negocio.
     - Si el día elegido cambia sin tocar el calendario (p. ej. desde la lista de espera), muestra su mes.
   - **`use-booking-availability.ts`:** devuelve además `slotCounts`, un `Map` memorizado con las horas libres de
     cada día que tiene alguna, con las mismas reglas. Lo usa el calendario.
   - **`time-slots.tsx`:** la lista lleva `key` por día y cada hora un `--d` de 35 ms por posición, para que
     aparezcan una tras otra al cambiar de día. Se mantienen Mañana, Tarde y Noche y el resaltador en la elegida.

8. **«Tu reserva»** (`booking-summary.tsx`):
   - el talón con la máscara de muescas y la línea de corte punteada antes del total; sin precio visible, sin total,
     como hoy;
   - cada bloque (servicio, fecha, hora) lleva `key` por su valor y aparece «impreso» al cambiar;
   - la hora en grande;
   - **vacío:** «Elige un servicio para empezar. La próxima hora libre es hoy a las 17:30.» (sin la segunda frase si
     no hay ninguna);
   - siguen el lugar, el recargo a domicilio, para cuántas personas y la zona horaria.

9. **La barra del celular** (`booking-dock.tsx`, nuevo):
   - fija abajo y sólo debajo de `lg`, en los pasos Servicio (con algo elegido), Profesional (con algo elegido) y
     Fecha y hora;
   - lleva el servicio y la fecha y hora o el precio, y el botón: «Elegir hora» o «Continuar», desactivado sin hora;
   - sube al aparecer;
   - la página deja abajo el espacio de la barra (con `env(safe-area-inset-bottom)`) para que no tape la lista de
     espera ni el pie.

10. **El mapa** (`business-location-card.tsx`):
    - con el mapa de Google (sólo dirección) se quita nuestro botón, porque el de Google ya trae «Abrir en Maps»;
    - con el mapa propio (punto marcado) queda nuestro botón «Cómo llegar».
    - Se cargan igual que hoy, al bajar hasta ellos.

11. **La pantalla final** (`booking-success.tsx`):
    - arriba de la tarjeta, el check que se dibuja (círculo y trazo con `stroke-dashoffset`) y el título de hoy,
      «¡Cita reservada correctamente!»;
    - debajo, la cita en un talón: la fecha, la hora en grande, el servicio, el profesional, el lugar y el total;
    - todo lo demás queda: transferencia, comprobante por WhatsApp, «Cómo llegar», sala virtual y «Hacer otra
      reserva».

12. **`booking.css`** (nuevo) con las animaciones de RF-011:
    - **al abrir:** `booking-rise`, la tarjeta y el talón que suben;
    - **los pasos:** `booking-step-in` y `booking-step-back`, el paso que entra; `booking-pop`, el check;
    - **el talón:** `booking-print`, los datos que aparecen;
    - **las horas:** `booking-slot-in`;
    - **la barra del celular:** `booking-dock-up`;
    - **la pantalla final:** `booking-draw`, el check que se dibuja;
    - **el talón con muescas:** `.booking-ticket`, la máscara.

    Todo con curvas de salida de menos de 0,6 s y nada en bucle.

13. **La comprobación nueva `npm run check:booking-page`** (`scripts/check-booking-page.ts`, como `check:waitlist`).
    Con un perfil de ejemplo armado en el propio script revisa:
    - **la próxima hora libre:** coincide con la primera del paso «Fecha y hora» para cada servicio (CE-002), también
      con anticipación mínima, bloqueos, citas ocupadas y varias agendas;
    - **el texto** de hoy, mañana, los próximos 6 días y más adelante;
    - **las descripciones repetidas.**

14. **La constitución 1.53.0, en los dos repos.** La página de reservas es la «Cabecera de marca» (spec 055):
    - la franja `--hero`;
    - los pasos en círculos;
    - la próxima hora libre con las mismas reglas que los horarios;
    - las animaciones sólo de CSS y apagadas con menos movimiento.

**No se hace:**
- **«Agregar a mi calendario»:** fuera de alcance.
- **La beta.**
- **Otros textos de la página:** cambia la forma, no el contenido.

## Comprobación contra la constitución

| Principio | ¿Cumple? | Cómo |
|---|---|---|
| I. Todo en español | Sí | Textos, `aria-label`, código y spec en español |
| II. Privacidad | Sí | La página no pide ni muestra datos nuevos; la próxima hora sale de lo que ya es público |
| III. Decisiones de producto | Sí | Mapa propio o de Google como hoy; cédula y datos como hoy; sesiones de 2 o 3; lista de espera; «Hecho con Agenda360» |
| IV. Se comprueba en local | Sí | `dev:local` con la demo; nada en Vercel |
| VI. Sencillo y barato | Sí | Sin backend, sin librerías; la página no pide nada más a la API |
| VII. Diseño | Sí | Geist Mono; tokens del negocio (`--hero`, `--ink`, `--accent`, `--highlight`); claro y oscuro con AA; 320 px sin desbordes; foco visible; menos movimiento |
| Velocidad (spec 003 y 2026-11-15) | Sí | La pantalla de carga tiene la forma final; lo que depende de datos no empuja nada; CSS pequeño en la ruta de reservas |

## Pruebas

- **Front:** build, lint, `check:contrast`, `check:waitlist`, `check:control-reminders` y `check:booking-page`
  (nuevo).
- **Recorrido en el navegador** (Playwright, con `dev:local` y la demo):
  - **en Chromium a 1440 px en claro y en WebKit a 390 px en oscuro;**
  - **los negocios:** el de una agenda y la Clínica Dental Sonrisa con varias (5 círculos y «el primero
    disponible»);
  - **un servicio en pareja,** con el interruptor encendido en local;
  - **transferencia** en la pantalla final;
  - **las entradas** desde «Reservar esta hora» y «Reservar mi control»;
  - **las pantallas de siempre:** página no encontrada, a 320 px sin desbordes y sin errores en la consola;
  - **el teclado:** los círculos hechos y los días se usan con él;
  - **con menos movimiento,** nada se anima.

  Al final, capturas de cada paso para el dueño.
- **Saltos de pantalla:** se miden al abrir y al avanzar por los pasos, como en la revisión del 2026-11-15
  (`web-vitals` con atribución y el build servido por HTTP/2). Deben quedar en casi cero.
- **Peso:** se compara el JS y el CSS de la ruta de reservas antes y después; sólo sube `booking.css` y lo nuevo de
  los pasos.

## Riesgos

- **El avance solo al elegir el servicio puede sorprender a quien tocó mal.** El círculo 1 queda con check y se
  toca para volver; la elección sigue marcada.
- **La próxima hora y la página se guardan unos segundos en la CDN,** igual que las horas de hoy. Si la hora se
  ocupa, el aviso de conflicto actual la quita y lleva a elegir otra.
- **Colores extremos de un negocio** (casi blanco, verde chillón): la franja usa `--hero`, que ya se ajusta para
  el contraste y lo prueba `check:contrast`.
- **La barra fija del celular** podría tapar lo último de la página: se reserva su espacio y se revisa en el
  recorrido a 320 y 390 px.
