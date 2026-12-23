# Especificación: el teléfono obligatorio en las cuentas y los negocios

**Carpeta**: `specs/073-telefono-obligatorio` (rama de trabajo: `dev`) · **Creada**: 2026-12-22

**Estado**: Aprobada por el dueño del producto (2026-12-22); implementada en dev, sin publicar

**Repos**:
- **agenda-backend:** los formularios rechazan el teléfono vacío, la sesión dice qué teléfono falta y hay una ruta
  nueva para agregarlo. Sin migración.
- **agenda-front:** el campo en todos los formularios y la pantalla «Agrega tu teléfono».
- **La beta:** no lo lleva.

**Depende de**: la contraseña temporal (spec 054), cuya pantalla obligatoria sirve de modelo. No toca los teléfonos de
los pacientes, que ya tienen sus propias reglas.

## Pedido

El dueño del producto, el 2026-12-22:

> y hagamos que sea obligatorio e numero de telefono tanto para el negocio como para el propietario y usuarios

Se le ofrecieron dos caminos para las cuentas que ya existen sin teléfono: (A) una pantalla obligatoria al entrar o
(B) un aviso sin bloquear. Eligió la A:

> la pantalla obligatoria para agregar el teléfono y los quie no tienen ahorita cuando ingresen al sistema se les pida
> obligatoriamanete

**Cómo es hoy:**
- el registro no pide el teléfono;
- el super admin crea propietarios, miembros del equipo y otros super admins sin teléfono;
- en el perfil, el onboarding, los datos del negocio y el alta de un negocio, el teléfono dice «opcional»;
- WhatsApp del equipo (spec 071) y el soporte necesitan ese número.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Nadie entra al panel sin su teléfono (Prioridad: P1)

**Por qué esta prioridad:** es lo que pidió para las cuentas que ya existen.

**Prueba independiente:** una cuenta sin teléfono inicia sesión y sólo ve «Agrega tu teléfono». Al guardarlo, entra al
panel; la próxima vez entra directo.

**Escenarios de aceptación:**

1. **Dada** una cuenta sin teléfono (cualquier rol, también el super admin), **cuando** entra, **entonces** ve sólo
   la pantalla «Agrega tu teléfono», sin el menú ni otra salida que «Cerrar sesión».
2. **Dado** el propietario de un negocio sin teléfono, **entonces** la misma pantalla también le pide el teléfono del
   negocio. Si su cuenta ya tiene teléfono, sólo le pide el del negocio.
3. **Dados** los demás roles (administración, recepción, profesional), **entonces** sólo se les pide el suyo: el
   teléfono del negocio lo pone el propietario.
4. **Cuando** escribe un teléfono no válido o lo deja vacío, **entonces** lo marca y no avanza.
5. **Cuando** lo guarda, **entonces** entra al panel sin volver a iniciar sesión, y queda en la actividad.
6. **Dada** una cuenta con contraseña temporal (spec 054) y sin teléfono, **entonces** primero crea la contraseña y
   después agrega el teléfono.
7. **Dado** un super admin en modo soporte, **entonces** no se le pide el teléfono del negocio que está ayudando.

### Historia 2 - Las cuentas y los negocios nuevos nacen con teléfono (Prioridad: P1)

**Prueba independiente:** cada formulario que crea una cuenta o un negocio no se envía sin teléfono, y la API lo
rechaza también.

**Escenarios de aceptación:**

1. **Registro:** pide el teléfono junto al nombre y el email.
2. **Onboarding:** el teléfono del negocio es obligatorio.
3. **Super admin:**
   - el alta de un negocio pide su teléfono;
   - agregar el propietario, un miembro del equipo o un super admin pide el teléfono de esa persona;
   - si el propietario es una cuenta que ya existe sin teléfono, se le pone el que se escribió; si ya tenía uno, no
     se cambia.
4. **La API** rechaza cada uno de estos pedidos sin teléfono, con el mensaje «El teléfono es obligatorio».

### Historia 3 - No se puede borrar (Prioridad: P2)

**Escenarios de aceptación:**

1. **Dado** el perfil o los datos del negocio, **cuando** se borra el teléfono y se guarda, **entonces** no se guarda
   y lo marca como obligatorio. El campo ya no dice «opcional».

### Casos límite

- Un teléfono con espacios o guiones vale, como hoy: «099 123 4567», «02-234-5678», «+593 99 123 4567». Debe empezar
  con un número o con «+».
- Una cuenta sin negocio (registrada sin terminar el onboarding): se le pide sólo el suyo.
- El negocio suspendido: primero el teléfono y después el aviso de suspensión.
- Dos pestañas abiertas: al guardar en una, la otra lo toma al recargar la sesión.

## Requisitos *(obligatorio)*

- **RF-001**: El registro, el onboarding, el perfil, los datos del negocio y las altas del super admin (negocio,
  propietario, miembro y super admin) exigen el teléfono, en el formulario y en la API.
- **RF-002**: La sesión dice si falta el teléfono de la cuenta (`phoneRequired`) y, sólo al propietario, si falta el
  del negocio (`businessPhoneRequired`).
- **RF-003**: Con alguno de los dos, el panel del negocio, el de /admin y el onboarding muestran sólo «Agrega tu
  teléfono», después de la contraseña temporal y de la verificación en dos pasos del super admin.
- **RF-004**: Una ruta nueva guarda los teléfonos que faltan, de la propia cuenta y, si es el propietario, de su
  negocio. No pisa un teléfono que ya existe.
- **RF-005**: Agregar el teléfono va a la actividad: el de la cuenta como «Agregó su teléfono» y el del negocio como
  un cambio de los datos del negocio.
- **RF-006**: El modo soporte no pide el teléfono del negocio que se ayuda.
- **RF-007**: No cambian los teléfonos de los pacientes ni la página de reservas.

### Entidades clave

- **Sesión:** dos marcas nuevas, `phoneRequired` y `businessPhoneRequired`.
- **Usuario y negocio:** la columna `phone` de siempre; vacía es «falta».

## Criterios de éxito *(obligatorio)*

- **CE-001**: Ninguna cuenta ni negocio nuevo queda sin teléfono.
- **CE-002**: Cada cuenta que entra sin teléfono lo agrega antes de usar el panel, en una sola pantalla.
- **CE-003**: Quien ya tiene sus teléfonos no ve ningún paso de más.

## Fuera de alcance

- Verificar el teléfono con un código por SMS o WhatsApp.
- Pedir el teléfono a quien no inicia sesión: la API no bloquea las demás rutas (la pantalla está en el panel).
- El teléfono de cada agenda (profesional sin cuenta).

## Supuestos

- Sólo el propietario edita los datos del negocio (`business.manage`), así que sólo a él se le pide ese teléfono.
- Se guarda como se escribe, igual que hoy en el perfil y el negocio.
