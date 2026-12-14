# Especificación: Recordatorios de cita por WhatsApp

**Carpeta**: `specs/060-recordatorios-whatsapp` (rama de trabajo: `dev`) · **Creada**: 2026-12-09

**Estado**: Publicada (2026-12-09, PR back #93 y front #78)

**Repos**:
- **agenda-backend:** el envío del recordatorio por WhatsApp junto al del email, el consentimiento de cada paciente,
  la baja al responder, el interruptor por negocio, el estado del número para el super admin y la guía para instalar
  el servidor de WhatsApp.
- **agenda-front:** la casilla en la reserva online, la marca en la ficha del paciente, el interruptor y el estado en
  el panel del super admin, y la página de privacidad.
- **La beta:** no lo lleva.

**Depende de**: los recordatorios por email (ya publicados) y «Tu cita» (spec 010), cuyo enlace lleva el mensaje.

## Pedido

El dueño del producto pidió, el 2026-12-09, enviar mensajes de WhatsApp con su número o con uno aparte, usando
Evolution API. Se le explicaron las opciones y eligió: «Evolution API con un número aparte, en el servidor gratis de
Oracle. Empezaría sólo con los recordatorios de cita, y sólo a los pacientes que acepten recibirlos. Hagamos esto».

Lo que se le explicó y aceptó:
- **El número es aparte**, nunca el personal del dueño. Evolution API entra a WhatsApp como WhatsApp Web, sin permiso
  oficial, y WhatsApp puede bloquear el número. Si eso pasa, se pierde ese número y no el del dueño.
- **El servidor de WhatsApp vive fuera de AWS y de Vercel**, en una máquina gratis de Oracle Cloud, para no gastar.
  AWS Amplify no sirve: no puede tener un programa encendido todo el día.
- **El email sigue saliendo igual.** El WhatsApp es un aviso más, no lo reemplaza.

Cambia una decisión del 2026-10-14 («WhatsApp por API descartado», specs 010 a 013): desde ahora, los recordatorios
de cita pueden salir solos por WhatsApp, con las reglas de esta spec. Los demás avisos por WhatsApp siguen como hoy:
el panel ofrece el mensaje ya escrito y lo envía el profesional.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - El paciente recibe el recordatorio por WhatsApp (Prioridad: P1)

Un paciente que aceptó recibe, además del email, un WhatsApp del número de Agenda360 que le recuerda su cita con el
nombre del negocio, el día, la hora, con quién se atiende y el enlace a «Tu cita».

**Por qué esta prioridad:** es lo que pidió el dueño. El email se pierde entre otros correos; el WhatsApp se lee.

**Prueba independiente:** con el número conectado, el negocio habilitado y un paciente que aceptó, se agenda una cita
para mañana. En la pasada siguiente del cron llegan el email y el WhatsApp. A un paciente que no aceptó sólo le llega
el email.

**Escenarios de aceptación:**

1. **Dado** un paciente que aceptó, en un negocio habilitado, con el número conectado, **cuando** su cita entra en las
   horas de antelación del recordatorio del negocio, **entonces** recibe un WhatsApp con el nombre del negocio, el día,
   la hora, el profesional y el enlace a «Tu cita», y el email sale igual que hoy.
2. **Dado** un paciente que no aceptó (o que se dio de baja), **cuando** sale su recordatorio, **entonces** sólo
   recibe el email.
3. **Dado** un recordatorio por WhatsApp ya enviado, **cuando** la cita no cambia, **entonces** no sale otro. Si la
   cita se mueve a otra fecha u hora, sale el recordatorio de la nueva, como con el email.
4. **Dado** un negocio que apagó los recordatorios o que el super admin no habilitó, **cuando** llega la hora,
   **entonces** no sale ningún WhatsApp.
5. **Dado** una cita con varios pacientes (spec 004), **cuando** sale el recordatorio, **entonces** cada paciente que
   aceptó recibe el suyo; si dos comparten el teléfono, les llega uno solo, con los nombres de los dos.

---

### Historia 2 - Sólo a quien aceptó, y con baja fácil (Prioridad: P1)

El paciente decide. En la reserva online marca, si quiere, «Recordarme la cita por WhatsApp». En el consultorio, el
equipo marca en la ficha que el paciente aceptó. Cuando ya no quiere, responde «BAJA» y no le llega ninguno más.

**Por qué esta prioridad:** el dueño pidió «sólo a los pacientes que acepten». Son datos de salud y la ley de datos
personales pide consentimiento. Además, escribir a quien no lo pidió es lo que más hace que WhatsApp bloquee el
número.

**Prueba independiente:** se reserva sin marcar la casilla y no llega el WhatsApp. Se reserva marcándola y llega. Se
responde «BAJA» y llega la confirmación de la baja; el siguiente recordatorio sale sólo por email.

**Escenarios de aceptación:**

1. **Dado** el formulario de la reserva online de un negocio habilitado, **cuando** el paciente lo llena, **entonces**
   ve la casilla «Recordarme la cita por WhatsApp» sin marcar, con el número al que llegará y el número de Agenda360
   desde el que saldrá.
2. **Dado** un paciente que marca la casilla, **cuando** reserva, **entonces** su ficha queda con «Acepta
   recordatorios por WhatsApp», con la fecha y «desde la reserva online». Si no la marca, la ficha queda como estaba.
3. **Dado** la ficha de un paciente en el panel, **cuando** alguien del equipo marca o desmarca «Acepta recordatorios
   por WhatsApp», **entonces** queda guardado con la fecha y quién lo hizo, y la actividad lo registra.
4. **Dado** un paciente que responde «BAJA» (también «baja», «stop», «salir» o «no»), **cuando** llega su respuesta,
   **entonces** todas las fichas con ese teléfono, en cualquier negocio, quedan sin el consentimiento; recibe «Listo,
   ya no te enviaremos recordatorios por WhatsApp» y la actividad de cada negocio lo registra como hecho por el
   paciente.
5. **Dado** un paciente que escribe otra cosa al número, **cuando** llega su mensaje, **entonces** recibe una sola
   respuesta automática al día: el número sólo envía recordatorios y, para hablar con el consultorio, le da el
   teléfono o el WhatsApp del negocio de su último recordatorio.

---

### Historia 3 - El super admin conecta el número y habilita los negocios (Prioridad: P1)

El dueño conecta el número aparte una vez, escaneando un QR en su servidor de WhatsApp, y en el panel del super admin
ve si está conectado. Habilita los recordatorios por WhatsApp negocio por negocio. Si el número se desconecta, se
entera por ntfy.

**Por qué esta prioridad:** sin el número conectado no sale nada, y un número desconectado sin aviso es un
recordatorio perdido para cada paciente.

**Prueba independiente:** con el servidor apagado, el panel dice «Desconectado» y llega un aviso por ntfy. Al
encenderlo, dice «Conectado» y llega el aviso de que volvió.

**Escenarios de aceptación:**

1. **Dado** el panel del super admin, **cuando** abre los ajustes de la plataforma, **entonces** ve el estado del
   número (Conectado, Desconectado o Sin configurar), cuál es el número y cuándo salió el último recordatorio.
2. **Dado** la ficha de un negocio en el panel del super admin, **cuando** enciende «Recordatorios por WhatsApp»,
   **entonces** ese negocio empieza a ofrecer la casilla en su reserva online y la marca en sus fichas. Queda en la
   actividad del super admin. Apagado es lo de fábrica.
3. **Dado** el número desconectado (o el servidor caído), **cuando** pasa el cron, **entonces** el dueño recibe un
   solo aviso por ntfy y, al volver, otro que dice que se recuperó. Mientras tanto, los emails salen igual.
4. **Dado** el propietario de un negocio habilitado, **cuando** abre sus ajustes de avisos, **entonces** ve que los
   recordatorios también salen por WhatsApp a quienes aceptaron y cuántos pacientes aceptaron.

---

### Historia 4 - El servidor de WhatsApp gratis y fácil de instalar (Prioridad: P2)

El dueño instala el servidor de WhatsApp en la máquina gratis de Oracle Cloud siguiendo una guía en español, paso a
paso, con los archivos ya listos para copiar.

**Por qué esta prioridad:** es la condición para que todo lo demás funcione sin costo, pero es una sola vez.

**Prueba independiente:** siguiendo la guía desde una cuenta nueva de Oracle se llega a un servidor con HTTPS, clave de
acceso y el número conectado, sin pagar nada.

**Escenarios de aceptación:**

1. **Dado** la guía, **cuando** el dueño la sigue, **entonces** queda un servidor que sólo responde con la clave, por
   HTTPS, que se reinicia solo si la máquina se reinicia, y que no guarda el historial de los mensajes.
2. **Dado** el servidor instalado, **cuando** se configuran las claves en GitHub y en la API, **entonces** el cron y la
   API lo alcanzan y el panel muestra «Conectado».

---

### Casos límite

- **Teléfono vacío o mal escrito:** no sale el WhatsApp de ese paciente; el email sale igual.
- **El teléfono no tiene WhatsApp:** no sale y no se reintenta para esa cita.
- **El servidor no responde:** se reintenta en las pasadas siguientes mientras la cita no haya empezado y siga en sus
  horas de antelación; nunca sale después de que empezó.
- **La cita se cancela antes de la pasada:** no sale.
- **Horas de silencio** (de 21:00 a 7:00 en la zona del negocio): no sale, igual que el email.
- **La cita se agendó dentro de las horas de antelación y el negocio envía confirmaciones:** no sale el
  recordatorio, igual que el email (el paciente acaba de recibir la confirmación).
- **Muchos recordatorios a la vez:** salen espaciados, con un tope por pasada y por día. Los que no alcanzan salen en
  la pasada siguiente si aún están en plazo.
- **Un paciente con el mismo teléfono en dos negocios:** cada negocio tiene su consentimiento, pero «BAJA» los quita
  todos, porque el paciente le habla al mismo número.
- **WhatsApp bloquea el número:** el panel dice «Desconectado» y llega el aviso por ntfy. Volver a empezar con otro
  número es tarea del dueño, con la misma guía.
- **Un negocio deja de estar habilitado:** los consentimientos se conservan, por si se vuelve a encender, pero no sale
  nada.

## Requisitos *(obligatorio)*

### El recordatorio

- **RF-001**: El sistema DEBE enviar el recordatorio de cita por WhatsApp sólo si se cumplen todas estas condiciones:
  el super admin habilitó el negocio, el negocio tiene encendidos los recordatorios, el paciente aceptó y tiene un
  teléfono válido, y el número de Agenda360 está conectado.
- **RF-002**: El recordatorio por WhatsApp DEBE salir con las mismas reglas de tiempo que el email: la antelación que
  eligió el negocio, sin las horas de silencio, sin repetir para la misma fecha y hora de la cita y con uno nuevo si la
  cita se mueve o se reactiva.
- **RF-003**: El mensaje DEBE decir: el saludo con el nombre del paciente, el nombre del negocio, el día y la hora,
  el profesional, si es virtual o a domicilio, el enlace a «Tu cita» y cómo darse de baja. NO DEBE decir el servicio,
  las notas, el precio ni nada de la historia clínica.
- **RF-004**: El email del recordatorio y su copia al profesional NO DEBEN cambiar.
- **RF-005**: Los WhatsApp DEBEN salir espaciados (al menos 15 segundos entre uno y otro), con un tope por pasada del
  cron y un tope diario para todo Agenda360, para no parecer envíos masivos.
- **RF-006**: Cada WhatsApp enviado (o que no pudo salir y por qué) DEBE quedar registrado con la cita, el paciente y
  la hora, como los emails, y verse en la lista de avisos enviados del negocio.

### El consentimiento

- **RF-007**: La reserva online de un negocio habilitado DEBE mostrar la casilla «Recordarme la cita por WhatsApp»,
  sin marcar, con el teléfono que escribió el paciente y el número de Agenda360 desde el que llegará.
- **RF-008**: La ficha del paciente DEBE mostrar si acepta recordatorios por WhatsApp, desde cuándo y cómo (reserva
  online, el equipo o la baja por WhatsApp). Quienes pueden editar la ficha DEBEN poder marcarlo o desmarcarlo.
- **RF-009**: Toda marca o desmarca del equipo DEBE quedar en la actividad del negocio. La de la reserva online va
  con la reserva. La baja por WhatsApp queda como hecha por el paciente.
- **RF-010**: Responder «BAJA» (o «baja», «stop», «salir», «no») DEBE quitar el consentimiento de todas las fichas
  con ese teléfono y responder con la confirmación. Cualquier otro mensaje recibe como mucho una respuesta automática
  al día, con el contacto del negocio de su último recordatorio.
- **RF-011**: Una ficha creada o editada sin marcar la casilla NO DEBE recibir WhatsApp. Lo de fábrica es «no».

### El super admin y el número

- **RF-012**: El super admin DEBE poder habilitar o deshabilitar los recordatorios por WhatsApp de cada negocio
  (apagado de fábrica), y el cambio DEBE quedar en su actividad.
- **RF-013**: El panel del super admin DEBE mostrar el estado del número (Conectado, Desconectado o Sin configurar),
  el número y la hora del último WhatsApp enviado.
- **RF-014**: Si el número se desconecta o el servidor no responde, el dueño DEBE recibir un aviso por ntfy, una sola
  vez, y otro cuando se recupere.
- **RF-015**: El propietario de un negocio habilitado DEBE ver en sus ajustes de avisos que los recordatorios también
  salen por WhatsApp y cuántos pacientes aceptaron.

### El servidor de WhatsApp

- **RF-016**: El servidor de WhatsApp DEBE instalarse con una guía en español y archivos listos, en una máquina gratis
  de Oracle Cloud, con HTTPS y una clave de acceso, sin servicios de pago.
- **RF-017**: El servidor NO DEBE guardar el historial de los mensajes ni de los contactos. Sólo lo necesario para
  mantener la sesión de WhatsApp.
- **RF-018**: La clave del servidor y su dirección DEBEN guardarse como secretos (GitHub y la API), nunca en el
  repositorio.
- **RF-019**: Los mensajes que llegan al número DEBEN entrar a la API sólo con una clave propia, para que nadie pueda
  dar de baja a un paciente haciéndose pasar por WhatsApp.

### Privacidad y costos

- **RF-020**: La página de privacidad DEBE decir que, si el paciente lo acepta, sus recordatorios también salen por
  WhatsApp, y cómo darse de baja.
- **RF-021**: Los avisos por ntfy y los registros públicos del cron NO DEBEN llevar teléfonos ni nombres completos:
  sólo cifras o datos a medias, como hoy.
- **RF-022**: La función NO DEBE gastar de AWS ni de Vercel más que hoy: el envío lo hace el cron de GitHub, igual
  que los emails.

### Entidades clave

- **Consentimiento de WhatsApp del paciente:** por ficha (por negocio): si acepta, desde cuándo, cómo (reserva
  online, el equipo) y quién lo marcó; y la baja, con su fecha y su origen.
- **Recordatorio por WhatsApp:** por cita, paciente y versión de la cita (fecha y hora): enviado, no enviado y por
  qué, y cuándo.
- **Número de Agenda360:** el número que envía, su estado de conexión y el último envío; uno para toda la plataforma.
- **Habilitación del negocio:** el interruptor del super admin, apagado de fábrica.

## Criterios de éxito *(obligatorio)*

- **CE-001**: 0 WhatsApp a pacientes que no aceptaron o que se dieron de baja, comprobado con pruebas automáticas de
  cada camino (reserva sin casilla, ficha sin marca, baja, negocio no habilitado, recordatorios apagados).
- **CE-002**: Con el número real, en una prueba con un negocio y pacientes de prueba, el WhatsApp llega en la misma
  pasada del cron que el email (como mucho 10 minutos de diferencia).
- **CE-003**: Después de responder «BAJA», la confirmación llega en menos de 1 minuto y no sale ningún WhatsApp más a
  ese teléfono.
- **CE-004**: Si el número se desconecta, el aviso por ntfy llega en menos de 20 minutos (dos pasadas del cron), una
  sola vez.
- **CE-005**: Los emails de recordatorio no cambian: las pruebas de hoy pasan sin cambiar lo que comprueban.
- **CE-006**: Costo mensual de la función: $0. El uso de AWS y de Vercel no sube.
- **CE-007**: Entre dos WhatsApp seguidos pasan al menos 15 segundos, y nunca se pasa del tope por pasada ni del
  diario.
- **CE-008**: El dueño instala el servidor siguiendo la guía y conecta el número en menos de una hora, sin ayuda.

## Supuestos

- **Un solo número para toda la plataforma**, el que el dueño consiga aparte (un chip prepago con WhatsApp Business).
  Cada mensaje dice de qué negocio es. Que cada negocio conecte su propio número queda para después.
- **Riesgo aceptado por el dueño:** WhatsApp puede bloquear el número en cualquier momento. Para bajar el riesgo: sólo
  a quien aceptó, mensajes espaciados, con tope y con la baja a mano. Si lo bloquean, los emails siguen y el dueño
  conecta otro número.
- **El servidor es del dueño:** lo instala con la guía, en su cuenta de Oracle Cloud (pide una tarjeta para
  registrarse, pero la máquina gratis no cobra). Oracle puede apagar las máquinas gratis que pasan una semana casi
  sin uso; el plan dice cómo evitarlo y, si pasa, el aviso por ntfy lo dice.
- **El dueño acepta el servicio externo** (Oracle Cloud y Evolution API) al pedir esta función, como pide la
  constitución para servicios nuevos.
- **Teléfonos de Ecuador por defecto:** un número sin código de país se toma como de Ecuador (+593), como ya hace la
  app.
- **Los pacientes de hoy no reciben nada** hasta que acepten. No se les escribe para pedirles el consentimiento.
- **Fuera de alcance:**
  - otros avisos por WhatsApp automáticos (confirmación, cancelación, pagos, encuesta, lista de espera): siguen como
    hoy, con el mensaje ya escrito que envía el profesional;
  - un número por negocio;
  - conversar con los pacientes desde el panel;
  - la API oficial de WhatsApp (de Meta);
  - mostrar el QR para conectar el número dentro del panel (se escanea en el propio servidor);
  - la beta.
