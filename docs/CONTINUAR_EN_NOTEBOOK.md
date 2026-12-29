# Continuar Mesa desde la notebook

## Primera instalación

Instalá Git y Node.js **24.15 o posterior de la rama 24**. Esta aplicación usa la SQLite incluida en Node 24; no requiere instalar otro motor de base para la demo.

En una terminal:

```powershell
git clone https://github.com/franbujaldon/Software_cofee.git
cd Software_cofee
npm ci
Copy-Item .env.example .env
npm run verify
npm run dev
```

Copiá `.env.example` únicamente la primera vez. Si `.env` ya existe, conservá tus valores. Las dependencias se reinstalan con `npm ci`; no copies `node_modules` de la otra PC.

Abrí [http://localhost:4200](http://localhost:4200) en la notebook. Los accesos demo están en el README. Un clon con base vacía recrea Jacarandá y Parque con sus productos iniciales y nuevos enlaces de mesas.

Si solo querés trabajar desde la notebook, o no hay una interfaz de red privada disponible:

```powershell
npm run dev:local
```

## Usar Codex en esa computadora

Abrí en Codex la carpeta **Software_cofee** clonada, no una carpeta vacía ni solo el sitio de GitHub. El `AGENTS.md` del proyecto indica los archivos de contexto que debe leer el agente.

Podés comenzar con este mensaje:

> Continuamos el proyecto Mesa. Leé AGENTS.md, docs/CONTEXTO_PARA_CODEX.md, docs/CONTINUAR_EN_NOTEBOOK.md y README.md. Revisá el código y el estado actual antes de cambiar algo. Distinguí lo implementado de lo planificado y esperá mi siguiente mejora funcional.

Esto comparte el conocimiento guardado en el repositorio. El chat anterior no se convierte automáticamente en memoria de la nueva conversación; el resumen existe para reconstruir ese contexto de forma explícita y verificable.

## Probar con el teléfono desde la notebook

1. Conectá notebook y teléfono al mismo router o Wi-Fi.
2. Iniciá con `npm run dev`. La terminal imprime la IP de esa computadora.
3. Si encuentra dos redes físicas, elegí una con `npm run dev -- <IP_DE_ESTA_NOTEBOOK>`.
4. En la central, entrá a Mesas y cuentas, abrí Código QR y escanealo con el teléfono.
5. Cada vez que cambies de computadora, IP o modo de inicio, recargá la central y abrí el QR nuevo. `localhost` no sirve como dirección del servidor desde el teléfono.

No copies la antigua IP de la PC como si fuera fija. El Wi-Fi de invitados puede impedir comunicación entre dispositivos. Los permisos del firewall se comprueban en esa notebook; no se debe desactivar el firewall para esta prueba.

En el proyecto actual, si tu otro servidor ya ocupa 3000 o 4200, detenelo con Ctrl+C antes de iniciar. El comando detecta los puertos ocupados y no intenta reemplazar otra ejecución silenciosamente.

## Trabajar alternando entre las dos computadoras

Antes de empezar en una computadora, con los cambios propios ya guardados en Git:

```powershell
git pull --ff-only
npm ci
```

Al finalizar un cambio:

```powershell
npm run verify
git status
git add <archivos-del-cambio>
git commit -m "Descripción concreta del cambio"
git push
```

Si `git pull --ff-only` avisa que hay cambios locales o ramas divergentes, conservar el trabajo y resolverlo; no borrar carpetas ni usar `reset --hard` para salir del paso. GitHub sincroniza el código y la documentación, no las bases locales.

Después de un cambio de dependencias, usar el `package-lock.json` versionado. No reemplazarlo por otro gestor de paquetes sin una decisión del proyecto.

## Conservar también los datos de prueba de la otra PC

El código alcanza para recrear la demo inicial. Para trasladar el producto adicional cargado por Fran, pedidos, stock, cuentas o licencias exactamente como estaban, necesitás un **respaldo privado** de SQLite. No se sube al repositorio público porque contiene usuarios, hashes, sesiones y tokens de las mesas.

En la PC de origen:

```powershell
npm run backup
```

El comando imprime la ruta de una copia consistente bajo `data/backups/`. Guardala en un medio privado controlado por vos. No copies solamente el archivo `.sqlite` activo, porque SQLite puede tener escrituras pendientes en el WAL.

En la notebook:

1. Detené Mesa si está en ejecución.
2. Si ya cargaste datos, generá un respaldo de la base de la notebook antes de cambiarla.
3. Copiá el respaldo de origen a una carpeta nueva, por ejemplo `data/traslado/mesa-cafe.sqlite`, sin mezclar archivos WAL/SHM de otra base.
4. En `.env`, cambiá `DATABASE_PATH=./data/traslado/mesa-cafe.sqlite`.
5. Iniciá la app y comprobá carta, stock, cuentas y fechas de licencia. Después recargá la central para que los enlaces usen la IP de la notebook.

Un respaldo conserva la fecha de prueba y licencia. Si esa prueba ya venció, el proveedor debe prorrogarla desde su panel; no se debe editar el reloj ni recrear la base para ocultar el vencimiento.

Una vez copiadas las bases, las PCs vuelven a divergir si ambas registran pedidos: no existe una función para fusionar dos bases ni un importador completo del export JSON. Para compartir datos en tiempo real entre locales/PCs hace falta el servidor/base alojado planificado.

## Qué se versiona y qué queda en cada PC

| Se sube a GitHub | Queda local o en traslado privado |
|---|---|
| Código, estilos, iconos y configuración de ejemplo | `.env` y credenciales reales |
| `package.json` y `package-lock.json` | `node_modules/`, `dist/`, `.angular/` |
| Esquema, migraciones y seed demo | SQLite, WAL/SHM y respaldos |
| Pruebas, README, arquitectura y contexto para Codex | Pedidos, sesiones, licencias y cargas manuales de una PC |

El repositorio es de código fuente y continuidad del desarrollo; su existencia no publica automáticamente una app operativa para clientes de cafés.
