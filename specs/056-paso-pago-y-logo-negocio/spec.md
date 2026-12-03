# Especificación: El paso «Pago» en la reserva y el logo del negocio en el panel

**Carpeta**: `specs/056-paso-pago-y-logo-negocio` (rama de trabajo: `dev`) · **Creada**: 2026-12-03

**Estado**: Aprobada (2026-12-03, «si apruebo, haz el plan»)

**Repos**:
- **agenda-front:** el paso «Pago» de la página de reservas (`/book/:slug`) y el logo en el menú del panel.
- **agenda-backend:** la página pública dice, sin datos privados, si una agenda recibe transferencias y si un
  servicio se cobra; sus pruebas; esta spec y la constitución. Sin migración.
- **La beta:** no cambia.

**Depende de**: la spec 055 («Cabecera de marca»), que está en dev sin publicar. Esta va encima.

## Pedido

El dueño del producto, el 2026-12-03, con capturas del paso «Confirmar» de la reserva y del menú del panel:

> pongamos un paso donde se le solicite subir el comprobante de pago ojo es opcional pero también debe subir como
> podemos hacer y otra ahí donde está el ícono del calendario en la parte superior […] salga el logo del negocio y si
> no tiene que salga el calendario se puede?

Se le propuso «Pago» como último paso, después de «Confirmar», y el logo con su placa blanca en el menú. Respondió:
«si me gusta la idea […] apruebo».

**Cómo es hoy:**
- el comprobante se sube en la pantalla final, en la tarjeta «Pago por transferencia» al lado de «¡Cita
  reservada!»; queda en segundo plano y muchos pacientes no lo ven;
- las cuentas del banco sólo se muestran después de reservar, y el comprobante sólo se puede subir cuando la cita
  existe;
- el menú del panel muestra siempre el calendario de Agenda360, sea cual sea el negocio.

**Para qué sirve:**
- que el paciente envíe el comprobante en el mismo momento de reservar y el negocio no tenga que perseguirlo;
- que el panel se sienta del negocio: el consultorio ve su propio logo cada vez que entra.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - El paciente envía el comprobante al reservar (Prioridad: P1)

**Por qué esta prioridad:** es lo que pidió el dueño primero y ahorra trabajo al negocio en cada cita pagada.

**Prueba independiente:** en un negocio con una agenda que recibe transferencias y un servicio con precio, se
reserva de principio a fin, se sube un comprobante en el paso «Pago» y el profesional lo ve en la cita.

1. **Dado** un servicio que se cobra y una agenda que recibe transferencias, **cuando** se abre la página, **entonces**
   los círculos de los pasos ya incluyen **«Pago»** al final: Servicio → Fecha y hora → Tus datos → Confirmar →
   Pago (con el paso Profesional, son 6).
2. **Dado** el paso «Confirmar», **cuando** el paciente toca «Confirmar reserva», **entonces** la cita queda hecha,
   igual que hoy, y la tarjeta pasa al paso «Pago»:
   - arriba, que la hora ya es suya: «Tu cita quedó reservada. Si ya transferiste, envía el comprobante.»;
   - el monto (si el negocio muestra el precio) y las cuentas de la agenda, cada dato con su botón «Copiar», como
     hoy;
   - un recuadro grande para subir el comprobante: foto o PDF;
   - «Enviar por WhatsApp», como hoy;
   - **«Lo subo después»**, porque el paso es opcional.
3. **Dado** el paso «Pago», **entonces** los círculos anteriores se ven hechos, con su check, pero ya no se pueden
   tocar: la cita ya está reservada.
4. **Dado** que el paciente sube el comprobante, **entonces** ve el avance de la subida y, al terminar, un check con
   «Comprobante enviado»; enseguida la página pasa sola a «¡Cita reservada correctamente!», que también dice
   «Comprobante enviado».
5. **Dado** un comprobante subido en el paso «Pago», **entonces** pasa lo mismo que cuando se sube hoy: la cita lo
   muestra en el panel, cuenta como «Confirmó que va» y el profesional recibe el aviso.
6. **Dado** que el paciente toca «Lo subo después», **entonces** pasa a «¡Cita reservada correctamente!» con una
   nota de pago pendiente:
   - si se le envió el email de confirmación: «Te enviamos por email los datos y el enlace para subir el
     comprobante.»;
   - si no: que lo envíe ahora o por WhatsApp;
   - en los dos casos, un botón «Ver los datos del pago» que vuelve al paso «Pago».
7. **Dado** que el paciente toca «Enviar por WhatsApp», **entonces** se abre el chat como hoy y el botón para seguir
   pasa a decir «Listo», porque la página no puede saber si lo envió.

### Historia 2 - El paso «Pago» sólo aparece cuando hay algo que pagar (Prioridad: P1)

**Por qué esta prioridad:** sin esta regla, el paso molestaría a los negocios que no cobran por transferencia.

**Prueba independiente:** en el negocio de prueba, un servicio sin precio y una agenda sin cuentas terminan en
«¡Cita reservada!» sin el paso «Pago», y los círculos no cambian de número en ningún momento.

1. **Dado** un servicio que no se cobra, o una agenda sin cuentas del banco, **entonces** no hay círculo «Pago» y la
   reserva termina como hoy en «¡Cita reservada!».
2. **Dado** un negocio que oculta el precio, **entonces** el paso «Pago» aparece igual si el servicio se cobra, sin
   mostrar el monto, como hoy en la tarjeta de transferencia.
3. **Dado** «el primero disponible», **entonces** el círculo «Pago» aparece si alguna de las agendas que hacen ese
   servicio recibe transferencias. Al confirmar, manda la cita real: si quedó con una agenda sin cuentas, va
   directo a «¡Cita reservada!».
4. **Dado** que el paciente cambia de servicio o de profesional antes de confirmar, **entonces** el círculo «Pago»
   aparece o desaparece según la nueva elección, sin que los demás círculos se muevan de sitio de forma brusca.
5. **Dado** la misma reserva enviada dos veces (se perdió la respuesta y el paciente volvió a confirmar),
   **entonces** no hay paso «Pago» y la pantalla final dice, como hoy, que los datos del pago le llegaron por email.
6. **Dado** un negocio sin almacenamiento de comprobantes, **entonces** el paso «Pago» muestra las cuentas y
   «Enviar por WhatsApp», sin el recuadro de subida. Sin teléfono del negocio tampoco, queda sólo un botón
   «Continuar».

### Historia 3 - El panel con el logo del negocio (Prioridad: P2)

**Por qué esta prioridad:** es un cambio de imagen del panel; no cambia lo que se puede hacer.

**Prueba independiente:** se entra al panel de un negocio con logo y de otro sin logo, con el menú abierto, encogido
y en el celular, en claro y en oscuro.

1. **Dado** un negocio con logo, **entonces** donde hoy está el calendario de Agenda360 va **su logo**:
   - en el menú lateral abierto, con el texto «Agenda360» al lado, como hoy;
   - en el menú encogido, sólo el logo;
   - en la barra de arriba del celular, con el texto «Agenda360» al lado.
2. **Dado** el logo, **entonces** se ve entero, sin recortar ni deformar, sobre una **placa blanca** (también en el
   modo oscuro), en un hueco de tamaño fijo. Un logo ancho, uno alto y uno cuadrado caben igual de bien.
3. **Dado** un negocio sin logo, o un logo que no carga, **entonces** se ve el calendario de Agenda360 de siempre.
4. **Dado** que el negocio cambia su logo en Ajustes, **entonces** el menú muestra el nuevo sin recargar la página.
5. **Dado** el panel del super admin (`/admin`), **entonces** sigue con el calendario de Agenda360.
6. **Dado** el modo soporte, **entonces** el menú muestra el logo del negocio que se está atendiendo.
7. **Dado** un lector de pantalla, **entonces** el enlace del logo dice el nombre del negocio y lleva al inicio del
   panel, como hoy.

### Casos límite

- **Recargar o cerrar la página en el paso «Pago»:** la cita ya está hecha. Al volver, la página empieza de nuevo y
  el paciente tiene en su email el enlace para subir el comprobante (si dio un email).
- **Un comprobante que no sirve** (otro tipo de archivo o demasiado grande): el mismo aviso de hoy y puede elegir
  otro; el paso no avanza.
- **La subida falla** (sin conexión o error del servidor): un aviso con «Reintentar»; «Lo subo después» sigue a
  mano.
- **Un comprobante por cita:** subido uno, el recuadro ya no deja subir otro, como hoy. Para corregirlo, WhatsApp.
- **Sesiones para 2 o 3 personas:** una sola cita y un solo comprobante, como hoy.
- **Llegar desde la lista de espera o desde «Reservar mi control»:** el paso «Pago» funciona igual.
- **Pantallas angostas (320 px) con 6 círculos:** caben sin salirse ni cortarse.
- **Menos movimiento:** el paso «Pago» y el check de «Comprobante enviado» aparecen sin animarse.
- **Nombres y logos raros:** un logo transparente o blanco se ve sobre su placa con borde; un nombre de negocio
  largo no rompe el menú.
- **Mientras carga el negocio:** el hueco del logo guarda su tamaño y nada se mueve al aparecer.

## Requisitos *(obligatorio)*

### El paso «Pago»

- **RF-001**: La página de reservas DEBE tener un paso «Pago» después de «Confirmar» cuando la cita se cobra (su
  precio, más el recargo a domicilio si lo eligió) y la agenda recibe transferencias.
- **RF-002**: El círculo «Pago» DEBE verse desde el inicio de la reserva cuando corresponde, para que los círculos
  no cambien de número al confirmar. Con «el primero disponible», si alguna de las agendas posibles recibe
  transferencias.
- **RF-003**: La página pública DEBE saber, por cada agenda, si recibe transferencias y, por cada servicio, si se
  cobra. NO DEBE recibir los números de cuenta antes de reservar ni el precio que el negocio oculta.
- **RF-004**: Al confirmar, la cita DEBE quedar hecha antes del paso «Pago». La respuesta de la reserva decide: con
  datos de pago, el paso «Pago»; sin ellos, «¡Cita reservada!».
- **RF-005**: El paso «Pago» DEBE mostrar que la cita ya está reservada; el monto (si el precio se muestra); las
  cuentas con «Copiar»; la subida del comprobante; «Enviar por WhatsApp» y «Lo subo después», según lo que tenga el
  negocio.
- **RF-006**: Subir el comprobante DEBE usar la misma subida de hoy, con sus mismas reglas: foto (JPG, PNG, WebP,
  HEIC) o PDF de hasta 10 MB, uno por cita, cuenta como «Confirmó que va» y avisa al profesional.
- **RF-007**: El paso DEBE ser opcional siempre, también en los negocios que piden el comprobante. «Lo subo después»
  lleva a «¡Cita reservada!» con la nota de pago pendiente y «Ver los datos del pago».
- **RF-008**: En el paso «Pago», los círculos anteriores DEBEN verse hechos y NO DEBEN poder tocarse.
- **RF-009**: «¡Cita reservada correctamente!» DEBE decir si el comprobante se envió o si queda pendiente. Con el
  comprobante enviado, no repite las cuentas.
- **RF-010**: Los recordatorios del comprobante (spec 039), el email de confirmación con el enlace para subirlo y la
  página del enlace de pago DEBEN seguir igual.

### El logo en el panel

- **RF-011**: El menú del panel (abierto, encogido y la barra del celular) DEBE mostrar el logo del negocio en lugar
  del calendario de Agenda360, sobre una placa blanca en un hueco de tamaño fijo, entero y sin deformar.
- **RF-012**: Sin logo, o si el logo no carga, DEBE verse el calendario de Agenda360 de siempre.
- **RF-013**: El texto «Agenda360» DEBE quedarse al lado del logo donde hoy se ve.
- **RF-014**: El panel del super admin DEBE seguir con el calendario; el modo soporte DEBE mostrar el logo del
  negocio que se atiende.

### Para las dos partes

- **RF-015**: Todo DEBE verse bien en claro y en oscuro, con la letra Geist Mono, los colores del negocio (o los de
  Agenda360 en el panel) y grises, contraste AA, foco visible con el teclado y nada cortado por el borde.
- **RF-016**: Nada DEBE empujar lo de abajo al cargar: ni el círculo «Pago» ni el logo del menú.
- **RF-017**: Las animaciones nuevas DEBEN ser sólo el paso «Pago» que entra como los demás pasos y el check de
  «Comprobante enviado»; ninguna se mueve con «menos movimiento».
- **RF-018**: La constitución DEBE recoger el paso «Pago» y el logo del negocio en el panel, en los dos repos.

## Criterios de éxito *(obligatorio)*

- **CE-001**: Un recorrido con capturas de la reserva, en el computador (1440 px, claro) y en el celular (390 px,
  oscuro). Cubre:
  - una agenda con una cuenta y otra con varias;
  - un negocio que oculta el precio;
  - subir un comprobante;
  - «Lo subo después» y volver con «Ver los datos del pago»;
  - un servicio sin precio y una agenda sin cuentas (sin el paso);
  - «el primero disponible» con agendas con y sin cuentas;
  - la entrada desde «Reservar esta hora».
  En ninguna captura hay nada que se salga o se corte, ni errores.
- **CE-002**: En todos los casos del recorrido, el número de círculos que se ve al abrir la página es el mismo que se
  ve en el paso «Pago», salvo «el primero disponible» con agendas mixtas, que va directo a «¡Cita reservada!».
- **CE-003**: Un comprobante subido en el paso «Pago» aparece en la cita del panel, la marca como «Confirmó que va» y
  genera el aviso al profesional, igual que uno subido desde el enlace de pago.
- **CE-004**: Las pruebas del backend comprueban que la página pública dice si cada agenda recibe transferencias y si
  cada servicio se cobra, y que no lleva números de cuenta ni el precio oculto.
- **CE-005**: Capturas del menú del panel, abierto, encogido y en el celular, en claro y en oscuro, con un logo ancho,
  uno alto, uno cuadrado y sin logo; más `/admin` y el modo soporte. Los saltos de pantalla medidos en local al
  entrar al panel quedan en casi cero.
- **CE-006**: Las comprobaciones pasan sin errores: en el front, build, lint y todos los `check:*`; en el backend,
  todas las suites.
- **CE-007**: El dueño del producto ve las capturas y aprueba las dos partes antes de publicarlas.

## Supuestos

- **«Pago» va después de «Confirmar», no antes:**
  - nadie paga por una hora que otra persona reserva mientras hace la transferencia;
  - las cuentas siguen sin verse para cualquiera que abra la página;
  - con «el primero disponible» no se sabe de quién es la cuenta hasta que se asigna la cita;
  - usa la subida que ya funciona en producción.
- **Decir que un servicio «se cobra» no revela su precio:** el negocio oculta el monto, no que la cita se paga. El
  paciente ya lo ve hoy después de reservar.
- **Sin migración:** las cuentas de cada agenda y el precio de cada servicio ya están guardados.
- **El logo es el que el negocio ya subió en Ajustes.** Se muestra entero sobre la placa blanca, como en la página de
  reservas.
- **Fuera de alcance:**
  - el pago con tarjeta o en línea;
  - hacer obligatorio el comprobante;
  - mostrar las cuentas antes de reservar;
  - el logo del negocio en otros lugares que hoy llevan el de Agenda360 (inicio de sesión, «Mensualidad», «Por
    cerrar», páginas públicas, emails).
