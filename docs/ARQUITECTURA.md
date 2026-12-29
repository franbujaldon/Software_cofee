# Arquitectura, operación y evolución

## Decisión para esta entrega

Se evaluó Angular porque el proyecto estaba vacío y ya tenés experiencia con él. Se usó Angular 21 con componentes standalone y TypeScript estricto, sin añadir una biblioteca visual pesada. La API Express es una autoridad única para permisos, precios, estado de pedidos, aceptación de stock y licencias. SQLite permite ensayar sin credenciales externas ni instalar una base en tu PC.

```mermaid
flowchart LR
  C[Celular · QR o NFC] -->|Pedido y clave de reintento| API[API de Mesa]
  M[Central del café] -->|Sesión del personal| API
  P[Proveedor] -->|Sesión exclusiva| API
  API --> DB[(Base persistente del servidor)]
  API -->|SSE de su café| M
```

No se publicó una web de muestra con datos simulados: el recorrido usa la base y endpoints reales del proyecto. La demostración local y un servicio alojado son entornos distintos.

## Piloto con el código actual

Una única aplicación Node en Render sirve el build Angular y la API. SQLite se guarda en un disco persistente. El navegador de cada local es un cliente: no contiene la autoridad de la licencia. El proveedor actualiza el repositorio, valida y despliega una nueva versión sin visitar el café.

El disco persiste entre reinicios y despliegues, pero limita el servicio a una instancia e impide despliegues sin interrupción. Planificá las actualizaciones fuera del horario de atención. Render administra infraestructura y HTTPS; el proveedor sigue siendo responsable de las copias consistentes de SQLite y de verificar la recuperación. Los snapshots de disco no reemplazan los backups propios de la base. [Discos persistentes de Render](https://render.com/docs/disks), [despliegues](https://render.com/docs/deploys).

Preparación incluida: `render.yaml`, endpoint `/api/health`, variables, build y pruebas. No se provisionó ni probó un despliegue externo. Antes de usar el Blueprint, revisá que el nombre de plan/región siga disponible en tu cuenta.

## Arquitectura objetivo para vender a varios cafés

Recomiendo **Angular + Supabase**:

| Componente | Función propuesta |
|---|---|
| Angular en Cloudflare Pages u otro hosting estático | Interfaz versionada y distribuida por CDN |
| Supabase Postgres | Negocios, miembros, mesas, carta, opciones, pedidos, cuentas, licencias y auditoría |
| Supabase Auth | Sesiones de personal y proveedor, recuperación y MFA para proveedor |
| Supabase Realtime | Canales privados autorizados por café y actualizaciones de pedidos/avisos |
| Supabase Storage | Logos y fotos bajo políticas por café |
| Edge Functions / RPC Postgres | Carta pública mínima, pedidos, aceptación, cierres y gestión de licencias |
| Monitoreo + copias probadas | Alertas técnicas, disponibilidad y recuperación |

Supabase reúne Postgres, autenticación, Realtime y almacenamiento como servicios gestionados. El plan gratuito sirve para desarrollo; no lo usaría para una prueba comercial con operación diaria porque puede pausar proyectos inactivos y no incluye backups automáticos. [Planes de Supabase](https://supabase.com/pricing).

Esta arquitectura objetivo **requiere una migración**, no está implementada en los archivos actuales. Las consultas síncronas SQLite, la autenticación local y el emisor SSE deben reemplazarse por sus equivalentes gestionados. No se entregó una configuración que simule estar conectada a Supabase.

### Contrato de seguridad y transacciones de la migración

- Mantener `cafe_id` en todo registro privado, con claves foráneas compuestas donde corresponda. RLS debe autorizar membresías desde `auth.uid()`, nunca desde un parámetro elegido por el cliente.
- Proveedor identificado con un rol protegido del servidor; el navegador no puede autoconcederlo. La clave `service_role` vive solo en funciones servidoras.
- Exponer la carta mediante una vista/función que resuelve el token aleatorio de la mesa y devuelve únicamente campos públicos. No dar a `anon` acceso a tablas de pedidos ni membresías.
- Implementar `place_order` como función transaccional: licencia y visita actuales, precios vigentes, snapshot, índice único `(table_id,idempotency_key)` y hash del contenido. La entrega de la respuesta puede perderse; reusar la clave debe devolver la misma orden.
- Implementar `accept_order` con bloqueo del pedido y de productos/opciones en orden estable mediante `FOR UPDATE`, sumar cantidades de todas las líneas y descontar si el estado es pendiente y el stock alcanza. Cambiar estado y stock en la misma transacción. Probar con dos conexiones independientes.
- Implementar `close_table` con bloqueo de mesa/visita, sin pendientes, cálculo de la cuenta, registro de pago y cambio de visita en una transacción. Índice único de pago por visita. Mantener precios y moneda del snapshot.
- En Realtime, autorizar los canales por membresía. Al reconectar, consultar el estado actual; los eventos son avisos de cambio, no el historial definitivo. Conservar las pruebas de aislamiento en el nuevo backend y ejecutarlas también con un cliente anónimo.
- Para actualizaciones de carta, añadir versiones optimistas al editor para que una edición abierta hace tiempo no reponga accidentalmente un stock que cambió mientras tanto.

## Costos orientativos

Referencias consultadas el **2 de diciembre de 2026**. Valores en USD, estimaciones de infraestructura sin impuestos, dominio, envío de correo, soporte humano, comisiones ni tu margen. No son una cotización garantizada.

| Escenario | Base mensual estimada | Reparto ilustrativo |
|---|---|---|
| Piloto Render, una instancia de 512 MB y 1 GB persistente | Aproximadamente **US$7,25**: compute desde US$7 + disco US$0,25/GB | 1 café: US$7,25; 5 cafés: US$1,45 cada uno, si el tráfico cabe |
| Supabase Pro compartido + frontend estático dentro de cuotas gratuitas | Desde **US$25** | 1 café: US$25; 10 cafés: US$2,50 cada uno; 30 cafés: US$0,83 cada uno |
| Supabase Pro + Workers Paid si se agrega esa capa | Desde **US$30** | 10 cafés: US$3 cada uno, antes de excesos |

Render publica compute desde US$7 y discos a US$0,25/GB/mes. El costo real depende de la instancia, tráfico, espacio de trabajo y recursos utilizados. [Precios de Render](https://render.com/pricing).

Supabase Pro comienza en US$25/mes; proyectos adicionales y uso por encima de cuotas suman costo. Compartir un proyecto entre cafés abarata el costo fijo, con aislamiento lógico por RLS y mayor impacto potencial de una incidencia común. Workers Paid comienza en US$5/mes si se necesita código adicional en Cloudflare. [Precios de Supabase](https://supabase.com/pricing), [Cloudflare Workers](https://www.cloudflare.com/plans/developer-platform/).

Los repartos son aritméticos, no una afirmación de capacidad. Medí pedidos por minuto, conexiones simultáneas, latencia desde Argentina y carga de imágenes antes de decidir cuántos locales alojar. Un café con muchas fotos o tráfico sostenido consume más. El precio de venta debe contemplar atención, backups, mantenimiento, riesgos y tu margen, además de infraestructura.

## Licencias y desconexiones

La prueba empieza una sola vez al crear el café. Se guardan `trial_started_at`, `license_status` y `license_expires_at` en UTC, con la hora del servidor. No se consulta el reloj del cliente para permitir pedidos. Prorrogar y suspender quedan auditados. No se usan cookies o el registro de Windows como autoridad de la prueba.

Al vencer o suspender, el endpoint de nuevos pedidos responde 403. Las órdenes anteriores pueden resolverse y cobrarse; se preserva el acceso al historial/exportación. Un reintento con la misma clave de un pedido previamente recibido devuelve el recibo existente incluso después del vencimiento: no crea una compra nueva.

Sin Internet no se promete operación digital continua. Los celulares conservan su intención de compra; el servidor no confirma hasta guardar. No se envían pedidos automáticamente al recuperar conexión. La central se reconecta, consulta el estado y recupera pedidos que hayan llegado durante su desconexión. Los reintentos conservan sus claves para evitar duplicación.

El QR y NFC contienen la misma URL HTTPS. NFC no reemplaza Internet ni abre una conexión directa con la central. Ambos deben usar un dominio controlado por el proveedor y estable. El enlace identifica la mesa; no prueba presencia física. Para combatir abuso comercial, evaluar rotación de tokens, límites por mesa/visita, alertas de actividad inusual o aprobación al inicio de la visita. En esta etapa hay límites por IP y validación del estado de visita.

## Soporte remoto con autorización

El café autoriza desde Configuración por una hora y puede revocar antes. El proveedor accede a un endpoint que verifica de nuevo la autorización, sin una sesión de suplantación del personal. La pantalla muestra versiones, última señal y si estuvo activa en los últimos 90 segundos; una pestaña en segundo plano puede demorar sus señales, por lo que es un indicio de conexión y no un diagnóstico completo del Wi-Fi.

Se registran códigos técnicos permitidos y fechas, sin texto libre, notas de clientes ni contraseñas. Los errores se limitan a la consulta de siete días y se limpian al recibir nuevos reportes. Las consultas de soporte y los cambios sensibles se auditan. Hoy se registran desconexiones de tiempo real; los errores inesperados de servidor quedan en su consola y su integración con monitoreo gestionado es una etapa pendiente.

| Situación | Resolución habitual |
|---|---|
| Error reproducible del sistema | Reproducir con datos de prueba, añadir verificación, corregir código, probar migraciones y publicar una versión |
| Nueva versión publicada pero pestaña antigua | Revisar versión de la central y recargar cuando no haya un envío pendiente |
| Última señal antigua | Pedir al café comprobar energía, navegador, acceso a Internet y red local; el dato no distingue por sí solo esas causas |
| PC congelada, impresora o cámara defectuosa | Intervención del personal o técnico local; Mesa no controla el escritorio |
| Router, Wi-Fi sin cobertura o portal cautivo | Diagnóstico y corrección en el local; usar enlace de respaldo cuando sea posible |
| QR borroso, dañado o de otro café/mesa | Abrir enlace desde la central, probar y reimprimir; reemplazar etiqueta física |
| NFC sin grabar, dañado o celular incompatible | Leer con app compatible, regrabar la URL exacta o reemplazar etiqueta; ofrecer QR alternativo |

No se incluyó control remoto de Windows, instalación silenciosa de agentes ni acceso desatendido. Si alguna vez se necesita una herramienta de escritorio, debe ser una sesión aparte autorizada por el café.

## Etapas siguientes y puerta de prueba comercial

1. **Flujo local entregado:** dos cafés aislados, mesas 4 y 7, Submarino y Licuado con tres sabores, pedido/cuenta/cobro. Gestión de carta, licencias y soporte básico incorporados.
2. **Piloto alojado:** publicar en una cuenta del proveedor, definir dominio HTTPS y respaldos fuera del servicio; probar con celulares y PC reales del local. Verificar latencia y QR/NFC físicos. Mantener una sola instancia si se conserva SQLite.
3. **Base comercial gestionada:** migrar a Supabase con Auth, RLS, RPC de transacciones y Realtime; recuperación de cuentas, revocación de personal y MFA del proveedor. Integrar monitoreo y avisos automáticos de licencia si se desean.
4. **Evolución comercial:** roles por tarea, anulaciones/ajustes con auditoría, comprobantes según integración elegida, imágenes subidas a Storage, paginación del historial, métricas, copias con restauración ensayada y pruebas de carga.

Antes de instalar una prueba comercial, ejecutar `npm run verify` sobre la versión a publicar y repetir en el entorno alojado: vencimiento y suspensión bloquean nuevos pedidos; cerrar y exportar siguen habilitados; dos cafés no se cruzan; última unidad con dos conexiones; reinicio/despliegue conserva cuentas y licencias; reintento luego de perder una respuesta no duplica; restauración recupera una cuenta conocida. Las pruebas locales de vencimiento y cierre ya están incluidas, pero no sustituyen esa validación del entorno real.
