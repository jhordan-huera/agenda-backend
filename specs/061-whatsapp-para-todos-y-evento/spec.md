# Especificación: Recordatorios por WhatsApp para todos, y la cita como evento de WhatsApp

**Carpeta**: `specs/061-whatsapp-para-todos-y-evento` (rama de trabajo: `dev`) · **Creada**: 2026-12-09

**Estado**: Archivada (2026-12-09), sin implementar: el dueño eligió enviar los recordatorios sólo por Telegram (spec 062) y pausó el WhatsApp automático

**Repos**:
- **agenda-backend:** quién recibe el recordatorio (todos, salvo quien se dé de baja), la baja desde la ficha y por
  «BAJA», la fecha y la hora escritas en el mensaje, el evento de WhatsApp de la cita, las respuestas «Asistiré» y
  «No asistiré» y el interruptor del evento para el super admin.
- **agenda-front:** la línea de aviso en la reserva online en lugar de la casilla, la fila de la ficha del paciente,
  la nota de los ajustes de avisos, la marca «Confirmada por el paciente» y el aviso «No asistirá» en el panel, el
  interruptor del evento en el panel del super admin y la página de privacidad.
- **La beta:** no lo lleva.

**Depende de**: la spec 060 (recordatorios de cita por WhatsApp), publicada el 2026-12-09 con el PR back #93 y el
front #78, y «Tu cita» (spec 010), cuyo enlace llevan el mensaje y el evento.

## Pedido

El 2026-12-09 el dueño probó la 060 en local, con el número del negocio y su celular. Pidió tres cambios:
- «Esto no debería dejar que seleccione el cliente, simplemente debería enviarse sí o sí.» Entre tres opciones
  (siempre con aviso, la casilla ya marcada o dejarlo como está), eligió **siempre, con aviso**.
- «WhatsApp tiene la parte de eventos, entonces deberíamos poder crear uno.» Quiere que la cita llegue también como
  un evento de WhatsApp, que desde abril de 2025 se puede crear en los chats personales. Se probó el mismo día: el
  evento llegó a su celular desde el número del negocio y lo aprobó («sí, así está bien»).
- «Tanto en el texto como en el evento debe indicar fecha y hora.»

Al revisar la spec respondió dos preguntas:
- **Cuándo sale el evento:** «junto al recordatorio», en la misma pasada y con el mismo plazo del texto (normalmente
  el día antes). Son dos mensajes por cita.
- **«Asistiré» y «No asistiré»:** «avisar al negocio». «Asistiré» deja la cita marcada como confirmada por el paciente;
  «No asistiré» avisa al consultorio, sin cancelar la cita sola. En la prueba, la respuesta del dueño al evento llegó
  al número del negocio, así que se pueden leer.

Lo que se le explicó y aceptó:
- **Sube el riesgo de bloqueo del número.** Escribir a quien no lo pidió es lo que más hace que WhatsApp bloquee un
  número que no usa la API oficial. Ayudan el nombre del consultorio en el mensaje, el aviso en la reserva, la baja con
  «BAJA», el ritmo y los topes.
- **Privacidad:** recordar una cita que el paciente pidió se puede justificar como parte del servicio, pero cambia el
  texto de /privacidad y conviene que el abogado lo revise.
- **El evento:** el programa que conecta el número hoy (Evolution API) no tiene cómo enviar eventos, aunque la
  librería que usa por dentro sí sabe armarlos; con ella se hizo la prueba. Cómo se envía lo decide el plan.

Cambia dos decisiones de la 060: «sólo a los pacientes que lo aceptan» (la casilla de la reserva y la marca del
equipo) pasa a «a todos, salvo quien se dé de baja», y el recordatorio deja de ser sólo un mensaje de texto.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - El recordatorio por WhatsApp llega a todos los pacientes (Prioridad: P1)

En un negocio habilitado por el super admin, todo paciente con celular recibe el recordatorio por WhatsApp, además del
email, sin tener que marcar nada. La reserva online ya no tiene la casilla: dice que el recordatorio llegará por
WhatsApp y cómo no recibirlo. El mensaje dice, escritos, el día y la hora de la cita.

**Por qué esta prioridad:** es lo que pidió el dueño. Con la casilla, la mayoría de los pacientes no lo recibiría.

**Prueba independiente:** con el número conectado y el negocio habilitado, se agenda una cita para mañana desde la
reserva online y otra desde el panel, sin marcar nada. En la pasada siguiente del cron les llegan el email y el
WhatsApp a los dos, con el día y la hora escritos.

**Escenarios de aceptación:**

1. **Dado** la reserva online de un negocio habilitado, **cuando** el paciente llena sus datos, **entonces** no ve
   ninguna casilla de WhatsApp y ve la línea «Te enviaremos el recordatorio por WhatsApp desde el +593 …; para no
   recibirlo, responde BAJA».
2. **Dado** un negocio no habilitado, **cuando** el paciente reserva, **entonces** no ve la línea ni recibe WhatsApp.
3. **Dado** un paciente con celular válido y sin baja, en un negocio habilitado con los recordatorios encendidos y el
   número conectado, **cuando** su cita entra en las horas de antelación, **entonces** recibe el WhatsApp, venga su
   ficha de la reserva online, del panel o de una importación.
4. **Dado** el mensaje del recordatorio, **cuando** el paciente lo lee, **entonces** ve el día escrito con el día de la
   semana, el número y el mes (por ejemplo, «el jueves 11 de diciembre», o «mañana, jueves 11 de diciembre») y la hora
   de inicio (por ejemplo, «a las 11:00»), en la hora del negocio.
5. **Dado** un paciente sin celular o con uno mal escrito, **cuando** sale su recordatorio, **entonces** sólo recibe
   el email, como hoy.
6. **Dado** el resto de las reglas de la 060 (tiempo, horas de silencio, una vez por versión de la cita, citas con
   varios pacientes, texto sin datos clínicos, ritmo y topes), **cuando** sale el recordatorio, **entonces** se
   cumplen igual.

---

### Historia 2 - El paciente o el equipo lo quitan (Prioridad: P1)

Quien no quiere recibirlo responde «BAJA», como hoy. El equipo también puede quitarlo desde la ficha, por ejemplo si
el paciente lo pide en el consultorio, y volver a activarlo si el paciente cambia de opinión.

**Por qué esta prioridad:** si el envío es para todos, salir tiene que ser fácil. También baja el riesgo de que
reporten el número.

**Prueba independiente:** se responde «BAJA» y el siguiente recordatorio sale sólo por email. En otra ficha, el equipo
lo quita y no sale; lo vuelve a activar y sale.

**Escenarios de aceptación:**

1. **Dado** un paciente que responde «BAJA» (o «baja», «stop», «salir», «no»), **cuando** llega su respuesta,
   **entonces** deja de recibirlos en todas las fichas con ese teléfono, en cualquier negocio, y le llega la
   confirmación, como en la 060.
2. **Dado** la ficha de un paciente en un negocio habilitado, **cuando** alguien del equipo que puede editarla quita
   «Recordatorios por WhatsApp», **entonces** ese paciente ya no los recibe, queda la fecha y quién lo hizo, y la
   actividad lo registra.
3. **Dado** una ficha con la baja, **cuando** el equipo vuelve a activarlo, **entonces** el paciente vuelve a
   recibirlos y queda en la actividad. Si la baja fue por «BAJA», antes la ficha pregunta: «Se dio de baja por WhatsApp
   el <fecha>. ¿Lo activas de nuevo? Hazlo sólo si el paciente te lo pidió».
4. **Dado** la ficha, **cuando** alguien la abre, **entonces** ve si el paciente recibe los recordatorios por WhatsApp
   y, si no, desde cuándo y por qué (respondió «BAJA» o lo quitó el equipo).
5. **Dado** el propietario de un negocio habilitado, **cuando** abre sus ajustes de avisos, **entonces** ve que los
   recordatorios salen también por WhatsApp a todos los pacientes con celular y cuántos se dieron de baja.

---

### Historia 3 - La cita llega como evento de WhatsApp (Prioridad: P2)

Junto con el recordatorio, el paciente recibe su cita como un evento de WhatsApp: «Cita en <negocio>», con el día, la
hora de inicio y de fin y el lugar. Lo ve en el chat y en los eventos de WhatsApp, que además le puede avisar antes.
Si toca «Asistiré», la cita queda confirmada por el paciente; si toca «No asistiré», el consultorio se entera.

**Por qué esta prioridad:** lo pidió el dueño, hace más fácil no olvidar la cita y le dice al consultorio quién va a
ir. Es P2 porque se suma al recordatorio de texto, que ya cumple lo esencial.

**Prueba independiente:** con el interruptor del evento encendido, a un paciente le llegan el texto y el evento en la
misma pasada, y ve el evento con el día y la hora correctos, escritos en la descripción y en la tarjeta. Toca
«Asistiré» y la cita aparece confirmada por el paciente en la agenda; toca «No asistiré» y al consultorio le llega el
aviso. Con el interruptor apagado, sólo le llega el texto.

**Escenarios de aceptación:**

1. **Dado** el interruptor del evento encendido, **cuando** sale el recordatorio de un paciente que recibe los
   recordatorios por WhatsApp, **entonces** en la misma pasada recibe el texto y después un evento con el nombre «Cita
   en <negocio>», la hora de inicio y de fin, y el lugar: la dirección del local, «A domicilio» o «Videollamada».
2. **Dado** el evento, **cuando** el paciente lo abre, **entonces** la descripción dice, escritos, el día (por
   ejemplo, «Jueves 11 de diciembre») y la hora de inicio y de fin (por ejemplo, «de 11:00 a 11:45»), en la hora del
   negocio, además del profesional y el enlace a «Tu cita». Eso, aparte del día y la hora que WhatsApp muestra en la
   tarjeta.
3. **Dado** el evento, **cuando** el paciente lo abre, **entonces** no ve el servicio, el precio, las notas, su
   dirección ni nada clínico.
4. **Dado** una cita con evento enviado, **cuando** se mueve a otra fecha u hora o se cancela, **entonces** el evento
   se actualiza o se marca cancelado, si WhatsApp lo permite; si no lo permite, al moverla sale el evento de la nueva
   fecha y hora.
5. **Dado** que el evento no se puede enviar, **cuando** sale el recordatorio, **entonces** el texto sale igual y queda
   registrado que el evento no salió y por qué.
6. **Dado** el panel del super admin, **cuando** enciende o apaga «Enviar la cita como evento», **entonces** vale para
   toda la plataforma desde la pasada siguiente y queda en su actividad. Apagado es lo de fábrica.
7. **Dado** un paciente que toca «Asistiré» en el evento, **cuando** llega su respuesta, **entonces** la cita queda
   con la marca «Confirmada por el paciente», visible en la cita y en la agenda del equipo, y la actividad lo registra
   como hecho por el paciente. El estado de la cita no cambia.
8. **Dado** un paciente que toca «No asistiré», **cuando** llega su respuesta, **entonces** el consultorio recibe un
   aviso en el panel («<paciente> dice que no asistirá a su cita del <día> a las <hora>»), la cita muestra «El paciente
   dice que no asistirá» y la actividad lo registra. La cita no se cancela sola: el equipo decide.
9. **Dado** un paciente que cambia su respuesta, **cuando** llega la nueva, **entonces** vale la última: la marca de la
   cita cambia, queda en la actividad y, si pasa a «No asistiré», el consultorio recibe el aviso.

---

### Casos límite

- **El mismo teléfono en dos negocios habilitados:** «BAJA» lo quita en los dos. La baja que pone el equipo vale sólo
  para su negocio.
- **La reserva cae en una ficha que ya existe:** el recordatorio va al teléfono de la ficha, como los demás avisos. La
  línea de la reserva muestra sólo el número de Agenda360, no el teléfono del paciente.
- **Dos pacientes de la misma cita con el mismo teléfono:** les llega un solo mensaje con los nombres de los dos, como
  en la 060, y un solo evento.
- **Muchas fichas nuevas a la vez (por ejemplo, una importación):** los recordatorios siguen el ritmo y los topes; los
  que no alcanzan salen en la pasada siguiente si siguen en plazo. Si se llega al tope del día, llega el aviso por ntfy
  de la 060.
- **El texto y el evento cuentan como dos mensajes** para el ritmo y los topes.
- **Una versión vieja de WhatsApp que no muestra eventos:** el paciente ve un aviso de mensaje no compatible; el texto
  ya tiene el día, la hora y el enlace a «Tu cita».
- **Una cita que cruza la medianoche o un cambio de hora:** el día y la hora escritos son los del negocio, iguales a los
  de «Tu cita» y del email.
- **La cita se cancela antes de la pasada:** no sale ni el texto ni el evento.
- **Una respuesta al evento que llega tarde:** si la cita ya empezó, se canceló o se movió a otra fecha u hora, la
  respuesta al evento viejo no cambia nada.
- **La cita se mueve después de una respuesta:** la marca de la respuesta se borra, porque era para la fecha anterior;
  vale la respuesta al evento de la nueva fecha.
- **Una cita con varios pacientes:** cada paciente responde por su cuenta y la cita muestra la respuesta de cada uno.
  Si dos comparten el teléfono, la respuesta vale para los dos.
- **«Asistiré» en una cita que el negocio aún no confirmó:** la cita sigue «Por confirmar» para el negocio; la marca
  sólo dice que el paciente piensa ir.
- **El negocio deja de estar habilitado:** no sale nada; las bajas se conservan por si se vuelve a encender.
- **Al publicar:** hoy no hay servidor de WhatsApp en producción ni negocios habilitados, así que no hay permisos ni
  bajas reales. Si los hubiera, las bajas (por «BAJA» o del equipo) se respetan y todas las demás fichas pasan a
  recibir.

## Requisitos *(obligatorio)*

### Quién lo recibe

- **RF-001**: En un negocio habilitado, con los recordatorios encendidos y el número conectado, el recordatorio por
  WhatsApp DEBE salir a todo paciente de la cita que tenga un celular válido y no se haya dado de baja, sin importar
  cómo se creó su ficha (reserva online, panel o importación).
- **RF-002**: La reserva online NO DEBE tener la casilla de WhatsApp. En un negocio habilitado, y con el número de
  Agenda360 configurado, DEBE mostrar junto a los datos del paciente la línea «Te enviaremos el recordatorio por
  WhatsApp desde el <número de Agenda360>; para no recibirlo, responde BAJA». En los demás negocios, nada.
- **RF-003**: Siguen las reglas de la 060: las de tiempo, las horas de silencio, una vez por versión de la cita, las
  citas con varios pacientes, el texto sin servicio, precio, notas ni nada clínico, al menos 15 segundos entre
  mensajes, el tope por pasada y el diario, el registro de cada envío, el estado del número, los avisos por ntfy y el
  email sin cambios.

### La fecha y la hora

- **RF-004**: El mensaje de texto DEBE decir, escritos, el día de la cita con el día de la semana, el número y el mes
  (por ejemplo, «el jueves 11 de diciembre»; si es mañana, «mañana, jueves 11 de diciembre») y la hora de inicio
  (por ejemplo, «a las 11:00»), en la hora del negocio.
- **RF-005**: La descripción del evento DEBE decir, escritos, el día (con el día de la semana, el número y el mes) y la
  hora de inicio y de fin (por ejemplo, «de 11:00 a 11:45»), en la hora del negocio. Y el evento DEBE llevar el inicio
  y el fin correctos para que WhatsApp los muestre en su tarjeta.

### La baja

- **RF-006**: «BAJA» y sus variantes DEBEN seguir dando de baja en todas las fichas con ese teléfono, con la
  confirmación al paciente y el registro en la actividad de cada negocio como hecho por el paciente.
- **RF-007**: Quienes pueden editar la ficha DEBEN poder quitar y volver a activar los recordatorios por WhatsApp de
  un paciente. Cada cambio queda con la fecha y quién lo hizo, y en la actividad del negocio.
- **RF-008**: Si la baja fue por «BAJA», volver a activarlo DEBE pedir una confirmación que diga cuándo se dio de baja
  el paciente.
- **RF-009**: La ficha DEBE mostrar si el paciente recibe los recordatorios por WhatsApp y, si no, desde cuándo y por
  qué. Los ajustes de avisos de un negocio habilitado DEBEN decir que salen a todos los pacientes con celular y cuántos
  se dieron de baja.

### El evento

- **RF-010**: Con el interruptor del evento encendido, el paciente que recibe los recordatorios por WhatsApp DEBE
  recibir también su cita como evento de WhatsApp, junto con el recordatorio de texto: en la misma pasada, con el mismo
  plazo y las mismas reglas de tiempo (normalmente el día antes). Primero el texto y después el evento.
- **RF-011**: El evento DEBE llamarse «Cita en <negocio>» y llevar el lugar (la dirección del local, «A domicilio» o
  «Videollamada») y, en la descripción, el día y la hora (RF-005), el profesional, el enlace a «Tu cita» y que para
  cambiar o cancelar la cita se entra a «Tu cita». NO DEBE llevar el servicio, el precio, las notas, la dirección del
  paciente ni nada clínico.
- **RF-012**: Si la cita se mueve o se cancela después de enviado el evento, el sistema DEBE actualizarlo o marcarlo
  cancelado si WhatsApp lo permite. Si no lo permite, al moverla DEBE salir el evento de la nueva fecha y hora.
- **RF-013**: Si el evento no sale, el texto DEBE salir igual, y DEBE quedar registrado que el evento no salió y por
  qué.
- **RF-014**: Cuando el paciente toca «Asistiré» en el evento, la cita DEBE quedar con la marca nueva «Confirmada por
  el paciente», visible en la cita y en la agenda del equipo, sin cambiar el estado de la cita.
- **RF-015**: Cuando el paciente toca «No asistiré», el consultorio DEBE recibir un aviso en el panel, como los demás
  avisos del equipo (el plan decide el canal exacto), y la cita DEBE mostrar «El paciente dice que no asistirá». La
  cita NO DEBE cancelarse sola.
- **RF-016**: Si el paciente cambia su respuesta, DEBE valer la última. Una respuesta a un evento de una fecha u hora
  que ya no vale, o de una cita que ya empezó o se canceló, NO DEBE cambiar nada. Al mover la cita, la marca anterior
  DEBE borrarse.
- **RF-017**: Cada respuesta que cambia la cita DEBE quedar en la actividad del negocio como hecha por el paciente.
  El aviso del panel puede llevar el nombre completo del paciente; los avisos por ntfy y al celular, sólo a medias.
- **RF-018**: El super admin DEBE poder encender y apagar «Enviar la cita como evento» para toda la plataforma
  (apagado de fábrica), y el cambio DEBE quedar en su actividad.
- **RF-019**: El evento DEBE contar como un mensaje más para el ritmo, el tope por pasada y el tope diario, y quedar
  registrado como los demás mensajes.

### Privacidad y costos

- **RF-020**: La página de privacidad DEBE decir que, en los negocios que lo usan, los recordatorios de cita también
  salen por WhatsApp, como mensaje y como evento, desde el número de Agenda360 a todos los pacientes con celular; qué
  datos llevan, que el consultorio ve si el paciente respondió «Asistiré» o «No asistiré», y cómo darse de baja. Fuera de /privacidad no se nombra la ley de datos personales.
- **RF-021**: Los avisos por ntfy y los registros públicos del cron NO DEBEN llevar teléfonos ni nombres completos:
  sólo cifras o datos a medias, como hoy.
- **RF-022**: La función NO DEBE gastar de AWS ni de Vercel más que hoy, ni sumar servicios de pago. Si para enviar el
  evento hace falta cambiar el programa del servidor de WhatsApp, debe seguir siendo gratis y el dueño lo aprueba antes.

### Entidades clave

- **Baja de WhatsApp del paciente:** por ficha (por negocio): si recibe o no los recordatorios por WhatsApp, desde
  cuándo, por qué (respondió «BAJA» o lo quitó el equipo) y quién. Reemplaza al consentimiento de la 060.
- **Evento de WhatsApp de la cita:** por cita, paciente y versión de la cita (fecha y hora): enviado, actualizado,
  cancelado o no enviado y por qué, y cuándo.
- **Interruptor del evento:** uno para toda la plataforma, del super admin, apagado de fábrica.
- **Respuesta del paciente al evento:** por cita, paciente y versión de la cita: «Asistiré» o «No asistiré», cuándo
  llegó y cuál fue la última. Da la marca «Confirmada por el paciente» o «El paciente dice que no asistirá».
- **Recordatorio por WhatsApp, número de Agenda360 y habilitación del negocio:** como en la 060.

## Criterios de éxito *(obligatorio)*

- **CE-001**: En las pruebas automáticas, el 100 % de los pacientes con celular válido y sin baja de un negocio
  habilitado reciben el recordatorio por WhatsApp, vengan de la reserva online, del panel o de una importación.
- **CE-002**: 0 WhatsApp (texto o evento) a quien se dio de baja, a negocios no habilitados o con los recordatorios
  apagados, comprobado con pruebas automáticas de cada camino.
- **CE-003**: La reserva online no tiene ninguna casilla de WhatsApp; la línea de aviso se ve en los negocios
  habilitados y en ningún otro, a 390 y a 1280 px.
- **CE-004**: Quitar o volver a activar los recordatorios en la ficha toma como mucho 3 toques, y el 100 % de los
  cambios queda en la actividad.
- **CE-005**: El 100 % de los mensajes y de los eventos de las pruebas dicen el día (día de la semana, número y mes) y
  la hora correctos en la hora del negocio, también en una cita para mañana y en otra para dentro de varios días.
- **CE-006**: Con el número real, el evento se ve en el chat del paciente con el día y la hora correctos, en un
  Android y en un iPhone.
- **CE-007**: 0 recordatorios de texto perdidos por culpa del evento: si el evento falla, el texto sale en la misma
  pasada.
- **CE-009**: Con el número real, después de tocar «Asistiré» la cita aparece confirmada por el paciente en la agenda,
  y después de tocar «No asistiré» el aviso llega al panel del consultorio, en menos de 1 minuto. 0 citas canceladas
  solas por una respuesta, y el 100 % de las respuestas que cambian una cita quedan en la actividad.
- **CE-008**: El texto y el evento no llevan servicio, precio, notas ni datos clínicos, comprobado con pruebas
  automáticas. Los emails no cambian, entre dos WhatsApp pasan al menos 15 segundos, no se pasa de los topes y el
  costo extra es $0.

## Supuestos

- **El dueño eligió «siempre, con aviso» sabiendo que sube el riesgo de bloqueo.** Si WhatsApp bloquea el número, los
  emails siguen y el dueño conecta otro número con la guía, como en la 060.
- **Privacidad:** el abogado revisa el texto de /privacidad antes de habilitar negocios con pacientes reales. No
  bloquea la spec; el reporte lo deja como pendiente.
- **El evento ya se probó:** el 2026-12-09 se envió un evento desde un dispositivo vinculado al número del negocio a
  un chat personal, con la librería que Evolution API usa por dentro, y se vio bien. La respuesta del dueño al evento
  también llegó al número del negocio, así que «Asistiré» y «No asistiré» se pueden leer. Falta comprobarlo en un
  iPhone (CE-006). Cómo se envía y se leen las respuestas en producción (adaptar el servidor de WhatsApp o un
  conector propio) lo decide el plan.
- **«Confirmada por el paciente» es una marca nueva**, aparte del estado de la cita: el negocio sigue confirmando como
  hoy. El texto exacto de la marca y del aviso «No asistirá» se ajusta en el plan con el estilo del panel.
- **La constitución** (principios III y VI) dice «sólo a los pacientes que lo aceptan» y nombra a Evolution API como
  el servicio de WhatsApp: se enmienda con el plan.
- **El teléfono de la ficha manda:** la línea de la reserva sólo muestra el número de Agenda360; el recordatorio va al
  teléfono de la ficha.
- **Volver a activar después de una «BAJA»** es sólo para cuando el paciente lo pide; la confirmación lo recuerda.
- **Teléfonos de Ecuador por defecto**, como en la 060.
- **Fuera de alcance:**
  - otros avisos automáticos por WhatsApp (confirmación, cancelación, pagos, encuesta, lista de espera): siguen como
    hoy, con el mensaje ya escrito que envía el profesional;
  - eventos para el profesional o para el equipo;
  - un número por negocio, conversar con los pacientes desde el panel y la API oficial de WhatsApp (de Meta);
  - la beta.
