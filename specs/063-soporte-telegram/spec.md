# Especificación: Soporte de Agenda360 por Telegram

**Carpeta**: `specs/063-soporte-telegram` (rama de trabajo: `dev`) · **Creada**: 2026-12-09

**Estado**: Implementada (2026-12-10). Se publica el 2026-12-14 apagada, con la 062 (decisión del dueño): se activa al poner las claves y el grupo

**Repos**:
- **agenda-backend:**
  - lo que el profesional le escribe al bot va al grupo de soporte;
  - la respuesta del equipo vuelve por el bot;
  - el comando `/soporte`;
  - la migración.
- **agenda-front:**
  - una línea en la tarjeta «Avisos por Telegram»: «Escríbenos con /soporte»;
  - la página de privacidad.
- **La beta:** no lo lleva.

**Depende de**: la spec 062 (avisos al profesional por Telegram). Usa el mismo bot (@agenda360bot) y el mismo vínculo
entre un chat y la ficha de un profesional.

## Pedido

Durante la prueba de los avisos por Telegram, el dueño preguntó: «¿y si luego queremos que el profesional chatee con
nosotros? ¿Por el bot puede hacerlo?». Después pidió «tenlo ahí pendiente, que me gustó eso para implementar en
producción» y «ten listo lo de soporte para probarlo luego».

Se probó en local el 2026-12-09 con el bot de prueba:
- el dueño creó un grupo de Telegram y eligió el grupo con `/soporteaqui`;
- escribió como profesional;
- respondió desde el grupo.

El mensaje y la respuesta llegaron. Luego dijo: «listo, está bien, mandemos a producción todo».

Se queda como en la prueba:
- **Escriben los profesionales conectados.** Sólo quien tiene su Telegram unido a una ficha (spec 062).
- **El equipo responde desde un grupo de Telegram**, respondiendo al mensaje del profesional. Los mensajes llegan al
  celular del equipo, sin abrir el panel.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - El profesional le escribe al soporte desde el bot (Prioridad: P1)

El profesional conectado escribe `/soporte`, o directamente su duda, en el chat del bot. El mensaje llega al grupo de
soporte del equipo, con su nombre y su negocio.

**Por qué esta prioridad:** es lo que pidió el dueño. El profesional ya tiene el bot abierto por los avisos, y
escribir ahí es más rápido que buscar el WhatsApp o el email del soporte.

**Prueba independiente:**
1. Con un profesional conectado, se escribe «Hola, ¿cómo cambio mi horario?» en el chat del bot.
2. En segundos aparece en el grupo de soporte, con su nombre y su negocio.
3. El profesional recibe «📨 Le llegó al equipo de Agenda360».

**Escenarios de aceptación:**

1. **Dado** un profesional conectado, **cuando** escribe `/soporte`, **entonces** el bot le explica que puede escribir
   aquí su duda (texto, fotos o capturas), que le responde el equipo de Agenda360 en el mismo chat y que no envíe datos
   clínicos de sus pacientes.
2. **Dado** un profesional conectado, **cuando** escribe un texto que no es un comando, o manda una foto, una captura o
   un archivo, **entonces**:
   - el grupo de soporte recibe primero una línea con su nombre y su negocio («💬 Ana Torres · Centro Profesional»);
   - debajo recibe el mensaje tal cual;
   - el profesional recibe «📨 Le llegó al equipo de Agenda360. Te respondemos aquí mismo», como mucho una vez cada 10
     minutos, para no llenarle el chat.
3. **Dado** alguien que escribe al bot sin estar conectado, **entonces** el mensaje no llega al soporte y el bot le
   dice cómo activar Telegram desde el panel, como hoy.
4. **Dado** un profesional conectado a dos negocios, **entonces** la línea del grupo nombra los dos negocios.

---

### Historia 2 - El equipo responde desde el grupo (Prioridad: P1)

En el grupo de soporte, alguien del equipo responde al mensaje del profesional, con «Responder» de Telegram. La
respuesta le llega al profesional en su chat con el bot.

**Por qué esta prioridad:** sin respuesta, el soporte no sirve.

**Prueba independiente:** en el grupo se responde al mensaje del profesional y, en segundos, el profesional recibe
«💬 Soporte de Agenda360» con la respuesta.

**Escenarios de aceptación:**

1. **Dado** un mensaje de un profesional en el grupo, **cuando** alguien del equipo le responde con texto, **entonces**
   el profesional recibe «💬 Soporte de Agenda360» y el texto. No ve el nombre de quien respondió.
2. **Dado** lo mismo, **cuando** la respuesta es una foto, una captura o un archivo, **entonces** el profesional la
   recibe igual, después de la línea «💬 Soporte de Agenda360».
3. **Dado** una respuesta entregada, **entonces** el bot le pone 👍 en el grupo, para que el equipo sepa que llegó.
4. **Dado** un profesional que bloqueó el bot o se desconectó, **cuando** el equipo le responde, **entonces** el bot
   avisa en el grupo que no se pudo entregar y por qué.
5. **Dado** un mensaje en el grupo que no responde a un mensaje de un profesional (una conversación del equipo),
   **entonces** el bot no hace nada.
6. Se puede responder al mensaje del profesional o a la línea con su nombre: las dos van al mismo profesional.

---

### Historia 3 - El dueño elige el grupo de soporte (Prioridad: P1)

El dueño crea un grupo de Telegram con su equipo y agrega a @agenda360bot. Ese grupo queda como el de soporte.

**Por qué esta prioridad:** sin grupo, los mensajes no tienen a dónde llegar.

**Prueba independiente:** con el grupo configurado, un mensaje de un profesional llega ahí. Sin grupo, el bot le dice
al profesional que el soporte por Telegram no está disponible.

**Escenarios de aceptación:**

1. **Dado** un grupo con @agenda360bot, **cuando** alguien escribe `/soporteaqui`, **entonces** el bot responde con el
   identificador del grupo y la explicación de dónde ponerlo. Nada cambia hasta que el dueño lo pone en la
   configuración de producción, para que nadie convierta su propio grupo en el de soporte.
2. **Dado** que no hay grupo configurado, **cuando** un profesional escribe, **entonces** el bot le responde que el
   soporte por Telegram todavía no está disponible y que escriba desde el panel.
3. **Dado** un grupo que no es el de soporte, **entonces** el bot no reenvía nada ahí ni lee sus mensajes, salvo
   `/soporteaqui`.

---

### Casos límite

- **El profesional manda muchos mensajes seguidos:** todos llegan al grupo, pero la confirmación «📨» sale una sola
  vez cada 10 minutos. Más de 30 mensajes en una hora se frenan, y el bot le pide esperar un momento.
- **El profesional edita un mensaje ya enviado:** la edición no se reenvía. Se manda como mensaje nuevo.
- **Un comando que no existe** (por ejemplo `/ayuda`) recibe la lista de comandos, que ahora incluye `/soporte`. No
  va al soporte.
- **Al equipo le responde alguien de fuera del grupo:** no puede, porque sólo cuentan las respuestas dentro del grupo
  de soporte.
- **Un mensaje viejo:** después de 30 días se borra el vínculo entre el mensaje del grupo y el profesional. Si el
  equipo responde a un mensaje más viejo, el bot avisa en el grupo que ya no puede entregarlo.
- **El profesional manda datos de un paciente:** el bot ya le pidió no hacerlo. El mensaje no se guarda en
  Agenda360, pero queda en Telegram.
- **Telegram falla al reenviar:** el bot le dice al profesional que no se pudo enviar y que lo intente de nuevo.

## Requisitos *(obligatorio)*

### Del profesional al equipo

- **RF-001**: Un profesional conectado (spec 062) DEBE poder escribirle al soporte desde el chat del bot, con texto,
  fotos, capturas o archivos.
- **RF-002**: `/soporte` DEBE explicar cómo escribir, que la respuesta llega al mismo chat y que no se envíen datos
  clínicos. DEBE estar en la lista de comandos del bot.
- **RF-003**: Lo que no es un comando DEBE llegar al grupo de soporte. Primero va una línea con el nombre del
  profesional y su negocio, o sus negocios si está conectado a varios, y debajo el mensaje tal cual.
- **RF-004**: El profesional DEBE recibir «📨 Le llegó al equipo de Agenda360. Te respondemos aquí mismo» como mucho
  una vez cada 10 minutos.
- **RF-005**: Más de 30 mensajes de un profesional en una hora NO DEBEN llegar al grupo. El bot le pide esperar.
- **RF-006**: Quien no está conectado NO DEBE poder escribirle al soporte por el bot.

### Del equipo al profesional

- **RF-007**: Una respuesta en el grupo de soporte a un mensaje de un profesional, o a su línea con el nombre, DEBE
  llegarle a ese profesional por el bot, firmada «💬 Soporte de Agenda360», sin el nombre de quien respondió.
- **RF-008**: Las respuestas con foto, captura o archivo DEBEN llegar igual.
- **RF-009**: El bot DEBE marcar con 👍 la respuesta entregada y avisar en el grupo cuando no se pudo entregar
  (bloqueado, desconectado o mensaje de más de 30 días).
- **RF-010**: Los mensajes del grupo que no responden a un profesional NO DEBEN salir del grupo.

### El grupo de soporte

- **RF-011**: El grupo de soporte DEBE elegirlo el dueño en la configuración de producción. Sin esa configuración, el
  bot DEBE decirle al profesional que el soporte por Telegram no está disponible.
- **RF-012**: `/soporteaqui` en un grupo DEBE responder sólo con el identificador del grupo y cómo usarlo. NO DEBE
  cambiar la configuración.
- **RF-013**: El bot NO DEBE leer ni reenviar nada de otros grupos, salvo responder a `/soporteaqui`.

### Privacidad, seguridad y costos

- **RF-014**: Agenda360 NO DEBE guardar el texto ni los archivos de los mensajes de soporte. Sólo guarda qué mensaje
  del grupo es de qué profesional, para poder responderle, y lo borra a los 30 días.
- **RF-015**: Los registros NO DEBEN llevar el texto, ni el nombre del profesional junto al chat. Sólo los tipos y los
  identificadores.
- **RF-016**: La página de privacidad DEBE decir que el soporte por Telegram pasa por los servidores de Telegram y
  que no se envíen datos clínicos.
- **RF-017**: La función NO DEBE tener costo ni servidor nuevo: usa el mismo bot y la misma entrada de mensajes de la
  spec 062.
- **RF-018**: El soporte NO DEBE cambiar cómo funcionan los avisos, los comandos ni nada del sistema (pedido del
  dueño): sólo agrega el camino del texto libre al grupo.

### Entidades clave

- **Mensaje de soporte reenviado:** guarda qué mensaje del grupo de soporte corresponde a qué chat de profesional, y
  de qué ficha y negocio, con su fecha. No guarda el contenido. Se borra a los 30 días.

## Criterios de éxito *(obligatorio)*

- **CE-001**: Un mensaje del profesional aparece en el grupo de soporte en menos de 5 segundos.
- **CE-002**: La respuesta del equipo le llega al profesional en menos de 5 segundos.
- **CE-003**: El 100 % de las respuestas con «Responder» a un mensaje de los últimos 30 días llega al profesional
  correcto, o el grupo recibe el aviso de por qué no.
- **CE-004**: 0 mensajes de soporte con su texto o sus archivos guardados en la base de Agenda360.
- **CE-005**: 0 mensajes de grupos ajenos reenviados, y 0 mensajes de personas sin conexión que lleguen al soporte.
- **CE-006**: Todas las pruebas que ya existen siguen pasando sin cambios: el soporte no altera los avisos de la spec
  062.

## Supuestos

- **El soporte es el equipo de Agenda360** (el dueño y quien él agregue al grupo), no el negocio del profesional.
- **El dueño crea el grupo** y lo configura una vez, con los pasos de publicación.
- **Un solo grupo de soporte** para todos los negocios.
- **El texto libre va al soporte.** Antes, a un texto que no era comando el bot le respondía con la lista de comandos.
  Ahora esa lista sale sólo ante un comando desconocido.
- **Sin horario de atención:** el bot no promete un tiempo de respuesta.
- **Fuera de alcance:**
  - responder desde el panel del super admin;
  - un historial de conversaciones en Agenda360;
  - que escriban el propietario o recepción sin ser un profesional conectado;
  - el paciente;
  - respuestas automáticas.
