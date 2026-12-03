# Especificación: Página de reservas «Cabecera de marca»

**Carpeta**: `specs/055-reservas-cabecera-de-marca` (rama de trabajo: `dev`) · **Creada**: 2026-12-02

**Estado**: Aprobada (2026-12-02, «si apruebo, haz el plan»)

**Repos**:
- **agenda-front:** la página de reservas (`/book/:slug`) y sus piezas.
- **agenda-backend:** sólo esta spec y la constitución.
- **La beta:** no cambia.

## Pedido

El dueño del producto, el 2026-12-02, con una captura de la página de reservas de un negocio:

> dame ideas para mejorar esta pantalla se vea moderna utiliza todas las skills de diseño, animaciones etc

Se le mostraron tres direcciones en un lienzo, con un consultorio de ejemplo (`https://claude.ai/artifact/18wqjWGJRzgBzNQsfsBiYz`):
- **A. Cabecera de marca;**
- **B. Panel lateral con horas a la vista;**
- **C. Una pregunta a la vez.**

Eligió la A: «si me gusta la que me recomiendas». Pidió además los pasos como círculos:

> no hay como hacer que aparezcan esos círculos de pasos 1 2 3 ... y que se van pintando cuando se pase

Con los círculos ya puestos, respondió «este me gusta» ([captura](./prototipo/cabecera-de-marca-computador.png)).

**Lo que hoy le resta a la página:**
- la cabecera es blanca y se ve vacía: el logo queda pálido y el botón de WhatsApp suelto;
- la descripción del servicio se repite cuando es igual al nombre («Terapia de pareja / Terapia de pareja»);
- «Tu reserva» empieza casi vacío;
- el mapa tiene dos botones para lo mismo;
- en las pestañas de los pasos no se nota el avance.

**Para qué sirve:** que el paciente vea en el primer vistazo con quién reserva y cuándo hay hora, que note su
avance y que la página luzca con los colores de cada negocio. Es el mismo «Panel de marca» que el dueño aprobó en
el login (spec 030) y en la portada (spec 043).

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - El paciente reconoce el negocio y reserva con los pasos a la vista (Prioridad: P1)

**Por qué esta prioridad:** es la página en sí; sin esto no hay función.

**Prueba independiente:** se abre la página de reservas de un negocio, se reserva de principio a fin y en cada
paso se ve la cabecera del negocio y los círculos que se van pintando.

1. **Dado** la página de un negocio, **cuando** se abre, **entonces** arriba hay una **franja ancha del color del
   negocio** con:
   - su logo sobre una placa blanca (si tiene);
   - el nombre del negocio, grande;
   - el profesional con su foto o, si no tiene, sus iniciales; con varias agendas, los nombres como hoy (hasta 3) o
     cuántos son;
   - la descripción del negocio;
   - la dirección y el teléfono como botones redondos;
   - «Escríbenos por WhatsApp» en un botón claro.
2. **Dado** la franja, **entonces** la tarjeta de la reserva y «Tu reserva» quedan **montadas encima** de su borde
   inferior, como en la captura.
3. **Dado** cualquier paso, **entonces** arriba de la tarjeta hay **un círculo numerado por paso**, unidos por una
   línea:
   - el paso actual va pintado con el color del negocio y un aro suave;
   - los que faltan van en blanco con el número en gris;
   - los que ya se hicieron van pintados con un check y se pueden tocar para volver;
   - debajo de cada círculo va su nombre: Servicio, (Profesional,) Fecha y hora, Tus datos y Confirmar.
4. **Dado** que el paciente avanza, **entonces** primero se llena la línea hacia el paso siguiente y después se
   pinta su círculo; el que se dejó atrás pasa a mostrar el check.
5. **Dado** un negocio con varias agendas, **entonces** hay 5 círculos (se suma «Profesional»).
6. **Dado** el celular, **entonces** se ven todos los círculos, pero sólo el nombre del paso actual.

### Historia 2 - Elegir servicio y hora sabiendo cuándo hay lugar (Prioridad: P1)

**Por qué esta prioridad:** es la decisión principal del paciente y lo que hoy pide más toques.

**Prueba independiente:** con un negocio de prueba, cada servicio muestra su próxima hora libre real y, al
elegirlo, la página avanza sola a la fecha y la hora.

1. **Dado** la lista de servicios, **entonces** cada uno muestra su nombre, su precio (según «Mostrar el precio»,
   «Gratis» o «No mostrar», como hoy), la duración, para cuántas personas, la modalidad y **su próxima hora libre**
   («Hoy a las 17:30», «Mañana, jueves 3, a las 09:00», «Viernes 4 a las 10:30»).
2. **Dado** un servicio cuya descripción es igual a su nombre (sin contar mayúsculas ni espacios), **entonces** la
   descripción no se muestra.
3. **Dado** un servicio sin horas libres dentro de la anticipación del negocio, **entonces** en vez de la hora dice
   «Sin horas libres por ahora».
4. **Dado** que el paciente toca un servicio, **entonces** aparece el check, el resaltador pasa por el nombre y, en
   menos de medio segundo, la página avanza sola al paso siguiente.
5. **Dado** el paso «Fecha y hora», **entonces** el calendario del mes aparece **al lado de las horas** (debajo, en
   el celular), como en la página anterior pero con el estilo nuevo (cambio pedido por el dueño el 2026-12-03, en
   vez de los días de 7 en 7):
   - los días con horas libres van en el tono suave del negocio; el elegido, pintado con su color; hoy, subrayado;
   - los días sin horas se ven apagados y no se pueden tocar;
   - flechas para el mes anterior y el siguiente, dentro de la anticipación del negocio;
   - cada día dice a los lectores de pantalla cuántas horas libres le quedan.
6. **Dado** un día elegido, **entonces** sus horas aparecen a la derecha, agrupadas en Mañana, Tarde y Noche, como
   hoy.
7. **Dado** que se llega a «Fecha y hora» desde la lista de espera («Reservar esta hora», spec 047) o desde
   «Reservar mi control» (spec 051), **entonces** el círculo 1 ya aparece hecho y lo demás funciona como hoy.

### Historia 3 - «Tu reserva» como el talón de la cita (Prioridad: P2)

**Por qué esta prioridad:** confirma lo elegido; la página funciona sin el cambio, pero se ve a medias.

**Prueba independiente:** al elegir servicio, día y hora, cada dato aparece en el talón en el momento de elegirlo.

1. **Dado** que el paciente no eligió nada, **entonces** «Tu reserva» dice «Elige un servicio para empezar.» y la
   próxima hora libre del negocio.
2. **Dado** cada elección, **entonces** su dato aparece en el talón como si se imprimiera: el servicio, con quién y
   para cuántas personas; la fecha; la hora en grande.
3. **Dado** el talón, **entonces** tiene una línea de corte con dos muescas antes del total, como un talón de
   papel. Lleva lo de hoy: el lugar (a domicilio, virtual), el recargo a domicilio y la nota de la zona horaria.
4. **Dado** el celular, **entonces** en los pasos Servicio, Profesional y Fecha y hora hay una **barra fija abajo**
   con lo elegido y el botón para seguir («Elegir hora» o «Continuar»). En Tus datos y Confirmar se usa el botón
   del formulario, como hoy.

### Historia 4 - Al terminar, la cita se siente hecha (Prioridad: P2)

**Por qué esta prioridad:** es el cierre; la información ya existe y sólo cambia la forma.

**Prueba independiente:** al reservar, la pantalla final dibuja el check y muestra la cita como un talón.

1. **Dado** una reserva hecha, **entonces** la franja del negocio dibuja un check y dice, como hoy, «¡Cita
   reservada correctamente!». La cita aparece en un talón con la fecha, la hora en grande, el servicio, el
   profesional, el lugar y el total.
2. **Dado** la pantalla final, **entonces** sigue mostrando todo lo de hoy: las cuentas para la transferencia, el
   envío del comprobante por WhatsApp, «Cómo llegar», la sala virtual y «Hacer otra reserva».

### Casos límite

- **Sin logo, sin foto, sin dirección o sin teléfono:** lo que falta no se muestra y no deja huecos.
- **Nombres largos** (negocio, profesional, servicio): parten en líneas y no se salen de la pantalla.
- **Colores del negocio:** la franja usa su color y el texto blanco se lee con contraste AA; en el modo oscuro
  usa un tono oscuro de su color.
- **Menos movimiento:** si el aparato lo pide, nada se anima y todo aparece en su sitio.
- **Pantallas angostas (320 px):** los círculos, los días y los botones caben sin salirse ni cortarse.
- **Recargar la página o volver atrás:** el paso y lo elegido se comportan como hoy.
- **La hora se ocupa mientras el paciente elige:** como hoy, deja de estar elegida y el talón lo refleja.
- **Página no encontrada, negocio sin servicios y error al cargar:** se ven como hoy, con el estilo nuevo.

## Requisitos *(obligatorio)*

- **RF-001**: La página DEBE abrir con la franja del color del negocio (logo, nombre, profesional, descripción,
  dirección, teléfono y WhatsApp) y la tarjeta de la reserva montada encima, como en la captura aprobada.
- **RF-002**: Los pasos DEBEN mostrarse como círculos numerados unidos por una línea que se llena al avanzar: el
  actual pintado con un aro, los hechos pintados con check y tocables para volver, los que faltan en blanco. Con
  varias agendas son 5. En el celular sólo se ve el nombre del paso actual.
- **RF-003**: Cada servicio DEBE mostrar su próxima hora libre, calculada con los mismos horarios, bloqueos,
  citas y anticipación que usa hoy la página; o «Sin horas libres por ahora».
- **RF-004**: La descripción de un servicio NO DEBE mostrarse si es igual a su nombre.
- **RF-005**: Al elegir un servicio DEBEN aparecer el check y el resaltador, y la página DEBE avanzar sola al paso
  siguiente en menos de medio segundo.
- **RF-006**: El paso «Fecha y hora» DEBE mostrar el calendario del mes al lado de las horas del día elegido (debajo,
  en el celular), con flechas entre meses dentro de la anticipación del negocio; los días con horas resaltados y
  los días sin horas, apagados.
- **RF-007**: «Tu reserva» DEBE ser un talón que se llena al elegir y que, vacío, muestra la próxima hora libre.
- **RF-008**: En el celular DEBE haber una barra fija abajo con lo elegido y el botón para seguir, en los pasos
  Servicio, Profesional y Fecha y hora.
- **RF-009**: La pantalla final DEBE dibujar el check y mostrar la cita en un talón, conservando todo lo que muestra
  hoy.
- **RF-010**: El mapa DEBE tener un solo botón para abrirlo. Se mantiene la regla de hoy: el mapa propio si el
  negocio marcó su punto y el de Google si sólo escribió la dirección, los dos cargados al bajar hasta ellos.
- **RF-011**: Las animaciones DEBEN ser éstas y sólo éstas:
  - la tarjeta que sube al abrir la página;
  - la línea y los círculos al avanzar;
  - el check y el resaltador al elegir;
  - el paso nuevo que entra deslizándose;
  - los datos del talón que aparecen;
  - las horas que aparecen una tras otra;
  - la barra del celular que sube;
  - el check dibujado al final.
  Ninguna DEBE moverse si el aparato pide menos movimiento.
- **RF-012**: Todo lo que la página hace hoy DEBE seguir igual:
  - el paso Profesional y «el primero disponible»;
  - a domicilio y virtual;
  - las sesiones para 2 o 3 personas;
  - «Recordar mis datos»;
  - el CAPTCHA;
  - la lista de espera;
  - la nota de la zona horaria;
  - los errores que mandan a WhatsApp;
  - las redes del negocio;
  - «Hecho con Agenda360» y «Privacidad».
- **RF-013**: DEBE usar la letra de hoy (Geist Mono), los colores de cada negocio con grises y verse bien en claro y
  en oscuro, con contraste AA y foco visible con el teclado.
- **RF-014**: Nada DEBE empujar lo de abajo después de mostrarse la página, y la pantalla de carga DEBE tener la
  forma de la página nueva.
- **RF-015**: La página NO DEBE cargar librerías nuevas.
- **RF-016**: La constitución DEBE recoger la página de reservas nueva y sus reglas de diseño, en los dos repos.

## Criterios de éxito *(obligatorio)*

- **CE-001**: Un recorrido con capturas, en el computador (1440 px, claro) y en el celular (390 px, oscuro). Cubre:
  - un negocio con una agenda y otro con varias;
  - un servicio en pareja;
  - un negocio con transferencia;
  - la entrada desde «Reservar esta hora» y desde «Reservar mi control»;
  - la página no encontrada.
  En ninguna captura hay nada que se salga o se corte, ni errores.
- **CE-002**: La próxima hora libre que muestra cada servicio coincide con la primera hora que ofrece el paso
  «Fecha y hora» para ese servicio, en todos los servicios del negocio de prueba.
- **CE-003**: Los saltos de pantalla medidos en local al abrir y al avanzar por los pasos quedan en casi cero, y el
  primer contenido aparece igual de rápido que hoy en el celular.
- **CE-004**: Las comprobaciones del front pasan sin errores: build, lint, `check:contrast`, `check:waitlist` y
  `check:control-reminders`.
- **CE-005**: Con «menos movimiento» activado, la página se recorre entera sin ninguna animación.
- **CE-006**: El dueño del producto ve las capturas y aprueba la página antes de publicarla.

## Supuestos

- **Sólo cambia la forma:** los textos, los datos y el comportamiento de hoy se conservan.
- **Sin cambios en el backend ni migración:** la página ya descarga lo necesario para calcular la próxima hora
  libre.
- **El calendario del mes al lado de las horas:** primero se implementaron los días de 7 en 7 con «Ver el mes»; el
  2026-12-03 el dueño pidió volver al calendario junto a las horas, como la página anterior, con el estilo nuevo.
  Nada queda cortado por el borde.
- **La foto del profesional** es la que ya tiene en su agenda; si no tiene, van sus iniciales.
- **Fuera de alcance:** «Agregar a mi calendario» (Google Calendar e iPhone) en la pantalla final. Se ofreció y
  queda para otra spec si el dueño la pide.
