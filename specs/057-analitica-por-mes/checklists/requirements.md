# Lista de calidad de la especificación: La analítica del super admin por mes, con gráficas

**Para qué**: comprobar que la spec está completa y clara antes del plan
**Creada**: 2026-12-07
**Spec**: [spec.md](../spec.md)

## Calidad del contenido

- [x] Sin detalles de implementación (lenguajes, frameworks, APIs)
- [x] Centrada en el valor para el negocio
- [x] Escrita para el dueño del producto, no para programadores
- [x] Todas las secciones obligatorias completas

## Requisitos completos

- [x] No quedan preguntas abiertas
- [x] Los requisitos se pueden probar y no son ambiguos
- [x] Los criterios de éxito se pueden medir
- [x] Los criterios de éxito no dependen de la tecnología
- [x] Todos los escenarios de aceptación están definidos
- [x] Los casos límite están identificados
- [x] El alcance está acotado
- [x] Las dependencias y los supuestos están identificados

## Lista para el plan

- [x] Cada requisito tiene criterios de aceptación claros
- [x] Los escenarios cubren los flujos principales
- [x] La función cumple los resultados medibles de los criterios de éxito
- [x] No se cuelan detalles de implementación en la spec

## Notas

- Sin preguntas abiertas: el dueño aprobó la idea el 2026-12-07 («si apruebo, haz la spec»), con el selector «Mes»,
  la pestaña «Mes a mes» y las gráficas en las pestañas y en la hoja de cada negocio.
- Lo que se decidió sin preguntar, por ser lo razonable, va en la spec:
  - el mes en curso se compara con los mismos días del mes anterior, como «Crecimiento del mes» del Inicio;
  - «Salud y ventas» es siempre de hoy: con un mes elegido, avisa y muestra los últimos 30 días;
  - «Mes a mes» cuenta los «negocios con citas en el mes», no los negocios activos de cada mes. Por la regla de
    los suspendidos (2026-11-10), un negocio suspendido sale de todos los meses, y no hay forma de saber hacia atrás
    cuáles estaban activos;
  - los ingresos de la plataforma se suman en dólares, la moneda con la que se crean los negocios;
  - cada pastel lleva como mucho 5 partes más «Otros».
- Lo que dice el código sobre cuánto tiempo se guardan los datos:
  - las lecturas de la campana se borran a los 30 días (`NOTICE_DAYS = 30`; los avisos se borran y sus lecturas
    con ellos);
  - la actividad se borra a los 5 meses (`purge_audit_logs`, migración 026). Las sesiones, a los 90 días; la
    historia clínica, a los 5 años;
  - las filas de `notifications` no se borran, sólo su contenido cada lunes. Por eso los recordatorios y la tasa de
    confirmación están completos en todos los meses.
- Al revisar salió que rehacer el mes anterior cada mañana haría bajar la campana a medida que se borran sus
  lecturas. La spec pide que esas cifras no bajen al volver a preparar un mes (RF-009 y casos límite).
- La regla de «nuevo» en el crecimiento se alineó con el código (`growth` en analytics-service.ts): un negocio creado
  dentro del periodo, o sin citas en el periodo con que se compara.
- Se nombran la migración 062, la letra y las comprobaciones porque son decisiones del dueño y reglas que ya
  existen: la migración va como paso aparte al publicar, como en la spec 054.
- Al hacer el plan (2026-12-07), el comando para los meses pasados (RF-011) pasó a ser automático: el cron corre en
  GitHub y desde este equipo la base de producción sólo se lee.
- Para el plan:
  - la importación de pacientes y los avisos en el celular ya hoy no dependen del periodo, sino de lo guardado hasta
    ahora. En un mes pasado se verán igual;
  - el selector y «Mes a mes» deben leer cifras ya preparadas, sin traer las fotos enteras de 12 meses.
