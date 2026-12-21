# Cómo comprobarlo: Rediseño de «Cobros» del super admin

Todo en local y con datos inventados. Nunca contra Vercel, Lambda ni la base de producción. Los puertos 4000, 5173 y 3000
son los del dueño del producto: los servidores de prueba usan otros y se detienen por su PID.

## 1. Comprobaciones del código

| Dónde | Qué | Se espera |
|---|---|---|
| agenda-backend | `npm run typecheck`, `npm run check:modules` | Sin errores |
| agenda-backend | `npm test -- billing admin-pending` y luego `npm test` | Todas las suites |
| agenda-front | `npm run build`, `npm run lint` | Sin errores |
| agenda-front | Todas las `check:*`, con `check:billing-board` | Todas con ✓ |

## 2. Preparar el recorrido

1. Una base PostgreSQL 16 desechable con la demo y la API en un puerto libre, sin cargar el `.env`.
2. Diez cobros de ejemplo: dos en revisión (uno con descuento y otro rechazado antes), uno atrasado de este mes, uno
   atrasado del mes pasado, uno en plazo, uno rechazado, tres pagados (uno del mes pasado confirmado en éste, uno sin
   comprobante) y uno anulado.
3. Comprobantes de verdad en el almacenamiento local: una foto vertical, una horizontal y un PDF.
4. El build del front servido en local contra esa API. Entrar como el super admin de la demo.

## 3. Recorrido

| Historia | Cómo | Se espera |
|---|---|---|
| 1. Cifras | Abrir Cobros y comparar con la suma en la base | Iguales al centavo; el menú, «Por revisar» + «Atrasado» |
| 1. Filtrar | Tocar cada cifra dos veces | Filtra y vuelve, sin otra petición; cambia `?estado=` |
| 2. Lista | Mirar cada grupo y sus «Opciones» | El orden de la spec; el atraso del mes pasado, presente; los anulados, al pie |
| 3. Confirmar | «Revisar» y «Confirmar pago» | 2 toques; queda en «Cobrado», el email en cola y la entrada en la actividad |
| 3. Rechazar | Tocar un motivo, editarlo, volver, entrar y enviar | Nada sale hasta «Rechazar y avisar»; el motivo llega igual |
| 3. Comprobantes | Foto, PDF, foto que falla y uno borrado | Se ve, o lo dice y ofrece abrirlo |
| 3. Dos a la vez | Confirmar en una pestaña y luego en otra | La segunda avisa y se actualiza |
| 4. Mes | Elegir el mes pasado, recargar y volver atrás | Sólo lo suyo; la dirección lo recuerda |
| 4. Enlaces de hoy | `?estado=atrasados` y `?estado=rechazados` | Abren «Atrasado» y «Por pagar» |
| 5. Celular | Todo lo anterior a 390 px en WebKit, en oscuro | Nada se corta; los botones del panel, siempre a la vista |
| Accesible | Sólo con el teclado; `check:contrast` | Se llega a todo; el foco vuelve a su fila |

## 4. Medidas

- **CE-001:** cobros enteros a la vista a 1440 × 900 (hoy, 3).
- **CE-003:** a 390 × 844, dónde empieza el primer cobro (hoy, 372 px) y que la página no sea más ancha que la pantalla.
- **La analítica:** las mismas capturas antes y después de sacar la franja.

Las capturas quedan fuera del repositorio.
