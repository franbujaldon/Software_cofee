# Mesa: contexto completo para continuar el proyecto

Este documento resume las decisiones y el trabajo de la conversación original para continuar desde otra computadora. El código, las pruebas y este documento deben leerse juntos. No es un registro de todos los mensajes ni contiene bases, claves privadas o sesiones de la PC anterior.

## Objetivo del producto

Fran quiere construir y vender un único software a varios cafés, empezar con un circuito usable de punta a punta y mejorarlo por etapas. Tiene experiencia con Angular. El nombre de la aplicación que se eligió para esta base es **Mesa**; el repositorio del usuario se llama **Software_cofee**.

Hay tres vistas:

| Vista | Quién la usa | Acceso y función |
|---|---|---|
| Carta de la mesa | Clientes del café, principalmente en celular | Sin cuenta, contraseña ni instalación. QR/NFC abre el enlace único de una mesa, muestra la carta y permite pedir o avisar al personal. |
| Central del café | Personal, principalmente en PC de mostrador | Sesión propia del café. Recibe pedidos/avisos, administra carta, stock, mesas, cuentas y cobros manuales. |
| Proveedor | Fran | Sesión exclusiva. Alta de cafés, pruebas, licencias, suspensión y diagnóstico autorizado. |

Cada café tiene sus datos separados. Compartir el programa o la base no permite que el personal de un café vea los pedidos de otro. Mesa 4 de Jacarandá y Mesa 4 de Parque son registros y enlaces diferentes.

## Estado técnico real

- Proyecto local completo, con frontend y backend reales. No es una maqueta de `localStorage` ni un sitio ya publicado.
- Angular 21.2.27, build/CLI 21.2.31, TypeScript 5.9, componentes standalone y signals. Formularios con `FormsModule`, estilos e iconos propios.
- Express 5 con API JSON, validaciones Zod, cabeceras Helmet y límites de solicitudes.
- Node 24 usa `node:sqlite`. `package.json` admite `>=24.15.0 <25`; la PC original usó 24.18.0.
- SQLite con WAL, claves foráneas, transacciones síncronas `BEGIN IMMEDIATE` y esquema versión 2.
- Sesiones del personal/proveedor en servidor, cookie HttpOnly y SameSite Strict. Contraseñas con scrypt. El proyecto aún no usa Supabase Auth.
- Pedidos/avisos llegan por SSE al personal, con reconexión y consulta periódica de respaldo. La carta consulta disponibilidad y estado de recibos cada ocho segundos.
- QR SVG generado por el servidor. NFC utiliza el mismo enlace; no se necesita otra API para identificar la mesa.
- Fotos y logos por URL HTTPS opcional; fuentes incluidas localmente mediante Fontsource.
- Build de Angular para producción servido por Express desde `dist/mesa-cafe/browser`.

## Decisiones del usuario y modificaciones posteriores

### Acceso del cliente

El usuario aclaró que el cliente nunca debe iniciar sesión ni crear una cuenta. El enlace `/m/<token>` abre directamente la carta del café y detecta la mesa. El inicio de sesión de `/` es para personal y proveedor. La pantalla de acceso incluye enlaces de demostración de Mesa 4 mientras `DEMO_MODE=true`.

El servidor deriva mesa y café del token; no acepta que el cliente elija libremente un `cafe_id` o número de mesa. No se suben tokens ya usados en la base de una PC al repositorio.

### Variedades completas y precio común

El pedido inicial mencionaba opciones con precios distintos, pero el usuario corrigió ese diseño. **La decisión vigente es un precio único por producto y variedades completas al mismo precio**, no ingredientes con recargos.

Ejemplo actualizado del seed:

- Submarino: $3.800, stock inicial 20.
- Licuado: $4.200 para cualquiera de las variedades Banana, Frutilla y durazno, o Mango.
- Stock inicial de esas variedades: 15, 12 y 8; stock global del Licuado sin control por defecto.
- Un licuado cuesta $4.200; dos cuestan $8.400. La carta puede editarse por café.

Se eliminó `priceDelta` del modelo activo, API y editor. El servidor calcula cada variedad al precio del producto. La migración a esquema 2 elimina campos antiguos, ajusta los nombres originales de las variedades demo, conserva sus identificadores/stock/disponibilidad y no modifica los pedidos históricos. Es normal que recibos viejos conserven nombres o precios previos.

No hay todavía recetas de ingredientes ni descuento de stock por componente de una receta. El modelo actual representa un producto con una elección de variedad.

### Edición del carrito

El usuario pidió editar cantidad y nota al revisar el pedido. En «Ver mi pedido» cada línea tiene botones `+`/`−`, nota editable, precio unitario y subtotal; el total se actualiza. Cantidad de 1 a 50 y nota de hasta 300 caracteres. Se pueden repetir productos en líneas separadas con notas diferentes.

Los cambios se guardan en el dispositivo cuando el navegador permite almacenamiento. Durante un envío o mientras falta confirmar su resultado, se bloquean ediciones y se conserva la clave de idempotencia. Ante una pérdida de conexión se reintenta el mismo contenido con la misma clave.

`src/cart.ts` contiene las operaciones de edición y actualización de precios del carrito. `src/new-id.ts` permite generar UUID v4 con `getRandomValues` cuando un navegador en HTTP local no ofrece `crypto.randomUUID`.

### Pruebas desde el teléfono

Se detectó que el inicio original estaba limitado a `127.0.0.1` y los QR apuntaban a `localhost`. Esto abría en PC pero no en el teléfono. También había una interfaz virtual de Hyper-V que interfería con la elección automática de IP.

Cambios vigentes:

- `npm run dev` y `npm run dev:lan` usan `scripts/dev-lan.mjs`.
- `scripts/lan-addresses.ts` elige una IP privada de interfaz física e ignora interfaces virtuales para la selección automática. Si hay dos redes físicas, pide indicar una IP válida asignada a esa PC.
- Angular escucha en `0.0.0.0:4200`; la API sigue en `127.0.0.1:3000`, detrás del proxy.
- `PUBLIC_URL` se configura para esa ejecución con la IP física, sin modificar `.env`.
- Se comprueban puertos ocupados antes de iniciar. `npm run dev:local` conserva el acceso exclusivo desde la PC.
- Hay que recargar la central y abrir un QR nuevo después de cambiar de modo, PC, IP o red.

La PC anterior usó `192.168.100.2`, pero **esa dirección no debe reutilizarse automáticamente en la notebook**. El teléfono debe estar en el mismo router/red, y el aislamiento de invitados o firewall puede bloquearlo.

Última verificación del problema del teléfono: se reinició el proceso, el puerto 4200 quedó en `0.0.0.0`, la carta de Parque respondió HTTP 200 por IP de red y los enlaces QR/NFC apuntaron a esa IP. **No quedó una confirmación posterior del usuario de que el teléfono abriera la carta después de ese último ajuste.** No marcar ese punto como verificado físicamente.

### NFC

El usuario consultó por etiquetas NTAG215 y NTAG213. Se explicó que ambas sirven para grabar un enlace de mesa en formato NDEF URL; NTAG213 tiene 144 bytes y NTAG215, 504 bytes de memoria de usuario. El tamaño de la carta no ocupa memoria del NFC: solo se guarda el enlace.

Para uso comercial se planteó dominio HTTPS estable, QR y NFC juntos, etiquetas regrabables durante las pruebas y versión antimetal si se colocan directamente sobre metal. La calidad/estado de los productos de un vendedor y la lectura física de etiquetas no fueron comprobados. No hay compra ni grabación NFC realizada como parte de este proyecto.

## Funciones implementadas

### Cliente

- Carta por categorías, buscador, productos con descripción, precio, imagen opcional y disponibilidad.
- Selección de variedad completa, cantidad y nota al agregar.
- Carrito editable por línea antes de enviar, subtotales y total estimado.
- Precios definitivos calculados por el servidor, snapshots y recibos consultables desde ese dispositivo.
- Idempotencia de pedidos: un doble toque o reintento devuelve la misma orden, sin crear otra.
- Llamar al mozo y pedir la cuenta; avisos diferenciados por mesa.

### Personal

- Sesiones propias por café y aislamiento en lecturas, mutaciones, exportaciones y QR.
- Estados: pendiente → aceptado → en preparación → listo → entregado. Rechazo solo antes de aceptar.
- Transacción de aceptación: reúne cantidades de todas las líneas, verifica stock y descuenta una sola vez. Un faltante revierte toda la operación.
- Cuenta por visita de mesa, acumulación de pedidos aceptados, cobro manual y cierre idempotente.
- No permite cobrar con órdenes pendientes sin resolver. Al cerrar, se registra pago, se marcan órdenes aceptadas como entregadas, se atienden avisos y cambia la visita de la mesa.
- Crear/editar categorías y productos, precio, variedades, stock opcional, disponibilidad e imágenes por URL.
- Productos ocultos omitidos de la carta pública; visibles con stock cero aparecen agotados. Desactivar una variedad no afecta a las demás.
- Nombre, logo, moneda y horarios informativos del negocio. Cambiar moneda exige cerrar las cuentas.
- Crear mesas, generar/imprimir QR y copiar enlace NFC.
- Alta de cuentas de personal con iguales permisos dentro de ese café.
- Historial de pedidos, últimos cobros y exportación JSON por café.

### Proveedor, licencias y soporte

- Alta de cafés con encargado y mesas 4 y 7. Un café nuevo comienza con carta vacía; los dos demo tienen su seed.
- Prueba de 30 días iniciada una sola vez, fechas/estado en servidor.
- Activar licencia paga, prorrogar por días o suspender; acciones auditadas.
- Aviso en central cuando faltan hasta siete días. No hay correo automático de vencimiento.
- Licencia vencida o suspendida: bloquea nuevas órdenes y cambios de carta/configuración, conserva consulta, resolución de órdenes existentes, cobro, exportación, avisos y soporte.
- Soporte técnico autorizado por el café durante una hora y revocable. Solo versión, señales de conexión y códigos técnicos de siete días; consultas auditadas.
- Sin acceso al escritorio, sin suplantación del personal y sin lectura de pedidos por los endpoints del proveedor.

## Carga de demostración y datos locales

| Perfil | Correo | Contraseña demo pública |
|---|---|---|
| Café Jacarandá | `cafe@mesa.demo` | `CafeDemo2026!` |
| Café del Parque | `parque@mesa.demo` | `ParqueDemo2026!` |
| Proveedor | `proveedor@mesa.demo` | `ProveedorDemo2026!` |

Con `DEMO_MODE=true`, una base vacía crea ambos cafés, mesas 4 y 7 y productos iniciales. Cada café tiene sus registros y enlaces únicos. El seed no borra datos ni reinicia una prueba en una base ya cargada.

Fran agregó desde la central un producto llamado aproximadamente «cafe + 2 medialunas/tortitas» en Parque. Esa carga y los pedidos de prueba pertenecen a la base local, **no al seed ni al código**. Un clon nuevo tendrá los productos iniciales; para conservar también las modificaciones manuales hay que trasladar un respaldo privado según `CONTINUAR_EN_NOTEBOOK.md`.

La base incluye usuarios con hashes, sesiones y enlaces privados de mesas. El repositorio no incluye `.env`, archivos SQLite, WAL/SHM ni backups. Las credenciales de esta tabla son de demostración y están deliberadamente en el código de seed/pruebas; no son credenciales para un servicio contratado.

## Qué falta y qué no se debe dar por hecho

| Tema | Estado |
|---|---|
| Publicación y dominio | No hay despliegue comercial, dominio contratado ni HTTPS configurado externamente. |
| Render | Existe `render.yaml` opcional para un piloto de una instancia y disco persistente. No se aprovisionó ni validó en una cuenta real. |
| Supabase | Arquitectura propuesta para migrar a Postgres, Auth, Realtime, Storage y RPC/RLS. No está implementada; no basta cambiar una variable de conexión. |
| Datos compartidos entre PCs | Cada clon local tiene su propia base. Git no sincroniza usuarios, pedidos, stock, cobros ni licencias. |
| Producción y licencia remota | Persistencia fuera de la PC del café depende de alojar el servidor/base. La demo local no es autoridad de licencias de un cliente comercial. |
| Pagos | Cobros del cliente registrados manualmente. Sin pasarela, facturación fiscal, división de cuenta ni pagos parciales. Abonos al proveedor también manuales/externos. |
| Roles del personal | Todos tienen el mismo alcance en su café. Faltan roles finos, baja/revocación gestionada de usuarios y recuperación/cambio de contraseña desde UI. |
| Soporte/monitoreo | No hay servicio externo de monitoreo, correo, alertas técnicas automáticas ni control remoto de PC. Se reportan desconexiones SSE; otros códigos existen, pero no están todos enlazados a un capturador global de UI. |
| Backups automáticos | Hay comando de copia consistente e integridad y prueba de restauración. Falta automatizar copias cifradas externas y ensayar recuperación del alojamiento real. |
| Operación sin Internet | No hay caja offline, cola de pedidos automática ni carga retroactiva de consumos tomados a mano. Hay conservación local y reintento explícito. |
| Edición concurrente de stock | Falta control optimista de versiones para que un editor abierto con stock antiguo no sobreescriba cambios posteriores. |
| Historial y escalado | Historial de órdenes sin paginación; dashboard carga muchas órdenes y limita cobros a los últimos 100. Medir impacto y revisar el total diario si hay más de 100 cobros. SQLite y SSE actuales requieren un único proceso/instancia. |
| Límites por IP | Revisar cuotas para muchos celulares detrás del mismo Wi-Fi/NAT y su consulta periódica de recibos. No se hicieron pruebas de carga comercial. |
| Visita del carrito | La API rechaza un `visitId` anterior, pero el carrito sin enviar no guarda su propia visita persistente. Revisar el flujo cuando la mesa se cierra mientras un carrito viejo sigue abierto: no asumir que está totalmente resuelto. |
| Abuso de enlaces | Un QR identifica mesa, no acredita presencia física. Falta decidir rotación de token, inicio de visita autorizado u otras medidas si el uso comercial lo requiere. |
| NFC/impresión | Falta probar teléfonos y etiquetas reales, superficies, resistencia física y lectores. El botón imprimir está implementado; no se verificó una impresora física. |
| UI en dispositivos | Se revisó el circuito en navegador y un ancho móvil, pero falta una validación completa en teléfonos reales, accesibilidad y navegadores objetivo. |

No abordar automáticamente toda esta tabla al retomar. Fran quiere elegir las siguientes mejoras de a poco, centradas primero en el cliente y la operación diaria.

## Validaciones y evidencia previa

- Al preparar la primera subida a este repositorio se ejecutó `npm run verify`: **29 pruebas aprobadas**, chequeo TypeScript y build de producción Angular correctos. Este resultado corresponde a la PC de origen; repetirlo al instalar en la notebook.
- Se verificó en navegador: dos licuados con nota «uno sin azúcar», recepción por SSE sin recargar, aceptación, aviso de cuenta y cobro/cierre. Ese recorrido original usaba el precio anterior; las pruebas actuales fueron ajustadas al precio común de variedades.
- Tras modificar variedades y carrito se compiló Angular y pasaron las pruebas de API, carrito y migración. Se comprobó contra un respaldo que tres pedidos anteriores conservaron sus importes y detalles.
- Se verificaron acceso demo real de Parque, enlaces por IP y carta pública sin cookies de personal.
- Las pruebas cubren idempotencia, última unidad de producto/variedad, rollback, snapshots, aislamiento, licencia vencida/suspendida con cobro habilitado, cierre/visitas, soporte, recuperación y migración.
- Las pruebas de LAN cubren la selección de Ethernet frente a Hyper-V, múltiples redes y exclusión automática de interfaces virtuales.
- Antes de considerar la versión actual validada en la notebook, ejecutar `npm run verify` y revisar su resultado; no reutilizar un recuento de pruebas como si fuera evidencia de esa nueva máquina.

## Mapa de archivos

| Archivo | Responsabilidad |
|---|---|
| `src/app.ts`, `src/app.html`, `src/styles.css` | Las tres vistas; estado Angular, acciones y UI responsive. |
| `src/cart.ts` | Edición por línea y actualización de precio común de carritos guardados. |
| `src/new-id.ts` | UUID seguro compatible con HTTP de red local. |
| `src/dialog.ts` | Foco, teclado y cierre accesible de cuadros. |
| `server/app.ts` | API, autenticación/autorización, precios, stock, cuentas, QR, licencias, soporte y SSE. |
| `server/db.ts` | Esquema, migración versión 2, transacciones y seed. |
| `server/index.ts` | Variables, protección de producción e inicio del servidor. |
| `server/backup.ts` | Copia SQLite consistente, destino nuevo e integridad. |
| `scripts/dev-lan.mjs`, `scripts/lan-addresses.ts` | Arranque de red local, IP física, puertos y enlace del QR. |
| `tests/` | Pruebas HTTP y de lógica/migración/recuperación/LAN. |
| `.env.example`, `proxy.json`, `angular.json` | Configuración documentada y proxy local. |
| `render.yaml` | Blueprint opcional, no un despliegue realizado. |

## Dirección comercial planteada

La idea es una app alojada y compartida con aislamiento por café. El proveedor da altas, gestiona pruebas/licencias y publica actualizaciones una vez. Cada local abre su central en navegador; el cliente usa su teléfono. Cambiar o reinstalar la PC no debe reiniciar la prueba ni perder datos del servidor alojado.

Se planteó un piloto pequeño Render + SQLite persistente, o migrar a Angular + Supabase como base comercial gestionada. Los costos históricos estimados están fechados y enlazados en `ARQUITECTURA.md`; no son una cotización actual ni una promesa de capacidad por café. No se contrataron servicios externos pagos durante esta etapa.

## Cómo continuar la próxima conversación

Abrir la carpeta clonada como proyecto en Codex, leer `AGENTS.md`, este documento y el README. Comprobar estado Git, variables locales y base antes de modificar. Conversar con Fran en español, informar avances breves y distinguir claramente lo hecho de lo propuesto. Actualizar este documento cuando cambien decisiones o se verifique alguno de los puntos pendientes.
