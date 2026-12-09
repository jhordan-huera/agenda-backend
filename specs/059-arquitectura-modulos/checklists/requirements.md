# Lista de calidad de la especificación: La arquitectura por módulos

**Para qué**: comprobar que la spec está completa y clara antes del plan
**Creada**: 2026-12-09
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

- Sin preguntas abiertas. El dueño aprobó el 2026-12-09 («has el pedido que te hago») la propuesta:
  - módulos con puerta pública y una regla de límites en GitHub;
  - por fases, sin cambiar lo que hace la app;
  - empezar por el backend.
- **Sobre los detalles técnicos:** esta spec es sobre la estructura del código, así que nombra lo mínimo para que se
  pueda probar (las rutas de la API, GitHub, Lambda y Vercel, los módulos del front). No dice cómo se hace: qué
  módulos exactos, qué archivos van a cada uno ni cómo es la comprobación. Eso va en el plan.
- Lo que se decidió sin preguntar, por ser lo razonable, va en la spec:
  - el tope de 800 líneas por archivo de lógica, con las excepciones nombradas en el mapa;
  - las tres fases (backend en dos partes y después el front);
  - la comprobación sólo informa hasta terminar cada repo y después es obligatoria;
  - las pruebas pueden usar lo interno de su propio módulo;
  - los nombres de carpetas siguen en inglés y los comentarios en español;
  - no se empiezan funciones nuevas mientras dura una fase.
- Cifras de hoy (revisadas el 2026-12-09): 69 servicios en una carpeta del backend; 8 archivos de lógica de más de
  800 líneas en el backend y 2 en el front; 31 módulos en el front; 83 suites y 17 comprobaciones.
