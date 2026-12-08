# Reporte final: Página de reservas «Cabecera de marca»

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Tareas**: [tasks.md](./tasks.md)

**Estado**: Publicada (2026-12-03, PR back #86 y front #71) · **Fecha**: 2026-12-03

**Repos**: los dos (el código es del front; el backend lleva la spec y la constitución) · **Migración**: No

## Resumen

La página pública de reservas (`/book/…`) se ve nueva, con el estilo del login y de la portada:
- **arriba**, una franja ancha del color del negocio con su logo, sus datos y WhatsApp, y la tarjeta de la reserva
  montada encima;
- **los pasos**, círculos numerados que se van pintando al avanzar;
- **cada servicio** dice su próxima hora libre;
- **«Fecha y hora»** muestra el calendario del mes al lado de las horas;
- **«Tu reserva»**, un talón que se llena;
- **en el celular**, una barra fija abajo con lo elegido.

La página hace lo mismo que antes; sólo cambia la forma.

## Qué se entrega

| Historia | Prioridad | Estado | Notas |
|---|---|---|---|
| H1 – El paciente reconoce el negocio y reserva con los pasos a la vista | P1 | Hecha | |
| H2 – Elegir servicio y hora sabiendo cuándo hay lugar | P1 | Hecha | El calendario del mes al lado de las horas: cambio del dueño del 2026-12-03 (reemplaza a los días de 7 en 7) |
| H3 – «Tu reserva» como el talón de la cita | P2 | Hecha | |
| H4 – Al terminar, la cita se siente hecha | P2 | Hecha | Desde la spec 056, la transferencia va en el paso «Pago» antes de esta pantalla |

## Comprobación

El recorrido se repitió el 2026-12-03 con la spec 056 ya encima, que es lo que se publica: 24 de 24. Chromium a
1440 px en claro y a 320 px, WebKit a 390 px en oscuro. La reserva final fue simulada en el navegador: no se creó
ninguna cita ni salió ningún email.

| Requisito o criterio | Resultado | Cómo se comprobó |
|---|---|---|
| RF-001 – franja del negocio y tarjeta encima | Cumple | Recorrido y capturas en el computador y el celular; el dueño las vio |
| RF-002 – círculos que se pintan, hechos tocables | Cumple | Recorrido: el círculo hecho queda con check y vuelve a su paso, también con el teclado; con varias agendas sale el círculo «Profesional» (hoy son 6 con «Pago» de la 056); en el celular sólo el nombre del actual |
| RF-003 – próxima hora libre por servicio | Cumple | `check:booking-page`: 14 casos (anticipación, bloqueos, citas, varias agendas, intervalos) y en cada uno coincide con la primera hora de «Fecha y hora»; recorrido con «Sesión estándar» |
| RF-004 – sin la descripción repetida | Cumple | `check:booking-page`: 6 casos; recorrido: una descripción distinta del nombre sí se muestra |
| RF-005 – check, resaltador y avance solo | Cumple | El flujo espera 400 ms. El recorrido midió de 480 a 630 ms entre el clic y el paso nuevo, contando la animación de entrada y lo que tarda Playwright. Con «menos movimiento», 38 ms |
| RF-006 – calendario del mes al lado de las horas | Cumple | Recorrido: el primer día y la primera hora coinciden con la próxima hora libre y con el teclado se elige otro día; capturas en el computador y a 320 px |
| RF-007 – «Tu reserva» como talón | Cumple | Recorrido: vacío invita con la próxima hora libre; con la hora elegida muestra la hora y el total |
| RF-008 – barra fija en el celular | Cumple | Recorrido a 390 px: aparece en «Fecha y hora», esconde el «Continuar» de la tarjeta, no tapa el pie y no está en «Tus datos» |
| RF-009 – pantalla final con check dibujado y talón | Cumple | Recorrido y capturas en el computador y en el celular oscuro |
| RF-010 – el mapa con un solo botón | Cumple | Capturas con el mapa propio y «Abrir en Google Maps»; el caso del mapa de Google usa el mismo botón (`business-location-card.tsx`) |
| RF-011 – sólo esas animaciones, nada con menos movimiento | Cumple | `booking.css` tiene sólo las 8 animaciones y un bloque `prefers-reduced-motion`; recorrido: con menos movimiento la tarjeta no se anima (`none`) y el avance es inmediato |
| RF-012 – todo lo de hoy sigue igual | Cumple | Recorrido: una agenda y varias, «el primero disponible», transferencia, «Reservar esta hora», «Reservar mi control», la página no encontrada y el pie con «Privacidad». Los datos del paciente, el CAPTCHA, la lista de espera y la nota de la zona horaria están en archivos que la 055 no tocó |
| RF-013 – Geist Mono, colores del negocio, claro y oscuro, AA, foco | Cumple | `check:contrast`: 13 paletas en claro y en oscuro; recorrido con el teclado; capturas en los dos modos |
| RF-014 – nada empuja lo de abajo; carga con la misma forma | Cumple | Saltos medidos con el build (API 300 ms más lenta): computador 0,0030 (los controles del mapa) al abrir, con caché y al avanzar; celular 0 |
| RF-015 – sin librerías nuevas | Cumple | `package.json` sólo suma el script `check:booking-page`. La ruta pasó de 51,9 kB (15,0 kB comprimida) a 61,6 kB (18,0 kB); con la 056, 63,9 kB (18,6 kB) |
| RF-016 – constitución | Cumple | 1.53.0 en los dos repos (principio VII) |
| CE-001 – recorrido con capturas en los dos tamaños | Cumple en parte | 24 de 24 sin nada que se salga. El servicio para 2 personas se ve en la lista («Para 2 personas»), pero el recorrido no lo reservó |
| CE-002 – próxima hora = primera hora de «Fecha y hora» | Cumple | `check:booking-page` (14 casos) y el recorrido con el negocio de prueba |
| CE-003 – saltos casi cero y primer contenido igual de rápido | Cumple en parte | Saltos: ver RF-014. La velocidad del primer contenido no se midió aparte; la ruta pesa 3 kB más comprimida |
| CE-004 – build, lint y comprobaciones | Cumple | Ver abajo |
| CE-005 – con menos movimiento, sin animaciones | Cumple | Recorrido (RF-011) |
| CE-006 – el dueño aprueba las capturas | Cumple | Las vio y pidió los commits el 2026-12-03 |

**Pruebas automáticas**:
- Front: `npm run build` y `npm run lint` sin errores; los 15 `check:*` pasan, entre ellos el nuevo `check:booking-page`
  y `check:contrast`, `check:waitlist` y `check:control-reminders`. «Comprobar» de GitHub pasó en dev con las
  actualizaciones de Dependabot (#70).
- Back: `npm run typecheck` sin errores; `npm test` 81 de 81 suites.

## Cambios respecto al plan

- **El calendario del mes en vez de los días de 7 en 7** (cambio del dueño del 2026-12-03): `booking-calendar.tsx`
  con el estilo nuevo; se borró `week-strip.tsx`. La spec, el plan y las tareas se actualizaron.
- **Con varias agendas, el círculo «Profesional» se ve desde el inicio** si algún servicio pregunta por el
  profesional. Si no, los círculos saltaban de 4 a 5 al elegir.
- **El check de «¡Cita reservada correctamente!»** va en el color del negocio sobre la tarjeta blanca. En el color de
  la franja se fundía con ella.
- **El botón de WhatsApp de la franja** usa los colores de la franja al revés: se ve claro en los dos modos.
- **Elegir el profesional también espera 400 ms**, como el servicio.
- **El calendario cuenta las horas de cada día con `slotCounts`** (un `Map`), por una regla del lint de React.
- **A 320 px las líneas entre círculos son más cortas**, para que se vean con 5 pasos.
- **Archivo nuevo `choice-name.tsx`:** el check y el resaltador comunes al servicio y al profesional.

## Pendientes y riesgos

- **«Agregar a mi calendario»** quedó fuera: el dueño no respondió esa pregunta.
- **La pantalla final con transferencia** ya no lleva la tarjeta al lado: desde la spec 056 los datos del pago van en
  el paso «Pago».

## Commits

| Repo | Commit | Mensaje |
|---|---|---|
| agenda-front | 8717f19 | Spec 055, página de reservas «Cabecera de marca»: la franja, los círculos, la próxima hora libre, el calendario del mes, el talón, la barra del celular y la pantalla final |
| agenda-backend | 587f017 | Spec 055: spec, plan, tareas, lista de calidad, captura del prototipo aprobado y constitución 1.53.0 |

## Cómo publicarlo

1. Sin migración.
2. PR `dev` → `main` en los dos repos. El orden da igual: el front no usa nada nuevo del backend. Se publica junto con
   la 056, que va en los mismos PR.
3. Después de publicar, abrir la página de reservas de un negocio en el computador y en el celular y comprobar que se
   ve la franja con sus colores.

## Texto para el PR

**Spec 055 · Página de reservas «Cabecera de marca».** Es sólo la forma: la franja del color del negocio, los pasos
como círculos que se pintan, la próxima hora libre en cada servicio, el calendario del mes al lado de las horas,
«Tu reserva» como talón y la barra fija del celular. Sin migración. Reporte:
specs/055-reservas-cabecera-de-marca/reporte.md.
