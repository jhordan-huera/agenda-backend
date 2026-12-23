# Especificación: la ficha de cada cuenta en /admin → Usuarios

**Carpeta**: `specs/072-ficha-de-cuenta` (rama de trabajo: `dev`) · **Creada**: 2026-12-22

**Estado**: Aprobada por el dueño del producto (2026-12-22); implementada en dev, sin publicar

**Repos**:
- **agenda-backend:** una ruta nueva que devuelve los datos de una cuenta. Sin migración.
- **agenda-front:** la ventana «Ficha de la cuenta» en /admin → Usuarios.
- **La beta:** no lo lleva.

**Depende de**: la lista de usuarios del super admin (spec 007) y la actividad (spec 049), publicadas. No cambia quién
puede cambiar la contraseña o desactivar una cuenta.

## Pedido

El dueño del producto, el 2026-12-22, con una captura de /admin → Usuarios:

> como hago para ver los datos de los usuarios solopuedo ver hasta ahi pero deberia abrirse un modal o algo para poder
> ver ayudame por favor

Se le propuso una ficha en un panel lateral. Pidió que fuera una ventana en el centro:

> si pon ese tipo panel pero en ves de panel sea tipo modal en la mintalla de la pantalla difuminado

**Cómo es hoy:**
- la tarjeta corta el nombre y el email («un.correo.largo@ejemplo.com» no se lee entero);
- no se ve el teléfono;
- el menú «…» sólo tiene «Cambiar contraseña» y «Desactivar acceso»;
- de los super admins no hay menú;
- no se sabe cuándo entró por última vez, si tiene la verificación en dos pasos ni qué hizo.

## Escenarios de uso y pruebas *(obligatorio)*

### Historia 1 - Ver los datos completos de una cuenta (Prioridad: P1)

**Por qué esta prioridad:** es lo que pidió.

**Prueba independiente:** en /admin → Usuarios, tocar la tarjeta de una cuenta abre una ventana en el centro, con el
fondo difuminado, que muestra su nombre, email y teléfono completos y sus negocios.

**Escenarios de aceptación:**

1. **Dado** la lista en tarjetas, **cuando** el super admin toca una tarjeta (o su nombre), **entonces** se abre la
   ficha de esa cuenta en una ventana centrada con el fondo difuminado.
2. **Dado** la lista en «Lista», **cuando** toca una fila, **entonces** se abre la misma ficha.
3. **Dado** el menú «…» de una cuenta, **cuando** elige «Ver ficha», **entonces** se abre la ficha.
4. **Dada** la ficha, **entonces** muestra la foto, el nombre, el email y el teléfono completos (o «Sin teléfono»),
   si está activa o desactivada, si es super admin, la fecha de alta y cada negocio con su rol, con enlace a su ficha.
5. **Dado** el email o el teléfono, **cuando** toca «Copiar», **entonces** queda copiado y lo confirma.
6. **Dada** la ficha abierta, **cuando** toca fuera, la «X» o Escape, **entonces** se cierra.

### Historia 2 - Saber cómo usa su cuenta (Prioridad: P1)

**Por qué esta prioridad:** es lo que el soporte necesita cuando alguien dice «no puedo entrar».

**Prueba independiente:** la ficha de una cuenta que entró hoy dice «Último acceso» con la fecha y hora, sus sesiones
abiertas, si tiene la verificación en dos pasos y sus últimas acciones.

**Escenarios de aceptación:**

1. **Dada** una cuenta que inició sesión, **entonces** la ficha muestra su último acceso; si nunca entró, «Nunca».
2. **Entonces** muestra cuántas sesiones tiene abiertas (las que no vencieron).
3. **Entonces** dice si activó la verificación en dos pasos.
4. **Dada** una cuenta con una contraseña temporal sin cambiar, **entonces** lo avisa.
5. **Entonces** muestra sus 5 acciones más recientes (sin los inicios de sesión ni la historia clínica), cada una con
   su fecha y su negocio; si no tiene, «Sin actividad».

### Historia 3 - Actuar desde la ficha (Prioridad: P2)

**Prueba independiente:** desde la ficha de una cuenta que no es super admin se puede cambiar la contraseña y
desactivar o reactivar el acceso, con las mismas confirmaciones de hoy.

**Escenarios de aceptación:**

1. **Dada** la ficha de una cuenta que no es super admin, **entonces** abajo están «Cambiar contraseña» y
   «Desactivar acceso» (o «Reactivar acceso»), que abren las mismas confirmaciones del menú «…».
2. **Dada** la ficha de un super admin, **entonces** no hay botones (se gestionan en Configuración, como hoy).
3. **Cuando** se desactiva o reactiva desde la ficha, **entonces** la ficha y la lista se actualizan.

### Casos límite

- Una cuenta sin negocio: «Sin negocio».
- Una cuenta que se borró mientras la ficha estaba abierta: «No se encontró la cuenta».
- Mientras carga: los datos que ya da la lista (nombre, email, negocios) se ven enseguida y lo demás con esqueletos.
- En el celular: la ventana ocupa casi todo el ancho y se desplaza si no cabe.

## Requisitos *(obligatorio)*

- **RF-001**: Sólo el super admin puede pedir la ficha de una cuenta (403 a los demás; 404 si no existe).
- **RF-002**: La ficha trae: la cuenta, sus negocios con el rol, último acceso, sesiones abiertas, verificación en
  dos pasos, si debe cambiar la contraseña y sus 5 acciones más recientes.
- **RF-003**: Las acciones no incluyen inicios de sesión ni eventos de la historia clínica (spec 025).
- **RF-004**: Ver la ficha es una consulta: no va a la actividad (constitución, «auditar todo» sólo lo que cambia datos).
- **RF-005**: La ficha es una ventana centrada con el fondo difuminado, no un panel lateral.
- **RF-006**: Los botones de la ficha siguen las reglas de hoy: nada en las cuentas de super admin.

### Entidades clave

- **Ficha de la cuenta** (`AdminUserDetail`): la cuenta (`User`), sus negocios, `lastSignInAt`, `openSessions`,
  `twoFactorEnabled`, `passwordChangeRequired` y `recentActivity` (hasta 5 entradas de la actividad).

## Criterios de éxito *(obligatorio)*

- **CE-001**: Desde la lista se llega a los datos completos de cualquier cuenta con un toque.
- **CE-002**: El email y el teléfono completos se leen y se copian sin abrir otra página.
- **CE-003**: El soporte sabe en la misma ventana si la cuenta entra, desde cuándo no entra y qué hizo último.

## Fuera de alcance

- Editar el nombre, el email o el teléfono de la cuenta desde la ficha.
- Filtrar la página «Actividad» por persona.
- El teléfono obligatorio (pedido aparte, spec 073).

## Supuestos

- «Último acceso» es el mismo cálculo que ya usa el equipo de la plataforma: el inicio de sesión más reciente o el
  último uso de una sesión abierta.
