# SAGRISA — Adenda Técnica al Plan de Paso a Producción

**Documento:** Adenda de Especificaciones Técnicas y Acuerdos de Arquitectura  
**Versión:** 1.1  
**Fecha:** 20 de noviembre de 2026  
**Documento base:** `docs/SAGRISA_Guia_Tecnica_Paso_a_Produccion.pdf` (v1.0) / `docs/guia_paso_a_produccion_sagrisa.md`  
**Estado:** Oficial — Aprobado para Mesa Técnica  
**Principio rector:** Cero servicios en nube pública para producción. Entorno 100% On-Premise en servidores corporativos de SAGRISA (Windows Server / IIS 10+ y Microsoft SQL Server).

---

## 1. Propósito de esta Adenda

Esta Adenda formaliza las decisiones de arquitectura y resuelve las inconsistencias detectadas en la versión 1.0 de la Guía Técnica de Paso a Producción. Específicamente:
1. **Fija la arquitectura de producción como On-Premise exclusiva** (superando las alternativas de nube pública o esquemas híbridos).
2. **Declara la baja definitiva de los componentes de demostración** (Vercel, Supabase, PostgreSQL y servicios asociados).
3. **Establece la especificación técnica de configuración para IIS, almacenamiento de comprobantes, control de sinónimos en SQL Server y plan de reversa operativa**.

---

## 2. Actualización de la Sección 2: Arquitectura e Infraestructura de Producción

> **Esta sección reemplaza formalmente y en su totalidad la Sección 2 de la Guía Técnica v1.0.**

### 2.1. Topología On-Premise (Escenario Único Aprobado)
La totalidad de la plataforma operará dentro de la red corporativa y centros de datos de **SAGRISA**, sin dependencia de proveedores externos de nube pública para la ejecución productiva.

```text
+-----------------------------------------------------------------------------------------+
|                              RED CORPORATIVA / LAN SAGRISA                              |
|                                                                                         |
|   [ Dispositivos Móviles / Navegadores ]                                                |
|             |                                                                           |
|             | HTTPS (Puerto 443 - TLS 1.3/1.2)                                          |
|             v                                                                           |
|   [ Servidor Web: Windows Server 2019/2022 + IIS 10+ ]                                  |
|     |                                                                                   |
|     +-- Sitio 1 (Puerto 443): PWA React / Vite (Archivos estáticos + public/web.config)  |
|     |     |                                                                             |
|     |     +-- Módulo ARR + URL Rewrite (Reverse Proxy): Redirección /api/* a backend    |
|     |                                                                                   |
|     +-- Sitio 2 (Puerto interno / Loopback): API ASP.NET Core (.NET 8)                  |
|           Application Pool: "No Managed Code" (Kestrel bajo ASP.NET Core Hosting Bundle)|
|             |                                                                           |
|             | TCP (Puerto 1433 - Autenticación Windows o SQL dedicada)                  |
|             v                                                                           |
|   [ Servidor de Base de Datos: Microsoft SQL Server 2019/2022 ]                         |
|     |-- Base Canónica: SAGRISA_PROD (Esquema dbo.*)                                     |
|     +-- Base Legacy:   Movil (Acceso a tablas históricas vía Sinónimos y Vistas)        |
|                                                                                         |
|   [ Almacenamiento Seguro de Archivos: Disco Local o SMB File Share ]                   |
|     +-- Ruta: D:\SagrisaStorage\Comprobantes\ (o \\Server\Share\Comprobantes)          |
+-----------------------------------------------------------------------------------------+
```

### 2.2. Componentes de la Infraestructura

| Componente | Plataforma Destino | Modalidad de Publicación | Justificación Técnica |
| :--- | :--- | :--- | :--- |
| **Frontend (PWA)** | Windows Server + IIS 10 | Sitio estático HTTPS | Entrega de bundle optimizado Vite con Service Worker y soporte offline. |
| **Backend (API)** | Windows Server + IIS 10 | IIS Out-of-Process / Kestrel | .NET 8 Hosting Bundle, app pool aislado sin código administrado. |
| **Base de Datos** | SQL Server 2019/2022 | Esquema canónico `dbo.*` | Motor transaccional interno, alta disponibilidad y respaldo corporativo. |
| **Storage de Archivos** | Disco local NTFS / SMB Share | Ruta física restringida | Almacenamiento seguro de firmas digitales y fotos de comprobantes. |

### 2.3. Dictamen sobre Opciones Cloud y Demo
* **Opción On-Premise Directa (Única Válida):** Cumple con la política estricta de residencia de datos, elimina costos recurrentes de licenciamiento en nube y aprovecha la infraestructura ya adquirida por SAGRISA.
* **Opciones en Nube (Azure / Vercel / Supabase) — Descartadas:**
  * Supabase y Vercel se utilizaron únicamente como infraestructura temporal de maqueta/demo para validación visual de pantallas. Quedan desmanteladas en su totalidad.
  * No se utilizará Azure en producción por restricciones contractuales y presupuestarias de SAGRISA.

---

## 3. Especificación Técnica de Configuración de IIS (`web.config`)

> **Corrección a la Sección 5.2:** El repositorio no contiene previamente `public/web.config`. Se define la plantilla oficial que debe incluirse en la compilación del frontend:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<configuration>
  <system.webServer>
    <!-- 1. Registro de tipos MIME para PWA -->
    <staticContent>
      <remove fileExtension=".webmanifest" />
      <mimeMap fileExtension=".webmanifest" mimeType="application/manifest+json" />
      <remove fileExtension=".json" />
      <mimeMap fileExtension=".json" mimeType="application/json" />
    </staticContent>

    <!-- 2. Reescritura para Single Page Application (React Router) -->
    <rewrite>
      <rules>
        <rule name="SPA Routes" stopProcessing="true">
          <match url=".*" />
          <conditions logicalGrouping="MatchAll">
            <add input="{REQUEST_FILENAME}" matchType="IsFile" negate="true" />
            <add input="{REQUEST_FILENAME}" matchType="IsDirectory" negate="true" />
            <add input="{REQUEST_URI}" pattern="^/api" negate="true" />
          </conditions>
          <action type="Rewrite" url="/" />
        </rule>
      </rules>
    </rewrite>

    <!-- 3. Encabezados de Seguridad y HSTS -->
    <httpProtocol>
      <customHeaders>
        <add name="X-Content-Type-Options" value="nosniff" />
        <add name="X-Frame-Options" value="SAMEORIGIN" />
        <add name="X-XSS-Protection" value="1; mode=block" />
        <add name="Referrer-Policy" value="strict-origin-when-cross-origin" />
      </customHeaders>
    </httpProtocol>
  </system.webServer>
</configuration>
```

---

## 4. Gestión de Almacenamiento de Comprobantes y Firmas

### 4.1. Arquitectura de Almacenamiento Físico
Para evitar dependencias con buckets de almacenamiento externo (S3/Azure Blob/Supabase Storage), el sistema adoptará un modelo de **almacenamiento desacoplado con rutas relativas**:

1. **Ruta Raíz Configurable:** Se define en `appsettings.json` la ruta absoluta base (soporta disco local o recurso compartido de red SMB):
   ```json
   "Storage": {
     "ComprobantesBasePath": "D:\\SagrisaStorage\\Comprobantes",
     "MaxFileSizeMb": 5,
     "AllowedExtensions": [ ".jpg", ".jpeg", ".png", ".pdf" ]
   }
   ```
2. **Persistencia en Base de Datos (Ruta Relativa):**
   * En la tabla de cobros se almacena exclusivamente la ruta virtual/relativa:  
     `cobros/{yyyy}/{MM}/{guid}.png`
   * Esto permite mover los archivos físicos entre discos, particiones o servidores NAS en el futuro sin necesidad de actualizar registros en la base de datos.
3. **Seguridad y Permisos del Sistema Operativo:**
   * La identidad del grupo de aplicaciones (`IIS AppPool\SagrisaApi` o la cuenta de servicio gMSA) debe contar con permisos NTFS de lectura, escritura y modificación sobre el directorio raíz.
   * La carpeta de comprobantes **no debe exponerse como directorio virtual público** en IIS.
4. **Endpoint Seguro de Recuperación:**
   * La visualización y descarga se realiza a través de un controlador autenticado (`GET /api/cobros/{id}/comprobante`), validando el token JWT y el rol del usuario solicitante antes de retornar el archivo por streaming.

---

## 5. Integración con Base Legacy (`Movil`) mediante Sinónimos y Permisos

Para solucionar la dependencia de las vistas de Directores (`04_perfil_directores_compatibility.sql`) con respecto a las tablas heredadas `TSAGClientesRegionales` y `TSAGMovilExistenciasLote`, se establecen dos directrices mandatorias:

### 5.1. Script de Creación de Sinónimos (`05_legacy_synonyms.sql`)
Se garantiza que la ejecución en bases limpias no falle verificando la existencia de los objetos:
```sql
-- Verificar existencia en base Movil y crear sinónimo en base canónica
IF OBJECT_ID(N'Movil.dbo.TSAGClientesRegionales') IS NOT NULL
   AND OBJECT_ID(N'dbo.TSAGClientesRegionales') IS NULL
BEGIN
    EXEC('CREATE SYNONYM dbo.TSAGClientesRegionales FOR Movil.dbo.TSAGClientesRegionales');
END;

IF OBJECT_ID(N'Movil.dbo.TSAGMovilExistenciasLote') IS NOT NULL
   AND OBJECT_ID(N'dbo.TSAGMovilExistenciasLote') IS NULL
BEGIN
    EXEC('CREATE SYNONYM dbo.TSAGMovilExistenciasLote FOR Movil.dbo.TSAGMovilExistenciasLote');
END;
```

### 5.2. Permisos Cruzados entre Bases de Datos (`06_app_login.sql`)
Dado que `CREATE SYNONYM` no propaga de forma automática el encadenamiento de propiedad (*ownership chaining*) entre bases distintas, se deben otorgar permisos de lectura explícitos al usuario de la API:
```sql
USE [Movil];
GRANT SELECT ON dbo.TSAGClientesRegionales TO [sagrisa_app];
GRANT SELECT ON dbo.TSAGMovilExistenciasLote TO [sagrisa_app];
```

---

## 6. Actualización del Plan de Reversa y Rollback Operativo

> **Esta especificación amplía y encabeza la tabla de contingencia de la Sección 9 de la Guía.**

| Nivel de Falla | Estrategia de Reversa (Rollback) | Criterio de Activación | Procedimiento Operativo |
| :--- | :--- | :--- | :--- |
| **Operación del Negocio (Crítico Día 1 a 7)** | **Operación Continua en Legacy (Movil):** La plataforma Movil actual se mantiene encendida y activa en paralelo durante toda la fase de piloto. | Bloqueo en levantamiento de pedidos o errores en aplicación de saldos > 60 min. | El equipo comercial y de cobranza continúa operando de inmediato en la aplicación Movil sin interrupción de la venta. |
| **Falla en Despliegue de Binarios** | **Restauración de Versión Previa en IIS:** Retorno al paquete compilado anterior mediante `app_offline.htm`. | Falla en inicio del proceso Kestrel (HTTP 500.30/500.31). | Activación de modo mantenimiento, restauración de carpeta binaria y reciclaje del App Pool. |
| **Inconsistencia de Esquema o Datos** | **Restauración de Backup SQL Server:** Restauración del archivo `.bak` generado previamente al cutover. | Corrupción de registros o falla en conciliación de saldos contables. | Detención de escrituras, restauración de backup previo al despliegue y validación con `99_validation.sql`. |

---

## 7. Ampliación del Checklist de Aceptación Pre-Producción (Sección 8)

Se incorporan **4 ítems de verificación mandatorios** a la lista de chequeo formal:

| # | Área | Elemento a Validar | Criterio de Aceptación / Verificación | Responsable |
| :---: | :--- | :--- | :--- | :--- |
| **13** | **Limpieza de Código** | Erradicación total de componentes de demo | Eliminación de `TestController`, `WebhooksController`, `SupabaseSyncService`, DTOs de webhooks y perfiles de despliegue Azure. La solución compila en limpio con 0 dependencias externas. | Desarrollo |
| **14** | **Compatibilidad BD** | Sinónimos y permisos en vistas gerenciales/directores | Ejecución exitosa de `05_legacy_synonyms.sql` y `06_app_login.sql`. Vistas de directores consultan sin errores de *"Invalid object name"* ni permisos denegados. | DBA / Desarrollo |
| **15** | **Concurrencia / Red** | Idempotencia en pedidos y cobros | Envío de cabecera `Idempotency-Key` desde frontend y restricción única sobre `client_request_id` en SQL Server. Reintentos por fallo de red no generan cobros ni pedidos duplicados. | Desarrollo / QA |
| **16** | **Almacenamiento** | Persistencia segura de firmas y comprobantes | Carga exitosa de archivos a la ruta configurable `Storage:ComprobantesBasePath`, persistencia de ruta relativa en BD y validación de permisos de escritura del App Pool. | Infraestructura / QA |

---

## 8. Entorno de Desarrollo Local Post-PostgreSQL

Para garantizar que el equipo de desarrollo pueda construir y probar localmente sin requerir una instalación pesada de SQL Server en sus estaciones de trabajo ni depender de PostgreSQL:
* Se habilita un entorno contenerizado estándar mediante `docker-compose.yml` en la raíz del backend:
  * Imagen: `mcr.microsoft.com/mssql/server:2022-latest`
  * Puerto expuesto: `14333:1433`
* Los proyectos de pruebas automatizadas (`Sagrisa.UnitTests`) utilizarán exclusivamente el proveedor **InMemory**, aislando los tests unitarios de cualquier dependencia de motor físico.

---

**Aprobado por:** Equipo de Arquitectura e Implementación  
**Distribución:** Mesa Técnica SAGRISA, Carlos, Equipo de Desarrollo e Infraestructura.
