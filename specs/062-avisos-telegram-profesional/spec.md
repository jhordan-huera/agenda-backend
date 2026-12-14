# Especificación: Avisos al profesional por Telegram, y su agenda en el calendario del celular

**Carpeta**: `specs/062-avisos-telegram-profesional` (rama de trabajo: `dev`) · **Creada**: 2026-12-09

**Estado**: Implementada (2026-12-10). Se publica el 2026-12-14 con Telegram apagado (decisión del dueño): queda activo el calendario

**Repos**:
- **agenda-backend:**
  - el bot de Telegram de Agenda360 y la entrada de sus mensajes;
  - el vínculo entre un chat y la ficha de un profesional;
  - los avisos al momento y la agenda de la mañana;
  - los comandos;
  - la suscripción al calendario;
  - la actividad;
  - la migración.
- **agenda-front:**
  - la tarjeta «Avisos por Telegram» en «Tu agenda» y en la ficha del profesional, con el QR, el estado y
    «Desconectar»;
  - la tarjeta «Tu agenda en el calendario del celular»;
  - la página de privacidad.
- **La beta:** no lo lleva.

**Depende de**:
- los avisos por email al profesional: «Avisarle de cada cita nueva» y «Enviarle su agenda cada mañana»;
- la actividad de las citas;
- el motivo de la cancelación (spec 058), que aquí **no** se muestra.

## Pedido

El 2026-12-09 el dueño del producto pausó el WhatsApp automático: «solo hagamos con telegram». Así quedó:
- la spec 060 sigue publicada, pero apagada;
- la 061 quedó archivada.

Antes de ir al paciente pidió empezar por el profesional: «me gustaría que vayamos con el profesional». Lo validó
con una prueba fuera del repo, con el bot @agenda360bot, la base local y su iPhone.

De esa prueba salieron cuatro decisiones del dueño:
- **Telegram en vez de WhatsApp para el profesional.** Es oficial y gratis, no necesita servidor y no hay riesgo de
  que bloqueen un número. El bot no puede escribir primero: cada profesional lo activa una vez.
- **Un solo bot para todos los negocios.** Cada chat es privado y queda unido a la ficha del profesional en un
  negocio. Si alguien trabaja en dos negocios, lo activa en cada uno, y cada aviso dice de qué negocio es.
- **Nada de descargar archivos para el calendario.** En el iPhone, un enlace no puede agregar una sola cita al
  Calendario sin descargar un archivo, y el dueño no lo quiere: «lo que menos quiero es que se les haga tedioso».
  Eligió la **suscripción a su agenda** («la opción que me diste me gusta»): se hace una vez, abre directo el
  Calendario del iPhone con «Suscribirse», y desde ahí las citas aparecen, se mueven y se borran solas.
- **Los avisos de cita no traen botón de calendario.** El botón de la agenda queda en el menú del bot (`/calendario`)
  y en el panel. De los avisos se quita «porque ya se conecta solo con el calendario cuando ya se aprueba»
  (2026-12-09).
- **Se puede publicar sin servidor nuevo y gratis** («y esto qué tan factible es implementarlo ya en producción»).

**Cambia dos decisiones guardadas:**
- La suscripción para iPhone/iPad estaba parada desde el 2026-10-19 (spec 027). La retoma el dueño, ahora a través
  de Telegram.
- Los avisos en el celular eran sólo para el propietario (y, en parte, para el rol Profesional). Ahora cada
  profesional puede recibir los de su agenda, **por Telegram**. Web Push sigue como está.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - El profesional activa Telegram una vez (Prioridad: P1)

En su agenda del panel, el profesional toca «Recibir mis avisos por Telegram». Ve un QR, y un enlace por si ya está
en el celular. Lo abre con el celular, toca «Iniciar» en Telegram, y el bot le confirma que desde ahora le avisa de
su agenda en ese negocio. El panel muestra «Telegram conectado».

**Por qué esta prioridad:** sin el vínculo no llega nada. Además, es lo único que el profesional tiene que hacer.

**Prueba independiente:** se escanea el QR con un celular de prueba. Llega la bienvenida, el panel cambia a
«Conectado», y la actividad registra el vínculo.

**Escenarios de aceptación:**

1. **Dado** un profesional en «Tu agenda» (o el propietario o un administrador en la ficha de ese profesional),
   **cuando** toca «Recibir mis avisos por Telegram», **entonces** ve:
   - un QR;
   - el enlace «Abrir Telegram»;
   - el aviso de que el código vence en 15 minutos.
2. **Dado** el QR, **cuando** el profesional lo abre y toca «Iniciar», **entonces**:
   - el bot responde «Listo, <nombre>: desde ahora te llegan aquí los avisos de tu agenda en <negocio>», con los
     comandos;
   - el panel muestra «Telegram conectado» con la fecha;
   - la actividad del negocio registra quién lo vinculó.
3. **Dado** un código usado o vencido, **cuando** se abre, **entonces** el bot dice que hay que generar uno nuevo
   en el panel, y no vincula nada.
4. **Dado** un profesional conectado, **cuando** toca «Desconectar» en el panel, **entonces**:
   - dejan de llegarle los avisos de ese negocio;
   - el bot se lo confirma por Telegram;
   - queda en la actividad.
5. **Dado** un profesional que escribe `/stop` o bloquea el bot, **entonces**:
   - se desconecta de todos sus negocios;
   - la actividad de cada negocio lo registra como hecho por el profesional, desde Telegram.

---

### Historia 2 - Los avisos de su agenda llegan al momento (Prioridad: P1)

Cuando entra una reserva, se mueve una cita, se cancela, el paciente confirma o sube el comprobante, el profesional
recibe un mensaje de Telegram con lo que pasó. Cada mensaje lleva un botón que abre la cita en el panel. Si la
cita está por confirmar, trae además «✅ Confirmar», que la confirma desde el mismo chat. El email sigue saliendo
igual.

**Por qué esta prioridad:** es lo que pidió el dueño. Telegram llega como notificación del celular, sin abrir el
correo.

**Prueba independiente:** con un profesional conectado, se hace una reserva online y en segundos llega «Nueva
cita». Después se mueve la cita y llega «Cita movida», con el antes y el ahora. Después se cancela y llega «Cita
cancelada».

**Escenarios de aceptación:**

1. **Dado** un profesional conectado con «Avisarle de cada cita nueva» encendido, **cuando** un paciente reserva
   online o alguien del equipo le agenda una cita, **entonces** recibe «📅 Nueva cita · <negocio>» con:
   - el paciente a medias («María P.»);
   - el servicio;
   - el día y la hora de inicio y de fin;
   - quién la agendó.

   La reserva online se llama «📅 Nueva reserva online». Si está pendiente y **sin comprobante**, dice «⏳ Por
   confirmar» y trae dos botones: «✅ Confirmar» y «Ver en el panel». Si después llega el comprobante, este aviso
   pierde su «✅ Confirmar» y remite al aviso del comprobante, que trae la foto y su propio «✅ Confirmar» (pedido
   del dueño, 2026-12-09). No se le avisa de las que agenda él mismo.
2. **Dado** el aviso de una cita por confirmar, **cuando** el profesional toca «✅ Confirmar» en el chat,
   **entonces**, sin abrir el panel:
   - la cita pasa a «Confirmada» en el sistema;
   - al paciente le llega el email «Tu cita ha sido confirmada», igual que al confirmarla en el panel (y al
     profesional, su copia);
   - queda en la actividad como hecha por el profesional, «por Telegram»;
   - el mensaje cambia a «✅ Confirmada desde Telegram. Le avisamos al paciente por email» y el botón desaparece.

   Es exactamente lo mismo que confirmarla en el panel: Telegram no cambia cómo funciona el sistema. Si la cita ya
   no estaba por confirmar (alguien la confirmó o la canceló antes), no cambia nada y el mensaje dice cómo está.
   Probado en la prueba local el 2026-12-09 con pacientes inventados, sin comprobante y con él.
3. **Dado** una cita suya, **cuando** alguien la mueve a otra fecha u hora, **entonces** recibe «🔁 Cita movida»,
   con el antes, el ahora y quién la movió.
4. **Dado** una cita suya, **cuando** la cancela el paciente desde «Tu cita» o alguien del equipo, **entonces**
   recibe «❌ Cita cancelada», con quién la canceló. **Nunca** lleva el motivo ni la nota (spec 058).
5. **Dado** una cita suya, **cuando** el paciente toca «Confirmo que voy» en su email, **entonces** recibe «✅ El
   paciente confirmó que asiste».
6. **Dado** que el paciente sube el comprobante de una cita suya (al reservar o después), **cuando** el email del
   comprobante le llega al profesional (en los negocios que lo piden, siempre; en los demás, con «Avisarle de cada
   cita nueva»), **entonces** recibe también «🧾 Llegó un comprobante de pago». Si la cita sigue por confirmar, el
   aviso trae «✅ Confirmar», para confirmarla después de mirar la foto, y «🧾 Ver el comprobante», que abre la cita
   en el panel. Subir el comprobante no confirma la cita: sólo la marca «Confirmó que va», como hoy.
   **El comprobante llega dentro de Telegram**: la foto (JPG, PNG o WebP) con el aviso
   como texto, o el archivo si es PDF o HEIC (pedido del dueño, 2026-12-09: «por qué no llega la imagen del
   comprobante»).
7. **Dado** cualquier aviso, **entonces**:
   - lleva un botón que abre la cita en el panel: «Ver en la agenda», «Ver en el panel» (junto a «✅ Confirmar»)
     o «🧾 Ver el comprobante»;
   - no lleva el contacto del paciente, las notas, el precio ni nada clínico.
7. **Dado** que Telegram no responde, **cuando** pasa algo en la agenda, **entonces**:
   - la reserva, el cambio y los emails salen igual;
   - el aviso se reintenta más tarde, y se descarta si la cita ya empezó.

---

### Historia 3 - Su agenda en el calendario del celular, sin descargar nada (Prioridad: P1)

El profesional toca «Agregar mi agenda al calendario» una sola vez, en Telegram (`/calendario`) o en el panel.
- **En el iPhone** se abre el Calendario con «Suscribirse». Desde ahí sus citas de ese negocio aparecen solas, las
  movidas se mueven y las canceladas desaparecen.
- **En Android** se agrega la misma suscripción a Google Calendar. Google la actualiza cada algunas horas, no al
  momento.
- Los avisos de cita no traen botón de calendario: el calendario se agrega una sola vez.

**Por qué esta prioridad:** el dueño lo eligió para que el profesional no haga más clics. Sin descargar archivos
era la condición.

**Prueba independiente:**
1. Con un iPhone, se toca el botón y aparece «Suscribirse». Las citas de la agenda aparecen en un calendario
   «Agenda360 · <negocio>».
2. Se mueve una cita en el panel y, en la siguiente actualización del iPhone, aparece movida.
3. Se cancela y desaparece.

**Escenarios de aceptación:**

1. **Dado** un profesional conectado, **cuando** toca «Agregar mi agenda al calendario» en un iPhone, **entonces**
   se abre el Calendario con la pregunta para suscribirse a «Agenda360 · <negocio>», sin descargar ningún archivo.
2. **Dado** la suscripción, **entonces**:
   - el calendario muestra sus citas no canceladas, desde 30 días atrás hasta 90 días adelante;
   - el título es «María P. · <servicio>», o «(Por confirmar) María P. · <servicio>»;
   - lleva el lugar (la dirección del negocio, «A domicilio» o «Cita virtual»);
   - lleva el enlace «Ver en la agenda».
3. **Dado** que una cita se mueve, se cancela o se confirma, **cuando** el calendario del celular se actualiza,
   **entonces** muestra el cambio sin que el profesional haga nada.
4. **Dado** un aviso de cita, **entonces** trae sólo «Ver en la agenda», sin botón de calendario. El botón de la
   agenda en el calendario sigue en el menú del bot (`/calendario`) y en el panel.
5. **Dado** un profesional que perdió el celular o quiere cortar la suscripción, **cuando** toca «Cambiar el
   enlace del calendario» en el panel, **entonces** la suscripción anterior deja de recibir citas, y queda en la
   actividad.

---

### Historia 4 - La agenda del día y los comandos (Prioridad: P2)

Cada mañana en que tiene citas, el profesional recibe su agenda del día por Telegram, como hoy por email. Además,
en cualquier momento puede escribirle al bot:
- `/hoy`;
- `/manana`;
- `/calendario`;
- `/stop`.

**Por qué esta prioridad:** completa lo que hoy llega por email, pero sin ella lo de P1 ya sirve.

**Prueba independiente:** con citas para hoy, en la pasada de la mañana del cron llega «☀️ Tu agenda de hoy» con
una línea por cita. `/manana` responde con las de mañana.

**Escenarios de aceptación:**

1. **Dado** un profesional conectado con «Enviarle su agenda cada mañana» encendido, **cuando** pasa el cron de la
   mañana un día en que tiene citas, **entonces** recibe la lista de ese día:
   - la hora, el paciente a medias y el servicio de cada cita;
   - «⏳ Por confirmar» junto a las citas pendientes;
   - el total y cuántas faltan por confirmar;
   - el botón «Abrir la agenda» y, si hay pendientes, «✅ Confirmar en el panel», que abre la lista «Por confirmar»
     del inicio del panel.

   `/hoy` y `/manana` responden con la misma lista (pedido del dueño, 2026-12-09).

   Le llega aunque su ficha no tenga email.
2. **Dado** un profesional conectado a dos negocios, **cuando** escribe `/hoy`, **entonces** ve las dos agendas,
   cada una con el nombre de su negocio.
3. **Dado** cualquier otro texto, **cuando** lo escribe, **entonces** el bot responde con la lista de comandos.
   Conversar con el soporte queda para la fase 2.

---

### Casos límite

- **El profesional trabaja en dos negocios:**
  - lo activa en cada uno, y su chat queda unido a sus dos fichas;
  - cada aviso dice el negocio;
  - tiene un calendario suscrito por negocio;
  - «Desconectar» en el panel de un negocio no toca el otro.
- **El mismo chat se conecta a otra ficha del mismo negocio:** la ficha anterior se desconecta sola y queda en la
  actividad («…ese chat se conectó a la agenda de …»). Un chat recibe los avisos de una sola ficha por negocio
  (decisión del dueño, 2026-12-10: «está bien que se desconecte la anterior»).
- **Un profesional sin usuario** (que no entra al panel): el propietario o un administrador le muestra el QR desde
  su ficha para que lo escanee con su celular.
- **El profesional queda inactivo, se borra o el negocio se suspende:**
  - no sale ningún aviso;
  - la suscripción deja de mostrar citas;
  - si se borra la ficha, se borra su vínculo.
- **El código se comparte o se reenvía:** vale una sola vez y por 15 minutos. Además, el panel muestra a qué cuenta
  de Telegram quedó unido (su nombre en Telegram), para que el profesional lo reconozca.
- **Otra persona escribe al bot sin código:** el bot le dice que se active desde el panel, y no le muestra nada.
- **Cita con varios pacientes (spec 004):** el aviso y el evento nombran a todos a medias («María P. y Juan T.»).
- **Una serie de citas (spec 011):** llega un solo aviso por la serie, con la primera fecha y cuántas son, igual que
  la campana.
- **También tiene encendidas las invitaciones de calendario por email (spec 027):** el panel avisa que, si se
  suscribe, conviene apagar las invitaciones para no ver cada cita dos veces.
- **Horas de silencio:**
  - los avisos al momento salen a cualquier hora, como hoy los emails y la campana, porque son de algo que acaba de
    pasar;
  - la agenda del día sale sólo en la pasada de la mañana.
- **Telegram bloquea o no responde por un rato:** se reintenta en las pasadas siguientes del cron; lo que ya no
  tiene sentido (la cita empezó) se descarta.

## Requisitos *(obligatorio)*

### El vínculo con Telegram

- **RF-001**: El panel DEBE ofrecer «Recibir mis avisos por Telegram»:
  - al profesional, en su agenda («Tu agenda»);
  - al propietario y a los administradores, en la ficha de cualquier profesional.

  Muestra un QR y un enlace con un código de un solo uso que vence en 15 minutos.
- **RF-002**: Al abrir el enlace y tocar «Iniciar», el chat DEBE quedar unido a la ficha de ese profesional en ese
  negocio, y sólo a ella. El bot DEBE confirmarlo con el nombre del negocio.
- **RF-003**: El panel DEBE mostrar el estado:
  - «Sin conectar» o «Conectado desde <fecha>»;
  - el nombre de la cuenta de Telegram;
  - el botón «Desconectar».
- **RF-004**: El profesional DEBE poder desconectarse de tres formas:
  - desde el panel, sólo de ese negocio;
  - con `/stop`, de todos sus negocios;
  - bloqueando el bot, de todos sus negocios.
- **RF-005**: Vincular, desconectar y cambiar el enlace del calendario DEBEN quedar en la actividad del negocio, con
  quién lo hizo. Lo que llega desde Telegram queda como hecho por el profesional.
- **RF-006**: Los mensajes que llegan al bot DEBEN entrar a la API sólo con una clave propia, para que nadie se haga
  pasar por Telegram.

### Los avisos

- **RF-007**: Con el profesional conectado, el sistema DEBE avisarle por Telegram, al momento, de:
  - una cita nueva en su agenda, si tiene encendido «Avisarle de cada cita nueva», salvo las que agenda él mismo;
  - una cita movida;
  - una cita cancelada;
  - la confirmación del paciente;
  - un comprobante de pago, con las mismas reglas que su email: en los negocios que lo piden, siempre; en los demás,
    si tiene encendido «Avisarle de cada cita nueva».

  Tampoco se le avisa de lo que hace él mismo.
- **RF-008**: Cada aviso DEBE decir:
  - el negocio;
  - el paciente a medias («María P.»);
  - el servicio;
  - el día y la hora (y, si se movió, el antes);
  - quién hizo el cambio;
  - «⏳ Por confirmar», si la cita está pendiente;
  - un botón que abre la cita en el panel: «Ver en el panel» si está pendiente (junto a «✅ Confirmar», RF-022),
    «🧾 Ver el comprobante» en el aviso del comprobante y «Ver en la agenda» en los demás.

  NO DEBE llevar el contacto del paciente, las notas, el precio, el motivo ni la nota de la cancelación, ni nada
  clínico. El aviso del comprobante DEBE llevar el archivo que subió el paciente: foto si es JPG, PNG o WebP; archivo si
  es PDF o HEIC. Es la única excepción al paciente a medias, porque el comprobante trae su nombre y su cuenta:
  decisión del dueño (2026-12-09), anotada en la página de privacidad.
- **RF-022**: El aviso de una reserva por confirmar **sin comprobante** DEBE traer «✅ Confirmar», y el aviso del
  comprobante también, junto a la foto (decisión del dueño, 2026-12-09: «Confirmar junto a la foto»). Al llegar el
  comprobante, el aviso anterior de la reserva pierde su «✅ Confirmar» y remite al del comprobante. Confirmar por
  Telegram NO DEBE cambiar cómo funciona el sistema: es exactamente lo mismo que confirmar en el panel con «Avisar al
  paciente» (el valor por defecto). Subir el comprobante sigue sin confirmar la cita. Al tocarlo, el sistema DEBE:
  - comprobar que el chat está conectado a la ficha del profesional de esa cita, y que ese profesional puede
    confirmarla en el panel;
  - si sigue pendiente, confirmarla igual que en el panel: el email «Tu cita ha sido confirmada» al paciente, la
    copia al profesional y la actividad, con el profesional como autor «por Telegram»;
  - si ya no está pendiente, no cambiar nada y decir cómo está;
  - cambiar el mensaje por «✅ Confirmada desde Telegram» y quitar el botón.

  Ninguna otra acción (cancelar, mover) se hace desde Telegram.
- **RF-009**: Los emails al profesional y sus interruptores NO DEBEN cambiar. Telegram es un canal más.
- **RF-010**: Si Telegram falla, la acción en el panel o en la reserva NO DEBE fallar ni tardar más. El aviso DEBE
  reintentarse en las pasadas siguientes del cron y descartarse si la cita ya empezó.
- **RF-011**: Cada aviso por Telegram DEBE quedar registrado (enviado, reintentando o descartado, y por qué) sin
  guardar el texto, para poder revisar fallos.

### La agenda del día y los comandos

- **RF-012**: Con «Enviarle su agenda cada mañana» encendido, el profesional conectado DEBE recibir por Telegram su
  agenda del día, en la misma pasada del cron de la mañana que el email, los días que tiene citas, aunque su ficha
  no tenga email.
- **RF-013**: El bot DEBE responder a cuatro comandos:
  - `/hoy` y `/manana`: la agenda de ese día, de cada negocio al que está conectado;
  - `/calendario`: el botón de la suscripción;
  - `/stop`: desconectarse.

  A cualquier otro texto DEBE responder con la lista de comandos.

### El calendario

- **RF-014**: Cada profesional conectado DEBE tener, por negocio, una suscripción de calendario.
  - Se abre desde `/calendario` o desde el panel.
  - En el iPhone abre directo el Calendario con «Suscribirse», sin descargar archivos.
- **RF-015**: La suscripción DEBE mostrar las citas no canceladas del profesional en ese negocio, desde 30 días atrás
  hasta 90 días adelante. Cada evento lleva:
  - el título «<paciente a medias> · <servicio>», con «(Por confirmar)» delante si la cita está pendiente;
  - el lugar;
  - el enlace «Ver en la agenda»;
  - el nombre del calendario: «Agenda360 · <negocio>».
- **RF-016**: Los avisos de cita NO DEBEN traer un botón de calendario. El calendario se agrega una sola vez, desde
  `/calendario` o desde el panel. En Android, ese botón agrega la suscripción a Google Calendar.
- **RF-017**: El enlace de la suscripción DEBE ser secreto y poder cambiarse desde el panel («Cambiar el enlace del
  calendario»). El enlace anterior deja de mostrar citas.

### Privacidad, seguridad y costos

- **RF-018**: El código del bot (token) y la clave de los mensajes entrantes DEBEN guardarse como secretos (Lambda y
  GitHub), nunca en el repositorio. Antes de publicar, el dueño cambia el token de la prueba, porque quedó escrito en
  el chat.
- **RF-019**: Los registros, ntfy y los avisos de errores NO DEBEN llevar nombres, teléfonos ni el texto de los
  mensajes: sólo el tipo de aviso y sus identificadores.
- **RF-020**: La página de privacidad DEBE decir que el profesional puede recibir los avisos de su agenda por
  Telegram y suscribir su agenda al calendario de su celular, con el paciente a medias.
- **RF-021**: La función NO DEBE tener costo: sin servidor nuevo ni servicios de pago. Los avisos los envía la API
  en el momento; la agenda de la mañana y los reintentos, el cron de GitHub.

### Entidades clave

- **Vínculo de Telegram:** el chat, la ficha del profesional y su negocio, cuándo se unió, quién lo unió y el nombre
  de la cuenta de Telegram. Un chat puede estar unido a varias fichas, de negocios distintos.
- **Código de activación:** de un solo uso, para una ficha, con su vencimiento (15 minutos) y quién lo generó.
- **Aviso por Telegram:** por vínculo y por evento de la cita. Guarda su tipo, su estado (enviado, reintentando o
  descartado), los intentos y cuándo. No guarda el texto.
- **Suscripción al calendario:** por ficha. Guarda el enlace secreto (que se puede cambiar) y la última vez que un
  calendario la leyó.

## Criterios de éxito *(obligatorio)*

- **CE-001**: El aviso de una reserva, un cambio o una cancelación llega a Telegram en menos de 30 segundos en el
  95 % de los casos, con Telegram funcionando.
- **CE-002**: 0 avisos llegan a una persona que no está conectada a ese negocio. Lo comprueban pruebas automáticas
  con dos negocios, un profesional en los dos, un código vencido, un código usado y un chat sin código.
- **CE-003**: Activar Telegram toma menos de 1 minuto y como mucho 3 toques en el celular: escanear, «Iniciar» y
  listo.
- **CE-004**: Suscribir la agenda en el iPhone toma 2 toques («Agregar mi agenda al calendario» y «Suscribirse») y
  no descarga ningún archivo.
- **CE-005**: Un cambio en una cita aparece en el calendario suscrito en la siguiente actualización del celular, sin
  que el profesional haga nada.
- **CE-006**: Los emails al profesional no cambian: las pruebas de hoy pasan sin cambiar lo que comprueban.
- **CE-007**: Costo mensual: $0, sin servidor nuevo.
- **CE-008**: Ningún aviso, evento de calendario ni registro lleva el nombre completo del paciente, su contacto, el
  motivo o la nota de la cancelación, ni nada clínico. Lo comprueban pruebas automáticas.

## Supuestos

- **Un solo bot para toda la plataforma** (@agenda360bot), con el nombre y la foto de Agenda360. Un bot por negocio
  queda para cuando lleguemos al paciente, si se quiere.
- **Disponible en todos los negocios**, sin interruptor del super admin: no tiene riesgo ni costo, y cada profesional
  decide si lo activa. Si faltan las claves del bot, las tarjetas del panel no aparecen.
- **Los avisos al momento respetan el interruptor de hoy** «Avisarle de cada cita nueva» para las citas nuevas. Los
  cambios, las cancelaciones, las confirmaciones y los comprobantes llegan siempre al profesional conectado; quien no
  los quiera, se desconecta. Si se piden interruptores por tipo, van en otra spec.
- **El paciente va a medias** en Telegram y en el calendario, como pide la constitución para todo lo que sale del
  panel (los avisos al celular y las invitaciones de calendario de la spec 027). En la prueba salía completo; así
  queda corregido.
- **El calendario suscrito se actualiza cuando el celular decide.** En el iPhone suele ser cada 15 minutos a una hora.
  El aviso por Telegram sí es al momento.
- **Telegram no cifra de punta a punta los chats con bots:** por eso los avisos van con el paciente a medias y sin
  nada clínico.
- **Fuera de alcance (fase 2 y siguientes):**
  - conversar con el soporte por el mismo bot: el bot reenvía al soporte y la respuesta vuelve por el bot. Es la
    siguiente en la lista: al dueño le gustó y quiere llevarla a producción («ten la ahí pendiente que me gustó eso
    para implementar en producción», 2026-12-09). El vínculo de esta spec ya dice quién escribe y de qué negocio,
    así que no hay que volver a pedir el código;
  - los avisos por Telegram al paciente (recordatorio y cambios), con el enlace al confirmar la reserva;
  - avisos al propietario o a recepción de todo el negocio;
  - otras acciones desde Telegram, como cancelar o mover una cita (confirmar sí entra, RF-022);
  - un bot por negocio;
  - el WhatsApp automático de la 060 y la 061, que siguen pausados;
  - la beta.
