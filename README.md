# Mesa · Software de pedidos para cafeterías

Primera versión funcional en español: carta para celular, central para mostrador y panel privado de proveedor. Implementada con **Angular 21 + TypeScript, Express 5 y SQLite**. La base y las decisiones comerciales están en el servidor; el navegador no decide precios, permisos ni vencimientos.

## Continuidad del proyecto y otra computadora

- [Contexto completo para Codex](docs/CONTEXTO_PARA_CODEX.md): decisiones del usuario, estado implementado, cambios y pendientes.
- [Continuar desde la notebook](docs/CONTINUAR_EN_NOTEBOOK.md): clonar, instalar, probar por Wi-Fi y trasladar datos privados si hace falta.
- [Instrucciones para agentes](AGENTS.md): guía inicial para Codex al abrir esta carpeta.

El repositorio contiene código y documentación. Cada PC crea su base demo propia si no recibe un respaldo privado; Git no sincroniza los pedidos ni las cargas manuales.

## Levantar la demostración

Requisito: **Node.js 24.15 o posterior de la rama 24**, con npm. Se verificó con Node 24.18 en Windows. No hace falta instalar un motor de base de datos.

Desde esta carpeta, en PowerShell:

```powershell
npm ci
Copy-Item .env.example .env
npm run dev
```

Si `.env` ya existe, conservá tu configuración. Abrí [http://localhost:4200](http://localhost:4200). `npm run dev` habilita también el teléfono en la red local y muestra la dirección correspondiente; si hay varias redes físicas, indicá la IP con `npm run dev -- 192.168.1.50`. Las interfaces virtuales de Hyper-V, WSL o VPN no se eligen automáticamente. Para trabajar exclusivamente desde la PC, usá `npm run dev:local`. La API escucha en `127.0.0.1:3000`. El servidor crea la base en `data/mesa-cafe.sqlite` solo si falta y carga la demo únicamente cuando `DEMO_MODE=true`. Detener y volver a iniciar conserva pedidos, cuentas, stock y licencias.

| Perfil de demostración | Correo | Contraseña |
|---|---|---|
| Personal de Café Jacarandá | cafe@mesa.demo | CafeDemo2026! |
| Personal de Café del Parque | parque@mesa.demo | ParqueDemo2026! |
| Proveedor | proveedor@mesa.demo | ProveedorDemo2026! |

Los botones de la pantalla de acceso completan estos datos. Luego presioná **Ingresar a mi espacio**. Estas credenciales son públicas y exclusivas de la demo local.

## Recorrido pedido de punta a punta

1. En la pantalla de acceso, abrí el enlace **Café Jacarandá · Mesa 4** en otra pestaña. También está disponible en la central, en **Mesas y cuentas → Abrir carta de la mesa**. Los enlaces se generan aleatoriamente al crear la base; nunca se construyen con un número de mesa predecible.
2. En la carta, verificá **Mesa 4**. Tocá **+** en Licuado, elegí **Frutilla y durazno**, cantidad **2** y escribí `uno sin azúcar`.
3. Agregalo, abrí **Ver mi pedido** y enviá. La demostración ofrece Banana, Frutilla y durazno y Mango: todas a **$4.200**, o **$8.400 por dos**. El carrito muestra un estimado; el servidor vuelve a calcular el importe y devuelve el precio definitivo.
4. En otra pestaña, ingresá como personal de Jacarandá. El pedido aparece por SSE con mesa, hora, cantidad, sabor, nota e importe. El cliente recibe confirmación de que quedó guardado en la bandeja de la central, inicialmente **Por aceptar**. Si el mostrador está desconectado, lo verá al reconectar; la confirmación no significa que una persona ya lo leyó.
5. Tocá **Aceptar pedido**. En ese momento se descuenta stock y se incorpora a la cuenta. Podés avanzar por **Iniciar preparación → Marcar listo → Marcar entregado**.
6. Desde la carta, tocá **Pedir la cuenta**. Aparece un aviso diferenciado. En la central, tocá **Ver cuenta**, verificá $8.400 y **Confirmar cobro y cerrar mesa**. Esto registra un cobro manual, marca los pedidos aceptados como entregados, atiende los avisos y cambia el identificador de la visita.
7. En **Historial** queda el pedido y su cobro. La mesa queda disponible. El mismo QR sigue sirviendo para el siguiente grupo; un carrito de la visita anterior no puede enviarse sobre la nueva sin actualizar.

Si preferís probar solo un licuado, el total es $4.200. Desde **Ver mi pedido**, usá los botones de cantidad y editá la nota de cada línea antes de enviar. Los subtotales y el total se actualizan al instante y los cambios quedan guardados en el dispositivo. Para notas diferentes, agregá el producto nuevamente: se mantienen líneas independientes. Si un envío está pendiente de confirmación, primero debe resolverse antes de editar para evitar duplicados.

### Verificar el segundo café

Usá otra ventana privada para ingresar a `parque@mesa.demo` sin reemplazar la sesión del primer café. Café del Parque también tiene Mesa 4 y Mesa 7, con tokens, productos y personal propios. Su central debe estar vacía aunque haya pedidos en Jacarandá. El servidor filtra todos los recursos privados por el café de la sesión, incluyendo mutaciones, exportaciones y QR. No confía en un `cafe_id` enviado por el navegador.

La prueba automatizada también intenta aceptar pedidos, editar productos, generar QR, cerrar mesas y leer recibos ajenos: las operaciones se rechazan. El proveedor no tiene acceso a los pedidos desde sus endpoints.

## Gestión incluida

- **Pedidos:** pendiente, aceptado, en preparación, listo, entregado o rechazado. Transiciones controladas en el servidor; se puede rechazar antes de aceptar. No hay anulación posterior ni devolución automática en esta etapa.
- **Avisos:** llamado al mozo y solicitud de cuenta. Se identifica mesa y hora; un aviso del mismo tipo pendiente se reutiliza hasta ser atendido.
- **Cuentas:** acumulan pedidos aceptados de la visita actual. Se deben resolver los pendientes antes del cierre. El cierre es idempotente, registra el importe y libera la mesa. No se integró una pasarela de pagos.
- **Carta:** crear/editar categorías y productos, descripción, precio, foto HTTPS opcional y visibilidad. Los ocultos se omiten de la carta pública; un producto visible con stock cero aparece agotado. Las variedades se pueden desactivar por separado. Cada variedad es una alternativa completa del producto, todas con el mismo precio; no hay adicionales por ingredientes.
- **Stock:** vacío significa sin control; cero, agotado. Puede controlarse en el producto y en cada sabor. Si ambos tienen stock, se descuentan ambos. La aceptación reúne las cantidades de todas las líneas antes de validar y descontar en una única transacción `BEGIN IMMEDIATE`. Dos pedidos pueden quedar pendientes por la última unidad: solo uno podrá aceptarse.
- **Precios:** importes en unidades menores enteras (centavos para ARS). Se guardan nombre, sabor, nota, precio unitario, subtotal, total y moneda en el pedido. Cambiar la carta no altera cuentas anteriores. Cambiar la moneda requiere cerrar todas las cuentas abiertas.
- **Configuración:** nombre, logo por URL HTTPS, moneda, horarios informativos y creación de mesas. Los horarios se muestran; no bloquean pedidos automáticamente.
- **Personal:** cuentas propias y nuevas altas desde Configuración. En esta etapa todo el personal de un café tiene los mismos permisos.
- **QR y NFC:** QR SVG generado por el servidor, impresión desde el navegador y copia del enlace. El sistema entrega el enlace para NFC; la grabación física se hace con una app compatible y una etiqueta NFC.
- **Proveedor:** crear cafés con prueba inicial de 30 días, activar licencia paga, prorrogar por días y suspender. Activar reinicia el período pago desde hoy; prorrogar suma días desde el vencimiento o desde hoy si ya venció. No existe botón para reiniciar la prueba.
- **Vencimiento:** aviso en la central durante los últimos siete días. Vencida o suspendida la licencia, se bloquean nuevos pedidos y cambios de carta/configuración. Siguen permitidos la consulta, los avisos, la resolución de pedidos existentes, el cobro, la exportación y el soporte. No se envían correos automáticos de vencimiento todavía.
- **Soporte:** autorización del café por una hora, revocable. El proveedor consulta versión del servidor/central, última señal de conexión y códigos de error de los últimos siete días. El acceso queda auditado. No se comparten notas, pedidos, contraseñas ni el contenido de la PC.

## Pruebas

```powershell
npm run verify
```

Ejecuta TypeScript del servidor, pruebas HTTP con base aislada en memoria y build de producción de Angular con plantillas estrictas. Las pruebas no cambian los datos de la demo.

Se verifican recorrido completo, SSE, reintentos simultáneos, descuento único, última unidad entre mesas, suma de líneas, aislamiento de cafés, acceso público mínimo, snapshots, licencia vencida/suspendida, cobro luego del vencimiento, protección de visitas anteriores, CRUD, prueba persistente, soporte autorizado/revocado, sesión, origen y transiciones.

También se probó manualmente en el navegador el recorrido de dos licuados con variedad y nota, recepción en la central sin recargar, aceptación, aviso de cuenta y cobro. Se revisó la carta con viewport de celular.

## Probar el QR desde el celular en la misma red

`localhost` desde tu teléfono apunta al teléfono, no a la PC. Para una prueba en tu red:

1. Conectá el teléfono al mismo router que la PC (la PC puede estar por cable). Detené la ejecución anterior con `Ctrl+C` si está activa.
2. Ejecutá `npm run dev` (o su alias `npm run dev:lan`). Si hay varias redes físicas, el comando muestra sus IP: elegí la que usa tu PC para conectarse al router, por ejemplo:

```powershell
npm run dev:lan -- 192.168.1.50
```

3. En la PC, abrí `http://localhost:4200`, ingresá como personal y entrá en **Mesas y cuentas → Código QR**. Escaneá ese QR desde el celular: abre directamente la carta y detecta la mesa.
4. También podés abrir desde el teléfono la dirección que imprime la terminal y elegir el enlace demo de Mesa 4, sin iniciar sesión.
5. Si Windows pide permiso de firewall, habilitá solo tu red privada. No abras puertos del router para esta prueba. Si el Wi-Fi tiene aislamiento de invitados, usá la red principal.

El comando calcula `PUBLIC_URL` para esta ejecución, comparte Angular en el puerto 4200 y mantiene la API en la interfaz local. No modifica `.env`. **Recargá la central y abrí nuevamente Código QR después del reinicio:** los QR con `localhost` no funcionan en el teléfono. No uses los QR de prueba para el local comercial: el dominio HTTPS final debe ser estable. `npm run dev:local` vuelve al acceso exclusivo desde la PC.

La demo HTTP no tiene cifrado de transporte. El navegador puede bloquear la copia automática del enlace en una IP HTTP: el cuadro QR permite seleccionarlo y copiarlo manualmente.

## Ejecutar el build en un solo puerto

```powershell
npm run build
```

Configurá en `.env` `PUBLIC_URL=http://localhost:3000` y ejecutá:

```powershell
npm start
```

Abrí [http://localhost:3000](http://localhost:3000). Express sirve Angular y la API desde el mismo origen. No se necesita el servidor de desarrollo de Angular. Node 24 incluye SQLite; la base es un archivo privado fuera de `public/` y `dist/`.

## Arquitectura y publicación

Esta entrega corre localmente y no tiene un servicio externo contratado. Hay dos caminos documentados en [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md):

1. **Piloto de bajo tráfico con el código actual:** Render administra el proceso Node, HTTPS y despliegues; un disco persistente aloja SQLite. Está preparado `render.yaml` como Blueprint opcional. Requiere una sola instancia, respaldos consistentes y aceptar una breve interrupción en los despliegues.
2. **Producto comercial escalable recomendado:** Angular en hosting estático + Supabase (Postgres, Auth, Realtime y Storage), con RPC transaccionales y RLS por café. Esta migración está especificada; todavía no está implementada. No alcanza con cambiar una URL de conexión.

En ambos, la base se aloja fuera de la PC del mostrador. Cambiar/reinstalar la PC no cambia la prueba ni la licencia. La demo local solo conserva datos mientras conserves `data/`: no debe usarse como autoridad de licencias de un cliente comercial.

### Configuración del piloto Render

Subí este proyecto a un repositorio privado y conectalo a Render mediante el Blueprint. Esto se hace en tu cuenta; no se creó ninguna cuenta ni recurso externo durante esta entrega. El plan, la región y el nombre se pueden modificar antes de crear el recurso.

El Blueprint instala dependencias y ejecuta `npm run verify` antes de iniciar. Establece una instancia, disco `/var/data`, `DEMO_MODE=false`, cookies seguras y Node 24. Configurá en Render tu correo y una contraseña de proveedor de al menos 12 caracteres. `PUBLIC_URL` puede quedar vacío: en Render se usa `RENDER_EXTERNAL_URL`. Para un dominio propio, definí su URL HTTPS en `PUBLIC_URL` antes de imprimir QR. [Variables provistas por Render](https://render.com/docs/environment-variables).

Empezá con un disco nuevo. No subas la base de demostración ni `.env`. El proveedor se crea una sola vez en la primera inicialización. Cambiar la variable de contraseña después no reemplaza la contraseña almacenada. Creá el café y su personal desde el panel. La carta del nuevo café comienza vacía.

El código actual usa SQLite y SSE en el mismo proceso: no habilites varias instancias, workers de Node ni filesystem efímero. El Blueprint es una preparación reproducible; el despliegue real y su restauración aún deben probarse en tu cuenta antes del piloto.

## Si se corta Internet

La carta conserva carrito, clave de envío pendiente y recibos en el dispositivo cuando el navegador permite almacenamiento. No se confirma ningún envío sin respuesta del servidor. No hay una cola offline con envíos automáticos: al volver la conexión, el cliente reintenta explícitamente con la misma clave, y el servidor devuelve el pedido existente si ya lo había recibido.

La central se reconecta por SSE y recarga el estado completo; además consulta cada 30 segundos. La carta actualiza disponibilidad y recibos cada ocho segundos. Si la mesa se cerró mientras un celular estaba sin conexión, un pedido de la visita anterior se rechaza y se debe revisar el carrito.

Mientras no haya conexión, el personal debe tomar pedidos y llevar la cuenta de manera manual. Esta etapa no incluye carga retroactiva de consumos manuales ni caja offline: no mezcles totales manuales con la cuenta digital sin conciliarlos. Una copia visible de la central puede quedar desactualizada; las acciones que necesitan servidor fallarán y avisarán. Cerrar una cuenta requiere conexión.

En una demo con servidor dentro de la PC y Wi-Fi local funcionando, una caída de Internet externo puede permitir seguir usando la red local. En el servicio alojado, el acceso a Internet es necesario; datos móviles/segundo enlace pueden ser un respaldo.

## Respaldos y recuperación

```powershell
npm run backup
# O elegir un destino nuevo:
npm run backup -- C:\Respaldos\mesa-cafe-2026-12-02.sqlite
```

Usa la API de backup de SQLite y valida `integrity_check`; puede ejecutarse con el servidor activo. No copies únicamente el archivo `.sqlite` mientras hay escrituras: puede haber datos en el WAL. Los respaldos contienen datos de todos los cafés, usuarios y hashes de contraseñas: deben quedar bajo control del proveedor.

Para restaurar: detener el servicio, guardar un respaldo del estado actual, colocar una copia del respaldo consistente como `DATABASE_PATH` en una carpeta nueva, actualizar la variable y reiniciar. No mezclar un respaldo con los archivos `-wal`/`-shm` de otra base. Probá restauración en un entorno aislado y validá cuentas abiertas, fecha de licencia e integridad antes de cambiar producción.

El export JSON por café es una salida consultable de sus datos; no es un respaldo completo ni tiene un importador en esta versión. El proveedor debe programar copias cifradas fuera del disco/servicio y ensayar la restauración antes de un piloto. No se implementó un envío automático de respaldos a una cuenta externa.

## Estructura

```text
src/                  Angular: carta, central y proveedor
server/db.ts          Esquema, transacciones y carga de demostración
server/app.ts         API, permisos, precios, stock, licencias y SSE
server/backup.ts      Copia consistente de SQLite
tests/api.test.ts     Pruebas de integración HTTP
docs/ARQUITECTURA.md   Servicios, costos, soporte y etapas siguientes
render.yaml           Preparación opcional para un piloto gestionado
```

Antes de ofrecer una prueba comercial, completá la validación de despliegue y recuperación descrita en la arquitectura. El sistema no emite comprobantes fiscales ni sustituye el sistema contable del café.
