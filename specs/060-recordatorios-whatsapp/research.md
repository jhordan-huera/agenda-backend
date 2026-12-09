# Investigación: Recordatorios de cita por WhatsApp

**Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Fecha**: 2026-12-09

## 1. Evolution API: lo comprobado en su código

Se leyó el código de la etiqueta 2.3.8 en GitHub (`EvolutionAPI/evolution-api`). El sitio de la documentación
(doc.evolution-api.com) da 404.

| Para qué | Cómo |
|---|---|
| Autenticación | Cabecera `apikey`. Vale la clave global (`AUTHENTICATION_API_KEY`) y, en las rutas con `:instanceName`, el token de la instancia. Sin la variable, la clave global es una fija conocida: hay que ponerla siempre |
| Enviar un texto | `POST /message/sendText/{instancia}` con `{ number, text, delay? , linkPreview? }`; responde 201 |
| Número sin WhatsApp | `sendText` lanza un `BadRequestException` con `exists: false`. El cuerpo exacto del error no se confirmó: el cliente trata como «sin WhatsApp» un 400 que diga `exists` en falso, y cualquier otro 4xx o 5xx como error del servidor |
| Comprobar números | `POST /chat/whatsappNumbers/{instancia}` con `{ numbers: [...] }` → `[{ jid, exists, number }]` (200). No hace falta: `sendText` ya lo comprueba |
| Estado de la conexión | `GET /instance/connectionState/{instancia}` → `{ instance: { instanceName, state } }`, con `state` igual a `open`, `connecting` o `close` |
| El número conectado | `GET /instance/fetchInstances?instanceName=…` → filas con `ownerJid` (`593…@s.whatsapp.net`), `connectionStatus` y `profileName`. Con el token de la instancia sólo funciona si `DATABASE_SAVE_DATA_INSTANCE=true`, y entonces devuelve sólo esa instancia |
| Crear la instancia | `POST /instance/create`, sólo con la clave global. Acepta `webhook` (con `url`, `headers`, `events`, `byEvents` y `base64`) y los ajustes. Devuelve `hash`, el token de la instancia |
| Ajustes | `POST /settings/set/{instancia}`: `rejectCall`, `msgCall`, `groupsIgnore`, `alwaysOnline`, `readMessages`, `readStatus` y `syncFullHistory` (los mismos nombres valen en `/instance/create`) |
| Webhook global | Sólo `WEBHOOK_GLOBAL_URL`, `ENABLED` y `WEBHOOK_BY_EVENTS`, **sin cabeceras propias**. Las cabeceras sólo existen en el webhook de la instancia |
| Mensaje que llega (`messages.upsert`) | `data.key.remoteJid`, `data.key.fromMe`, `data.key.id`, `data.pushName` y `data.message.conversation` o `data.message.extendedTextMessage.text`. Si `remoteJid` es un `@lid` y existe `remoteJidAlt`, Evolution lo cambia por el número antes de enviarlo. Con `groupsIgnore`, los grupos no llegan |

**Sin confirmar** (se comprueba al instalar, en el paso de prueba de la guía):
- el envoltorio exacto del evento (`{ event, instance, data, … }`);
- el nombre literal del evento (`messages.upsert`);
- que `/instance/create` acepte `webhook.headers`.

Si las cabeceras no llegan, el plan B es poner el secreto en el camino del webhook
(`/api/whatsapp/webhook/<secreto>`). La API lo compara igual, sin escribir nunca el camino en el registro.

**Versión:** la imagen se fija en la 2.3.8. La 2.4.0-rc exige activar una licencia: sin ella responde 503
`LICENSE_REQUIRED`. La etiqueta exacta en Docker Hub (`evoapicloud/evolution-api`) se confirma al escribir el
`docker-compose.yml`.

## 2. Dónde vive el servidor de WhatsApp

Evolution mantiene una conexión abierta con WhatsApp todo el día, así que necesita una máquina encendida siempre.

| Opción | Costo | ¿Sirve? |
|---|---|---|
| **Oracle Cloud, Always Free (Ampere A1)** | $0 sin plazo: hasta 2 OCPU y 12 GB entre todas las A1, 200 GB de disco | **Sí, la elegida.** Oracle recupera las A1 que pasan 7 días con el p95 de la CPU, de la red **y** de la memoria por debajo del 20 %. Con 1 OCPU y 3 GB, Evolution, PostgreSQL y Redis usan cerca de 1 GB (más del 30 %), así que la memoria no baja del 20 % |
| Oracle, AMD E2.1.Micro (1 GB) | $0 | Ajustada: 1 GB para los tres servicios. Además, en las que no son A1, Oracle sólo mira la CPU y la red, que en este servidor están casi en cero: Oracle la recuperaría |
| AWS Amplify | Plan Basic de $0 con **5 vCPU-hora al mes** (leído el 2026-12-09) | No. Sólo sirve sitios y funciones que corren por cada petición; un proceso encendido todo el mes usa unas 730 vCPU-hora |
| AWS EC2 / Lightsail | La prueba gratis de t4g.small (750 h al mes) **termina el 2026-12-31**. El plan gratis de las cuentas nuevas son créditos de 100 + 100 USD por 6 meses y después la cuenta se suspende | No. Pasado ese plazo, gasta créditos y después cobra, y el dueño no quiere gastar de AWS |
| Lambda o Vercel | — | No. Se apagan entre petición y petición |
| El computador del dueño | $0 | No. No está encendido las 24 horas |
| Un VPS de pago (Hetzner, DigitalOcean…) | Unos USD 4–6 al mes | Sólo si Oracle no da capacidad o recupera la máquina. Se anota como alternativa en la guía |

**Región:** las máquinas gratis sólo existen en la región de origen, que se elige al registrarse y no se cambia. Las
A1 a veces dan «Out of capacity»: la guía dice que se reintente más tarde o con otro dominio de disponibilidad.

## 3. Quién envía los mensajes

- **El cron de GitHub (elegido):** ya pasa cada 10 minutos, ya calcula los recordatorios y es gratis (el
  repositorio es público). Hoy tarda unos 26 s (mediana de las últimas 40 pasadas; máximo 46 s), así que le
  sobra tiempo para esperar 15–25 s entre WhatsApp. Cumple el RF-022.
- La API: no. Esperar entre mensajes gastaría tiempo de Lambda o de Vercel.
- Evolution con su propio programador: no. La lógica de los recordatorios (ventana, silencio, confirmaciones,
  versión de la cita) ya está en el backend.

## 4. La entrada de mensajes (la baja y la respuesta automática)

- Evolution llama a la API (Lambda) con cada mensaje que llega. Son pocas llamadas al día, cada una de unos
  100 ms: entran de sobra en el millón de peticiones gratis al mes de Lambda. Así la baja se confirma en segundos
  (CE-003). Si se esperara al cron, tardaría hasta 10 minutos.
- La ruta va **antes** de `requireAjaxHeader` en `src/app.ts`, como `/files`, porque Evolution no manda la
  cabecera del navegador. No necesita sesión. Al no traer la cookie de sesión, el cuerpo queda limitado a 100 kB.
- **El secreto:** la cabecera `x-webhook-secret`, comparada con `timingSafeEqual`. Va en el webhook de la
  instancia, porque el global no admite cabeceras. Sin el secreto o con uno malo, la API responde 401 sin leer
  nada más.
- La API responde 200 aunque ignore el mensaje (grupos, `fromMe`, estados, tipos sin texto), para que Evolution no
  reintente.

## 5. Las claves

- **En el servidor:** la clave global (`AUTHENTICATION_API_KEY`, al azar, de 40 caracteres o más). Sólo la usa el
  dueño para crear la instancia y para entrar a `/manager`. No sale del servidor ni de su gestor de contraseñas.
- **En GitHub y en Lambda:** el **token de la instancia** (`hash`) como `EVOLUTION_API_KEY`. Sólo sirve para esa
  instancia: si se filtra, no permite crear ni borrar instancias.
- `WHATSAPP_WEBHOOK_SECRET`: otro valor al azar, en el webhook de la instancia y en Lambda. En GitHub no hace falta.

## 6. HTTPS

Se usa Caddy delante de Evolution, porque saca y renueva el certificado solo. Hay dos opciones:
- un subdominio propio (`wa.<dominio>`) con un registro A a la IP de Oracle (recomendado);
- `<ip-con-guiones>.sslip.io`, si no se quiere tocar el DNS.

Evolution no publica su puerto: sólo Caddy escucha en el 80 y el 443.

## 7. Topes para no parecer envíos masivos

- **Espera entre mensajes:** de 15 a 25 s al azar, y `delay` de 1,2 s en `sendText` (se ve «escribiendo…»).
- **Por pasada:** 12 como mucho, unos 5 minutos en el peor caso. El trabajo del cron tiene un tope de 10 minutos y
  los emails pueden usar 6, así que el WhatsApp se detiene a los 8 minutos de empezada la pasada. Lo que no alcanza
  sale en la pasada siguiente si sigue en plazo.
- **Por día:** 150 recordatorios para toda la plataforma (día de Ecuador). Las confirmaciones de la baja no
  cuentan.
- **Respuestas automáticas:** 1 por teléfono y día, y 50 al día en total. Así se evita un bucle con el
  contestador automático de otro número.
- Los tres topes se pueden cambiar con variables (`WHATSAPP_PER_RUN`, `WHATSAPP_DAILY_LIMIT`), sin tocar el código.

## 8. El consentimiento

- **Va por ficha**, porque cada negocio tiene la suya. «BAJA» lo quita de todas las fichas con ese teléfono, en
  cualquier negocio: el paciente le habla a un solo número.
- **En la reserva sólo vale para el teléfono de la ficha.** Si la reserva cae en una ficha que ya existía y el
  teléfono escrito es otro, la casilla no se guarda. Hoy la reserva no cambia el teléfono de una ficha (spec 050),
  así que el WhatsApp iría a un número que el paciente no escribió.
- **Comparar teléfonos:** con `comparablePhone` (`public-booking-service.ts`), que ya entiende «099…», «+593 99…»
  y «593…». El remitente llega de Evolution como `593…@s.whatsapp.net`.
- **Palabras de la baja:** el mensaje entero, sin tildes, mayúsculas ni signos, tiene que ser `baja`, `stop`,
  `salir` o `no`. «No puedo ir» no es una baja: recibe la respuesta automática con el contacto del negocio.

## 9. El texto del recordatorio

Ejemplo (sin servicio, notas, precio ni datos clínicos, RF-003):

```
Hola Ana, te recordamos tu cita en Consultorio Ejemplo mañana, jueves 10 de diciembre, a las 10:30, con Dra. Pérez.
Es virtual: el enlace para entrar está en «Tu cita».
Tu cita: https://…/cita/…
Este número sólo envía recordatorios. Para no recibirlos más, responde BAJA.
```

- **A domicilio:** «Es a domicilio».
- **Sin profesional:** se omite «con …».
- **Dos pacientes con el mismo teléfono:** «Hola Ana y Carlos», con el enlace a «Tu cita» del primero.
