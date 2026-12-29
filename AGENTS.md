# Instrucciones para continuar Mesa

## Leer primero

1. `docs/CONTEXTO_PARA_CODEX.md`: resumen del proyecto, decisiones del usuario, cambios realizados, pendientes y límites de lo verificado.
2. `docs/CONTINUAR_EN_NOTEBOOK.md`: instalación, flujo entre computadoras y traslado privado de datos.
3. `README.md`: comandos, perfiles demo y circuito completo.
4. `docs/ARQUITECTURA.md`: arquitectura actual y propuesta de alojamiento; distinguir lo implementado de lo planificado.

El usuario es Fran y conversa en español rioplatense. Quiere desarrollar y vender un software de pedidos a varios cafés, avanzando por etapas. La app se llama Mesa y este repositorio es `franbujaldon/Software_cofee`.

## Base técnica actual

- Angular 21 standalone y TypeScript; servidor Express 5; SQLite integrada en Node 24.
- Node admitido por `package.json`: rama 24, versión 24.15 o posterior. No asumir compatibilidad con otras ramas.
- `npm ci` instala dependencias desde `package-lock.json`.
- Copiar `.env.example` a `.env` solo si falta. No sobrescribir configuraciones existentes.
- `npm run dev`: PC y teléfono en la red local; detecta la IP física e ignora interfaces virtuales para la selección automática.
- `npm run dev:local`: solo PC. `npm run dev:lan` es un alias del inicio en red.
- `npm run verify`: tipos del servidor, pruebas y build de Angular con plantillas estrictas.
- La base local está en `data/mesa-cafe.sqlite`; no es parte de Git. `npm run backup` genera y verifica una copia consistente.

## Decisiones que deben preservarse

- Tres vistas: cliente sin registro, central del personal y proveedor. El cliente abre `/m/<token>` por QR/NFC y no elige el número de mesa.
- El servidor resuelve café y mesa desde el token aleatorio. Las operaciones privadas se limitan al café de la sesión; dos negocios pueden tener una Mesa 4 aislada.
- Cada variedad es una alternativa completa del producto. **Todas las variedades de un producto tienen el mismo precio.** No reintroducir adicionales por ingrediente ni `priceDelta` como funcionalidad vigente.
- Ejemplo demo: Licuado de Banana, Frutilla y durazno, o Mango; todos a $4.200. Las variedades tienen disponibilidad y stock independientes opcionales.
- El cliente puede editar cantidad y notas por línea en «Ver mi pedido» antes de enviarlo. Mantener líneas separadas con notas/variedades distintas.
- Si un envío está pendiente o en curso, congelar su contenido y reutilizar su clave al reintentar. No regenerar claves ante una respuesta perdida.
- Calcular precios en el servidor y guardar snapshots de nombre, variedad, nota, precio y moneda. No recalcular cuentas históricas al cambiar la carta.
- Descontar stock una sola vez al aceptar, sumando todas las líneas dentro de una transacción. Conservar la protección de última unidad y el rollback completo.
- Licencia vencida o suspendida: bloquear pedidos nuevos, permitir cerrar cuentas, consultar y exportar. Las fechas son del servidor.
- Soporte del proveedor: autorización revocable del café por una hora, solo diagnóstico técnico, con auditoría.

## Forma de trabajar

- Respetar y conservar las cargas manuales del usuario. No borrar/recrear `data/` para resolver problemas de acceso, stock o licencias.
- Hacer un respaldo consistente antes de cambiar datos o migraciones de una base existente. No copiar solo el `.sqlite` mientras hay escrituras/WAL.
- Mantener las migraciones compatibles. Esquema actual: `PRAGMA user_version=2`; la migración elimina adicionales y preserva los snapshots anteriores.
- No subir `.env`, bases, WAL/SHM, respaldos, sesiones, contraseñas reales ni tokens de mesas existentes. Las credenciales demo del seed son públicas y exclusivas de demostración.
- La IP de una PC anterior no es una constante del producto. El teléfono debe usar la IP física actual, nunca `localhost`, y estar en la misma red.
- El usuario pidió poder abrir y probar por sí mismo: no abrir navegadores o instalar herramientas por iniciativa propia cuando solo solicita instrucciones.
- Informar qué se verificó realmente: respuesta HTTP desde la PC no demuestra acceso desde un teléfono ni lectura física NFC.
- No presentar Supabase, un dominio HTTPS, pagos automáticos o un despliegue comercial como si ya existieran: son pendientes.
- Cambios de UI deben mantener el diseño existente, accesibilidad, controles para celular y español de la app.
- No hacer ampliaciones funcionales ajenas al pedido actual. Ejecutar verificaciones apropiadas al cambio.
- Al terminar cambios relevantes, actualizar `docs/CONTEXTO_PARA_CODEX.md` y el README si cambian comandos o comportamiento.

## Antes de publicar para un local

Seguir la validación y los pendientes de la documentación. Esta entrega es un prototipo funcional local, con preparación opcional de despliegue, y aún no tiene validación comercial alojada.
