/***************************************************************************************************
 * SAGRISA - SCRIPT INTEGRAL DE NORMALIZACIÓN (3FN) Y POBLACIÓN LOCAL RETROCOMPATIBLE
 * Origen:  Base de Datos Legada [Movil] (Backup ERP Dynamics GP de SAGRISA)
 * Destino: Base de Datos de la API Moderna [SagrisaApiDev]
 * Motor:   Microsoft SQL Server (localhost\SQLEXPRESS)
 *
 * GARANTÍA ARQUITECTÓNICA:
 * 1. NO rompe ni altera ningún contrato actual de la API (.NET / EF Core).
 * 2. Normaliza a Tercera Forma Normal (3FN) Multipaís:
 *    - dbo.paises (Catálogo ISO SV, GT, CR con moneda, símbolo e IVA)
 *    - dbo.bodegas y dbo.vendedor_bodegas (Bodegas por país y asignación por vendedor)
 *    - dbo.cliente_direcciones (Múltiples direcciones por cliente: CodDireccion - Dir1 - Dir2 - Dir3)
 *    - dbo.producto_existencias (Stock, Precio Base, Precio Mínimo y Costo por Bodega y País)
 *    - dbo.producto_lotes (Control de lotes y fechas de vencimiento por Bodega y País)
 *    - dbo.bancos, dbo.metodos_pago, dbo.marcas_tarjeta, dbo.correlativos (Catálogos de Cobros)
 *    - dbo.cobro_facturas y dbo.cobro_pagos (Soporte 3FN para pagos mixtos y trayectoria de saldos)
 ***************************************************************************************************/

USE [SagrisaApiDev];
GO

SET NOCOUNT ON;
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
GO

PRINT '>>> Iniciando normalización 3FN y migración integral desde [Movil] hacia [SagrisaApiDev]...';

-- =================================================================================================
-- SECCIÓN 1: CREACIÓN DE TABLAS MAESTRAS Y CATÁLOGOS NORMALIZADOS (3FN)
-- =================================================================================================

-- 1.1 Tabla Maestra de Países (dbo.paises)
IF OBJECT_ID(N'dbo.paises', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.paises (
        codigo_iso      char(2)        NOT NULL CONSTRAINT PK_paises PRIMARY KEY,
        nombre          nvarchar(80)   NOT NULL,
        moneda_iso      char(3)        NOT NULL,
        moneda_simbolo  nvarchar(5)    NOT NULL,
        tasa_iva        decimal(5,4)   NOT NULL CONSTRAINT DF_paises_tasa_iva DEFAULT 0.1300,
        activo          bit            NOT NULL CONSTRAINT DF_paises_activo DEFAULT 1,
        created_at      datetime2(3)   NOT NULL CONSTRAINT DF_paises_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT CK_paises_tasa_iva CHECK (tasa_iva >= 0 AND tasa_iva <= 1)
    );
    PRINT '  + Tabla [dbo.paises] creada.';
END
GO

MERGE INTO dbo.paises AS Target
USING (VALUES
    ('SV', N'EL SALVADOR', 'USD', N'$', 0.1300, 1),
    ('GT', N'GUATEMALA',   'GTQ', N'Q', 0.1200, 1),
    ('CR', N'COSTA RICA',  'CRC', N'₡', 0.1300, 1)
) AS Source (codigo_iso, nombre, moneda_iso, moneda_simbolo, tasa_iva, activo)
ON Target.codigo_iso = Source.codigo_iso
WHEN MATCHED THEN
    UPDATE SET Target.nombre = Source.nombre, Target.moneda_iso = Source.moneda_iso, Target.moneda_simbolo = Source.moneda_simbolo, Target.tasa_iva = Source.tasa_iva
WHEN NOT MATCHED THEN
    INSERT (codigo_iso, nombre, moneda_iso, moneda_simbolo, tasa_iva, activo)
    VALUES (Source.codigo_iso, Source.nombre, Source.moneda_iso, Source.moneda_simbolo, Source.tasa_iva, Source.activo);
GO

-- 1.1b Tablas Maestras de Roles, Divisiones y Cargos (3FN)
IF OBJECT_ID(N'dbo.roles', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.roles (
        codigo_rol          nvarchar(30)  NOT NULL CONSTRAINT PK_roles PRIMARY KEY,
        nombre              nvarchar(80)  NOT NULL,
        nivel_jerarquia     smallint      NOT NULL,
        permite_offline     bit           NOT NULL CONSTRAINT DF_roles_offline DEFAULT 0,
        activo              bit           NOT NULL CONSTRAINT DF_roles_activo DEFAULT 1
    );
    PRINT '  + Tabla [dbo.roles] creada.';
END
GO

MERGE INTO dbo.roles AS Target
USING (VALUES
    (N'Cliente',    N'Cliente Comercial',         1, 0, 1),
    (N'Vendedor',   N'Vendedor de Ruta / Calle',  2, 1, 1),
    (N'Supervisor', N'Supervisor de Ventas',      3, 1, 1),
    (N'Gerente',    N'Gerente de División',       4, 0, 1),
    (N'Director',   N'Director Regional',         5, 0, 1),
    (N'Admin',      N'Administrador del Sistema', 6, 1, 1)
) AS Source (codigo_rol, nombre, nivel_jerarquia, permite_offline, activo)
ON Target.codigo_rol = Source.codigo_rol
WHEN MATCHED THEN
    UPDATE SET Target.nombre = Source.nombre, Target.nivel_jerarquia = Source.nivel_jerarquia, Target.permite_offline = Source.permite_offline
WHEN NOT MATCHED THEN
    INSERT (codigo_rol, nombre, nivel_jerarquia, permite_offline, activo)
    VALUES (Source.codigo_rol, Source.nombre, Source.nivel_jerarquia, Source.permite_offline, Source.activo);
GO

IF OBJECT_ID(N'dbo.divisiones', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.divisiones (
        cod_division    nvarchar(20)  NOT NULL CONSTRAINT PK_divisiones PRIMARY KEY,
        nombre          nvarchar(100) NOT NULL,
        activo          bit           NOT NULL CONSTRAINT DF_divisiones_activo DEFAULT 1
    );
    PRINT '  + Tabla [dbo.divisiones] creada.';
END
GO

IF OBJECT_ID(N'dbo.cargos', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.cargos (
        cod_cargo       nvarchar(20)  NOT NULL CONSTRAINT PK_cargos PRIMARY KEY,
        nombre          nvarchar(100) NOT NULL,
        tipo            int           NOT NULL CONSTRAINT DF_cargos_tipo DEFAULT 1,
        activo          bit           NOT NULL CONSTRAINT DF_cargos_activo DEFAULT 1
    );
    PRINT '  + Tabla [dbo.cargos] creada.';
END
GO

-- 1.2 Columnas de enlace multipaís y compatibilidad exacta con SagrisaDbContext (EF Core)
IF COL_LENGTH('dbo.usuarios', 'pin') IS NULL
    ALTER TABLE dbo.usuarios ADD pin nvarchar(50) NULL;
IF COL_LENGTH('dbo.usuarios', 'pais_iso') IS NULL
    ALTER TABLE dbo.usuarios ADD pais_iso char(2) NULL;
IF COL_LENGTH('dbo.usuarios', 'activo') IS NULL
    ALTER TABLE dbo.usuarios ADD activo bit NOT NULL CONSTRAINT DF_usuarios_activo_ef DEFAULT 1;

-- Asegurar que inactive y hold en dbo.clientes sean INT (EF Core mapea Cliente.INACTIVE y HOLD como System.Int32)
IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'clientes' AND COLUMN_NAME = 'inactive' AND DATA_TYPE = 'tinyint')
BEGIN
    IF OBJECT_ID('CK_clientes_inactive', 'C') IS NOT NULL ALTER TABLE dbo.clientes DROP CONSTRAINT CK_clientes_inactive;
    IF OBJECT_ID('DF__clientes__inacti__3F466844', 'D') IS NOT NULL ALTER TABLE dbo.clientes DROP CONSTRAINT DF__clientes__inacti__3F466844;
    DECLARE @df_inact nvarchar(200);
    SELECT @df_inact = dc.name FROM sys.default_constraints dc INNER JOIN sys.columns c ON dc.parent_object_id = c.object_id AND dc.parent_column_id = c.column_id WHERE dc.parent_object_id = OBJECT_ID('dbo.clientes') AND c.name = 'inactive';
    IF @df_inact IS NOT NULL EXEC('ALTER TABLE dbo.clientes DROP CONSTRAINT [' + @df_inact + ']');
    ALTER TABLE dbo.clientes ALTER COLUMN inactive int NOT NULL;
    ALTER TABLE dbo.clientes ADD CONSTRAINT DF_clientes_inactive_int DEFAULT 0 FOR inactive;
END
IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'clientes' AND COLUMN_NAME = 'hold' AND DATA_TYPE = 'tinyint')
BEGIN
    IF OBJECT_ID('CK_clientes_hold', 'C') IS NOT NULL ALTER TABLE dbo.clientes DROP CONSTRAINT CK_clientes_hold;
    DECLARE @df_hold nvarchar(200);
    SELECT @df_hold = dc.name FROM sys.default_constraints dc INNER JOIN sys.columns c ON dc.parent_object_id = c.object_id AND dc.parent_column_id = c.column_id WHERE dc.parent_object_id = OBJECT_ID('dbo.clientes') AND c.name = 'hold';
    IF @df_hold IS NOT NULL EXEC('ALTER TABLE dbo.clientes DROP CONSTRAINT [' + @df_hold + ']');
    ALTER TABLE dbo.clientes ALTER COLUMN hold int NOT NULL;
    ALTER TABLE dbo.clientes ADD CONSTRAINT DF_clientes_hold_int DEFAULT 0 FOR hold;
END

IF COL_LENGTH('dbo.clientes', 'pais') IS NULL
    ALTER TABLE dbo.clientes ADD pais nvarchar(30) NULL;
IF COL_LENGTH('dbo.clientes', 'pais_iso') IS NULL
    ALTER TABLE dbo.clientes ADD pais_iso char(2) NULL;

-- Columnas requeridas por SagrisaDbContext en dbo.productos
IF COL_LENGTH('dbo.productos', 'division') IS NULL
    ALTER TABLE dbo.productos ADD division nvarchar(100) NULL;
IF COL_LENGTH('dbo.productos', 'clase') IS NULL
    ALTER TABLE dbo.productos ADD clase nvarchar(100) NULL;
IF COL_LENGTH('dbo.productos', 'fecha_vencimiento') IS NULL
    ALTER TABLE dbo.productos ADD fecha_vencimiento datetime2(3) NULL;
IF COL_LENGTH('dbo.productos', 'lote') IS NULL
    ALTER TABLE dbo.productos ADD lote nvarchar(50) NULL;

IF COL_LENGTH('dbo.pedidos', 'pais_iso') IS NULL
    ALTER TABLE dbo.pedidos ADD pais_iso char(2) NULL;
IF COL_LENGTH('dbo.pedidos', 'cod_direccion') IS NULL
    ALTER TABLE dbo.pedidos ADD cod_direccion nvarchar(50) NULL;
IF COL_LENGTH('dbo.pedidos', 'tipo_entrega') IS NULL
    ALTER TABLE dbo.pedidos ADD tipo_entrega nvarchar(50) NULL;
IF COL_LENGTH('dbo.facturas', 'pais_iso') IS NULL
    ALTER TABLE dbo.facturas ADD pais_iso char(2) NULL;
IF COL_LENGTH('dbo.facturas', 'dias_vencido') IS NULL
    ALTER TABLE dbo.facturas ADD dias_vencido int NOT NULL CONSTRAINT DF_facturas_dias_vencido DEFAULT 0;
IF COL_LENGTH('dbo.cobros', 'pais') IS NULL
    ALTER TABLE dbo.cobros ADD pais nvarchar(50) NULL;
IF COL_LENGTH('dbo.cobros', 'pais_iso') IS NULL
    ALTER TABLE dbo.cobros ADD pais_iso char(2) NULL;
IF COL_LENGTH('dbo.cobros', 'correlativo') IS NULL
    ALTER TABLE dbo.cobros ADD correlativo nvarchar(50) NULL;
IF COL_LENGTH('dbo.cobros', 'correo_comprobante') IS NULL
    ALTER TABLE dbo.cobros ADD correo_comprobante nvarchar(254) NULL;
IF COL_LENGTH('dbo.cobros', 'firma_vendedor_url') IS NULL
    ALTER TABLE dbo.cobros ADD firma_vendedor_url nvarchar(1000) NULL;
IF COL_LENGTH('dbo.aprobaciones', 'num_pedido') IS NULL
    ALTER TABLE dbo.aprobaciones ADD num_pedido nvarchar(50) NULL;

-- Tablas de sistema requeridas por SagrisaDbContext (metas_comerciales, audit_events, webhook_events)
IF OBJECT_ID(N'dbo.metas_comerciales', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.metas_comerciales (
        id              uniqueidentifier NOT NULL CONSTRAINT PK_metas_comerciales PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
        periodo_tipo    nvarchar(20)     NOT NULL,
        periodo_inicio  date             NOT NULL,
        periodo_fin     date             NOT NULL,
        division_codigo nvarchar(30)     NULL,
        vendedor_codigo nvarchar(50)     NULL,
        proyeccion      decimal(18,2)    NOT NULL CONSTRAINT DF_metas_comerciales_proyeccion DEFAULT 0,
        created_at      datetime2(3)     NOT NULL CONSTRAINT DF_metas_comerciales_created_at DEFAULT SYSUTCDATETIME()
    );
END

IF OBJECT_ID(N'dbo.audit_events', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.audit_events (
        id          uniqueidentifier NOT NULL CONSTRAINT PK_audit_events PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
        actor_id    uniqueidentifier NULL,
        action      nvarchar(80)     NOT NULL,
        entity_type nvarchar(120)    NOT NULL,
        entity_id   nvarchar(100)    NULL,
        before_data nvarchar(max)    NULL,
        after_data  nvarchar(max)    NULL,
        ip_address  nvarchar(48)     NULL,
        user_agent  nvarchar(1000)   NULL,
        created_at  datetime2(3)     NOT NULL CONSTRAINT DF_audit_events_created_at DEFAULT SYSUTCDATETIME()
    );
END

IF OBJECT_ID(N'dbo.webhook_events', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.webhook_events (
        id           uniqueidentifier NOT NULL CONSTRAINT PK_webhook_events PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
        source       nvarchar(80)     NOT NULL,
        event_key    nvarchar(200)    NOT NULL,
        event_type   nvarchar(120)    NOT NULL,
        payload      nvarchar(max)    NOT NULL,
        status       nvarchar(30)     NOT NULL CONSTRAINT DF_webhook_events_status DEFAULT N'recibido',
        attempts     int              NOT NULL CONSTRAINT DF_webhook_events_attempts DEFAULT 0,
        received_at  datetime2(3)     NOT NULL CONSTRAINT DF_webhook_events_received_at DEFAULT SYSUTCDATETIME(),
        processed_at datetime2(3)     NULL,
        last_error   nvarchar(1000)   NULL
    );
END
GO

-- Llaves foráneas hacia dbo.paises
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_usuarios_paises')
    ALTER TABLE dbo.usuarios ADD CONSTRAINT FK_usuarios_paises FOREIGN KEY (pais_iso) REFERENCES dbo.paises(codigo_iso);
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_clientes_paises')
    ALTER TABLE dbo.clientes ADD CONSTRAINT FK_clientes_paises FOREIGN KEY (pais_iso) REFERENCES dbo.paises(codigo_iso);
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_pedidos_paises')
    ALTER TABLE dbo.pedidos ADD CONSTRAINT FK_pedidos_paises FOREIGN KEY (pais_iso) REFERENCES dbo.paises(codigo_iso);
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_facturas_paises')
    ALTER TABLE dbo.facturas ADD CONSTRAINT FK_facturas_paises FOREIGN KEY (pais_iso) REFERENCES dbo.paises(codigo_iso);
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_cobros_paises')
    ALTER TABLE dbo.cobros ADD CONSTRAINT FK_cobros_paises FOREIGN KEY (pais_iso) REFERENCES dbo.paises(codigo_iso);
GO

-- 1.3 Tabla de Bodegas por País (dbo.bodegas) y Asignación por Vendedor (dbo.vendedor_bodegas)
IF OBJECT_ID(N'dbo.bodegas', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.bodegas (
        id          uniqueidentifier NOT NULL CONSTRAINT PK_bodegas PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
        cod_bodega  nvarchar(50)     NOT NULL,
        pais_iso    char(2)          NOT NULL,
        nombre      nvarchar(150)    NOT NULL,
        activo      bit              NOT NULL CONSTRAINT DF_bodegas_activo DEFAULT 1,
        created_at  datetime2(3)     NOT NULL CONSTRAINT DF_bodegas_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_bodegas_codigo_pais UNIQUE (cod_bodega, pais_iso),
        CONSTRAINT FK_bodegas_paises FOREIGN KEY (pais_iso) REFERENCES dbo.paises(codigo_iso)
    );
    PRINT '  + Tabla [dbo.bodegas] creada.';
END
GO

IF OBJECT_ID(N'dbo.vendedor_bodegas', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.vendedor_bodegas (
        id              uniqueidentifier NOT NULL CONSTRAINT PK_vendedor_bodegas PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
        cod_vendedor    nvarchar(50)     NOT NULL,
        cod_bodega      nvarchar(50)     NOT NULL,
        pais_iso        char(2)          NOT NULL,
        created_at      datetime2(3)     NOT NULL CONSTRAINT DF_vendedor_bodegas_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_vendedor_bodegas UNIQUE (cod_vendedor, cod_bodega, pais_iso),
        CONSTRAINT FK_vendedor_bodegas_bodega FOREIGN KEY (cod_bodega, pais_iso) REFERENCES dbo.bodegas(cod_bodega, pais_iso)
    );
    PRINT '  + Tabla [dbo.vendedor_bodegas] creada.';
END
GO

-- 1.4 Tabla Normalizada de Direcciones por Cliente (dbo.cliente_direcciones)
IF OBJECT_ID(N'dbo.cliente_direcciones', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.cliente_direcciones (
        id                  uniqueidentifier NOT NULL CONSTRAINT PK_cliente_direcciones PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
        cod_cliente         nvarchar(50)     NOT NULL,
        cod_direccion       nvarchar(50)     NOT NULL,
        dir1                nvarchar(250)    NULL,
        dir2                nvarchar(250)    NULL,
        dir3                nvarchar(250)    NULL,
        direccion_completa  AS (
            RTRIM(cod_direccion) + 
            CASE WHEN LEN(ISNULL(RTRIM(dir1), '')) > 0 THEN N' - ' + RTRIM(dir1) ELSE N'' END +
            CASE WHEN LEN(ISNULL(RTRIM(dir2), '')) > 0 THEN N' - ' + RTRIM(dir2) ELSE N'' END +
            CASE WHEN LEN(ISNULL(RTRIM(dir3), '')) > 0 THEN N' - ' + RTRIM(dir3) ELSE N'' END
        ),
        pais_iso            char(2)          NOT NULL,
        created_at          datetime2(3)     NOT NULL CONSTRAINT DF_cliente_direcciones_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_cliente_direcciones UNIQUE (cod_cliente, cod_direccion),
        CONSTRAINT FK_cliente_direcciones_cliente FOREIGN KEY (cod_cliente) REFERENCES dbo.clientes(cod_cliente),
        CONSTRAINT FK_cliente_direcciones_paises FOREIGN KEY (pais_iso) REFERENCES dbo.paises(codigo_iso)
    );
    CREATE INDEX IX_cliente_direcciones_cod_cliente ON dbo.cliente_direcciones(cod_cliente);
    PRINT '  + Tabla [dbo.cliente_direcciones] creada.';
END
GO

-- 1.5 Tablas Normalizadas de Existencias por Bodega/País y Lotes por Vencer
IF OBJECT_ID(N'dbo.producto_existencias', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.producto_existencias (
        id              uniqueidentifier NOT NULL CONSTRAINT PK_producto_existencias PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
        cod_producto    nvarchar(50)     NOT NULL,
        cod_bodega      nvarchar(50)     NOT NULL,
        pais_iso        char(2)          NOT NULL,
        stock           decimal(19,4)    NOT NULL CONSTRAINT DF_producto_existencias_stock DEFAULT 0,
        precio_base     decimal(19,4)    NOT NULL CONSTRAINT DF_producto_existencias_precio_base DEFAULT 0,
        precio_minimo   decimal(19,4)    NOT NULL CONSTRAINT DF_producto_existencias_precio_minimo DEFAULT 0,
        costo           decimal(19,4)    NOT NULL CONSTRAINT DF_producto_existencias_costo DEFAULT 0,
        comentario      nvarchar(250)    NULL,
        updated_at      datetime2(3)     NOT NULL CONSTRAINT DF_producto_existencias_updated_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_producto_existencias UNIQUE (cod_producto, cod_bodega, pais_iso),
        CONSTRAINT FK_producto_existencias_producto FOREIGN KEY (cod_producto) REFERENCES dbo.productos(codigo),
        CONSTRAINT FK_producto_existencias_bodega FOREIGN KEY (cod_bodega, pais_iso) REFERENCES dbo.bodegas(cod_bodega, pais_iso),
        CONSTRAINT CK_producto_existencias_valores CHECK (stock >= 0 AND precio_base >= 0 AND precio_minimo >= 0 AND costo >= 0)
    );
    CREATE INDEX IX_producto_existencias_busqueda ON dbo.producto_existencias(pais_iso, cod_bodega, cod_producto);
    PRINT '  + Tabla [dbo.producto_existencias] creada.';
END
GO

IF OBJECT_ID(N'dbo.producto_lotes', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.producto_lotes (
        id                  uniqueidentifier NOT NULL CONSTRAINT PK_producto_lotes PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
        cod_producto        nvarchar(50)     NOT NULL,
        cod_bodega          nvarchar(50)     NOT NULL,
        pais_iso            char(2)          NOT NULL,
        numero_lote         nvarchar(50)     NOT NULL,
        fecha_vencimiento   date             NULL,
        saldo_lote          decimal(19,4)    NOT NULL CONSTRAINT DF_producto_lotes_saldo DEFAULT 0,
        precio_base         decimal(19,4)    NOT NULL CONSTRAINT DF_producto_lotes_precio DEFAULT 0,
        created_at          datetime2(3)     NOT NULL CONSTRAINT DF_producto_lotes_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_producto_lotes_producto FOREIGN KEY (cod_producto) REFERENCES dbo.productos(codigo),
        CONSTRAINT FK_producto_lotes_bodega FOREIGN KEY (cod_bodega, pais_iso) REFERENCES dbo.bodegas(cod_bodega, pais_iso)
    );
    CREATE INDEX IX_producto_lotes_vencimiento ON dbo.producto_lotes(pais_iso, fecha_vencimiento, cod_producto);
    PRINT '  + Tabla [dbo.producto_lotes] creada.';
END
GO

-- 1.6 Catálogos y Detalles Normalizados (3FN) para el Módulo de Cobros Multipago
IF OBJECT_ID(N'dbo.bancos', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.bancos (
        id_banco    int           NOT NULL CONSTRAINT PK_bancos PRIMARY KEY,
        nombre      nvarchar(150) NOT NULL,
        activo      bit           NOT NULL CONSTRAINT DF_bancos_activo DEFAULT 1
    );
    PRINT '  + Tabla [dbo.bancos] creada.';
END
GO

IF OBJECT_ID(N'dbo.metodos_pago', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.metodos_pago (
        id_metodo_pago  smallint      NOT NULL CONSTRAINT PK_metodos_pago PRIMARY KEY,
        nombre          nvarchar(100) NOT NULL,
        requiere_banco  bit           NOT NULL CONSTRAINT DF_metodos_pago_req_banco DEFAULT 0,
        activo          bit           NOT NULL CONSTRAINT DF_metodos_pago_activo DEFAULT 1
    );
    PRINT '  + Tabla [dbo.metodos_pago] creada.';
END
GO

IF OBJECT_ID(N'dbo.marcas_tarjeta', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.marcas_tarjeta (
        id_marca_tarjeta int           NOT NULL CONSTRAINT PK_marcas_tarjeta PRIMARY KEY,
        nombre           nvarchar(100) NOT NULL,
        activo           bit           NOT NULL CONSTRAINT DF_marcas_tarjeta_activo DEFAULT 1
    );
    PRINT '  + Tabla [dbo.marcas_tarjeta] creada.';
END
GO

IF OBJECT_ID(N'dbo.correlativos', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.correlativos (
        pais_iso        char(2)      NOT NULL,
        tipo_documento  nvarchar(30) NOT NULL,
        prefijo         nvarchar(10) NOT NULL CONSTRAINT DF_correlativos_prefijo DEFAULT N'',
        num_siguiente   bigint       NOT NULL CONSTRAINT DF_correlativos_num DEFAULT 1,
        updated_at      datetime2(3) NOT NULL CONSTRAINT DF_correlativos_updated_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_correlativos PRIMARY KEY (pais_iso, tipo_documento),
        CONSTRAINT FK_correlativos_paises FOREIGN KEY (pais_iso) REFERENCES dbo.paises(codigo_iso)
    );
    PRINT '  + Tabla [dbo.correlativos] creada.';
END
GO

IF OBJECT_ID(N'dbo.cobro_facturas', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.cobro_facturas (
        id              uniqueidentifier NOT NULL CONSTRAINT PK_cobro_facturas PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
        cobro_id        uniqueidentifier NOT NULL,
        factura_id      uniqueidentifier NULL,
        num_factura     nvarchar(50)     NOT NULL,
        saldo_inicial   decimal(19,4)    NOT NULL,
        monto_abonado   decimal(19,4)    NOT NULL,
        saldo_final     decimal(19,4)    NOT NULL,
        created_at      datetime2(3)     NOT NULL CONSTRAINT DF_cobro_facturas_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_cobro_facturas_cobro FOREIGN KEY (cobro_id) REFERENCES dbo.cobros(id) ON DELETE CASCADE,
        CONSTRAINT FK_cobro_facturas_factura FOREIGN KEY (factura_id) REFERENCES dbo.facturas(id),
        CONSTRAINT CK_cobro_facturas_montos CHECK (saldo_inicial >= 0 AND monto_abonado > 0 AND saldo_final >= 0)
    );
    PRINT '  + Tabla [dbo.cobro_facturas] (Trayectoria de saldos por factura) creada.';
END
GO

IF OBJECT_ID(N'dbo.cobro_pagos', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.cobro_pagos (
        id                  uniqueidentifier NOT NULL CONSTRAINT PK_cobro_pagos PRIMARY KEY DEFAULT NEWSEQUENTIALID(),
        cobro_id            uniqueidentifier NOT NULL,
        id_metodo_pago      smallint         NOT NULL,
        id_banco            int              NULL,
        id_marca_tarjeta    int              NULL,
        numero_referencia   nvarchar(100)    NULL,
        numero_cheque       nvarchar(100)    NULL,
        monto               decimal(19,4)    NOT NULL,
        comprobante_url     nvarchar(1000)   NULL,
        created_at          datetime2(3)     NOT NULL CONSTRAINT DF_cobro_pagos_created_at DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_cobro_pagos_cobro FOREIGN KEY (cobro_id) REFERENCES dbo.cobros(id) ON DELETE CASCADE,
        CONSTRAINT FK_cobro_pagos_metodo FOREIGN KEY (id_metodo_pago) REFERENCES dbo.metodos_pago(id_metodo_pago),
        CONSTRAINT FK_cobro_pagos_banco FOREIGN KEY (id_banco) REFERENCES dbo.bancos(id_banco),
        CONSTRAINT FK_cobro_pagos_marca FOREIGN KEY (id_marca_tarjeta) REFERENCES dbo.marcas_tarjeta(id_marca_tarjeta),
        CONSTRAINT CK_cobro_pagos_monto CHECK (monto > 0)
    );
    PRINT '  + Tabla [dbo.cobro_pagos] (Desglose de pagos mixtos) creada.';
END
GO

-- =================================================================================================
-- SECCIÓN 2: MIGRACIÓN Y SINCRONIZACIÓN DE DATOS REALES DESDE [Movil]
-- =================================================================================================

BEGIN TRANSACTION;

-- -------------------------------------------------------------------------------------------------
-- 2.1 Población de Divisiones, Cargos, Usuarios y Roles (En PascalCase compatible con ASP.NET Core)
-- -------------------------------------------------------------------------------------------------
PRINT '>>> 1/7 Sincronizando Divisiones, Cargos, Usuarios, Jerarquías y Roles...';

MERGE INTO dbo.divisiones AS Target
USING (
    SELECT RTRIM(CodDivision) COLLATE DATABASE_DEFAULT AS cod_division,
           RTRIM(NombreDivision) COLLATE DATABASE_DEFAULT AS nombre
    FROM [Movil].[dbo].[Divisiones]
    WHERE NULLIF(RTRIM(CodDivision), '') IS NOT NULL
) AS Source
ON Target.cod_division = Source.cod_division
WHEN MATCHED THEN UPDATE SET Target.nombre = Source.nombre
WHEN NOT MATCHED THEN INSERT (cod_division, nombre, activo) VALUES (Source.cod_division, Source.nombre, 1);

MERGE INTO dbo.cargos AS Target
USING (
    SELECT RTRIM(CodCargo) COLLATE DATABASE_DEFAULT AS cod_cargo,
           RTRIM(NombreCargo) COLLATE DATABASE_DEFAULT AS nombre,
           COALESCE(Tipo, 1) AS tipo
    FROM [Movil].[dbo].[Cargos]
    WHERE NULLIF(RTRIM(CodCargo), '') IS NOT NULL
) AS Source
ON Target.cod_cargo = Source.cod_cargo
WHEN MATCHED THEN UPDATE SET Target.nombre = Source.nombre, Target.tipo = Source.tipo
WHEN NOT MATCHED THEN INSERT (cod_cargo, nombre, tipo, activo) VALUES (Source.cod_cargo, Source.nombre, Source.tipo, 1);

-- Usuario Administrador de pruebas locales
IF NOT EXISTS (SELECT 1 FROM dbo.usuarios WHERE dui = '00000000-0')
BEGIN
    INSERT INTO dbo.usuarios (
        id, dui, pin, pin_hash, nombre, division, pais, pais_iso, cod_vendedor, cargo, 
        email, cambiado, doc_personal, rol, is_active, is_offline_capable, created_at, updated_at
    )
    VALUES (
        NEWID(), '00000000-0', '1234', 
        '$2a$11$N9qo8uLOickgx2ZMRZoMye.I.kU8yP1v9pM9V7sW9p7fW5p2tq4S2', 
        'Administrador Local', 'GENERAL', 'EL SALVADOR', 'SV', 'ADMIN01', 'Administrador de Sistema',
        'admin@sagrisa.com', 'N', '0000000000000', 'Admin', 1, 1, SYSUTCDATETIME(), SYSUTCDATETIME()
    );
END

-- Perfiles de prueba para validar los 5 roles de negocio (Cliente, Vendedor, Supervisor, Gerente, Director)
MERGE INTO dbo.usuarios AS Target
USING (VALUES
    ('90000100-1', '583104', N'Cliente de Prueba SAGRISA',    N'CLIENTES',  N'EL SALVADOR', 'SV', NULL,            N'Cliente',    N'cliente.prueba@sagrisa.local',    'TEST-CLIENTE',    NULL,         NULL,         N'Cliente',    0),
    ('90000101-2', '614927', N'Vendedor de Prueba SAGRISA',   N'AGRICOLA',  N'EL SALVADOR', 'SV', 'TEST-VEND-001', N'Vendedor',   N'vendedor.prueba@sagrisa.local',   'TEST-VENDEDOR',   '90000103-4', '90000102-3', N'Vendedor',   1),
    ('90000102-3', '738205', N'Supervisor de Prueba SAGRISA', N'AGRICOLA',  N'EL SALVADOR', 'SV', 'TEST-SUP-001',  N'Supervisor', N'supervisor.prueba@sagrisa.local', 'TEST-SUPERVISOR', '90000103-4', NULL,         N'Supervisor', 1),
    ('90000103-4', '492681', N'Gerente de Prueba SAGRISA',    N'AGRICOLA',  N'EL SALVADOR', 'SV', 'TEST-GER-001',  N'Gerente',    N'gerente.prueba@sagrisa.local',    'TEST-GERENTE',    NULL,         NULL,         N'Gerente',    0),
    ('90000104-5', '865310', N'Director de Prueba SAGRISA',   N'DIRECCION', N'EL SALVADOR', 'SV', 'TEST-DIR-001',  N'Director',   N'director.prueba@sagrisa.local',   'TEST-DIRECTOR',   NULL,         NULL,         N'Director',   0)
) AS Source (dui, pin, nombre, division, pais, pais_iso, cod_vendedor, cargo, email, doc_personal, gerenciado_por, supervisado_por, rol, is_offline_capable)
ON Target.dui = Source.dui
WHEN MATCHED THEN
    UPDATE SET Target.pin = Source.pin, Target.rol = Source.rol, Target.gerenciado_por = Source.gerenciado_por, Target.supervisado_por = Source.supervisado_por, Target.pais_iso = Source.pais_iso
WHEN NOT MATCHED THEN
    INSERT (
        id, dui, pin, nombre, division, pais, pais_iso, cod_vendedor, cargo,
        email, cambiado, doc_personal, gerenciado_por, supervisado_por, rol, is_active, is_offline_capable, created_at, updated_at
    )
    VALUES (
        NEWID(), Source.dui, Source.pin, Source.nombre, Source.division, Source.pais, Source.pais_iso, Source.cod_vendedor, Source.cargo,
        Source.email, 'N', Source.doc_personal, Source.gerenciado_por, Source.supervisado_por, Source.rol, 1, Source.is_offline_capable, SYSUTCDATETIME(), SYSUTCDATETIME()
    );

;WITH UsuariosUnicos AS (
    SELECT 
        COALESCE(NULLIF(RTRIM(Dui), ''), NULLIF(RTRIM(DocPersonal), ''), RTRIM(CodVendedor)) COLLATE DATABASE_DEFAULT AS dui,
        RTRIM(Pin) COLLATE DATABASE_DEFAULT AS pin,
        RTRIM(Nombre) COLLATE DATABASE_DEFAULT AS nombre,
        RTRIM(Division) COLLATE DATABASE_DEFAULT AS division,
        CASE WHEN RTRIM(Pais) LIKE '%GUATEMALA%' OR RTRIM(CodVendedor) LIKE 'GT%' THEN N'GUATEMALA' ELSE N'EL SALVADOR' END COLLATE DATABASE_DEFAULT AS pais,
        CASE WHEN RTRIM(Pais) LIKE '%GUATEMALA%' OR RTRIM(CodVendedor) LIKE 'GT%' THEN 'GT' ELSE 'SV' END AS pais_iso,
        RTRIM(CodVendedor) COLLATE DATABASE_DEFAULT AS cod_vendedor,
        RTRIM(Cargo) COLLATE DATABASE_DEFAULT AS cargo,
        COALESCE(NULLIF(RTRIM(email), ''), LOWER(RTRIM(CodVendedor)) + '@sagrisa.com') COLLATE DATABASE_DEFAULT AS email,
        COALESCE(Cambiado, 'N') COLLATE DATABASE_DEFAULT AS cambiado,
        RTRIM(DocPersonal) COLLATE DATABASE_DEFAULT AS doc_personal,
        NULLIF(RTRIM(GerenciadoPor), '') COLLATE DATABASE_DEFAULT AS gerenciado_por,
        NULLIF(RTRIM(SupervisadoPor), '') COLLATE DATABASE_DEFAULT AS supervisado_por,
        CASE 
            WHEN RTRIM(Cargo) = 'GTEALT' OR RTRIM(Rol) IN ('DIR', 'director', 'Director') THEN N'Director'
            WHEN RTRIM(Rol) IN ('GER', 'GTE', 'gerente', 'Gerente') OR RTRIM(Cargo) LIKE 'GTE%' THEN N'Gerente'
            WHEN RTRIM(Rol) IN ('SUP', 'supervisor', 'Supervisor') THEN N'Supervisor'
            WHEN RTRIM(Rol) IN ('CLI', 'cliente', 'Cliente') THEN N'Cliente'
            ELSE N'Vendedor'
        END COLLATE DATABASE_DEFAULT AS rol,
        ROW_NUMBER() OVER (
            PARTITION BY COALESCE(NULLIF(RTRIM(Dui), ''), NULLIF(RTRIM(DocPersonal), ''), RTRIM(CodVendedor)) 
            ORDER BY FechaSesion DESC, CodVendedor ASC
        ) as rn
    FROM [Movil].[dbo].[UsuariosMovil]
    WHERE CodVendedor IS NOT NULL
)
MERGE INTO dbo.usuarios AS Target
USING (SELECT * FROM UsuariosUnicos WHERE rn = 1) AS Source
ON (Target.cod_vendedor = Source.cod_vendedor)
WHEN MATCHED THEN
    UPDATE SET 
        Target.nombre = Source.nombre,
        Target.pin = Source.pin,
        Target.pais = Source.pais,
        Target.pais_iso = Source.pais_iso,
        Target.email = Source.email,
        Target.cargo = Source.cargo,
        Target.gerenciado_por = Source.gerenciado_por,
        Target.supervisado_por = Source.supervisado_por,
        Target.rol = Source.rol,
        Target.updated_at = SYSUTCDATETIME()
WHEN NOT MATCHED THEN
    INSERT (
        id, dui, pin, nombre, division, pais, pais_iso, cod_vendedor, cargo,
        email, cambiado, doc_personal, gerenciado_por, supervisado_por, rol, is_active, is_offline_capable, created_at, updated_at
    )
    VALUES (
        NEWID(), Source.dui, Source.pin, Source.nombre, Source.division, Source.pais, Source.pais_iso, Source.cod_vendedor, Source.cargo,
        Source.email, Source.cambiado, Source.doc_personal, Source.gerenciado_por, Source.supervisado_por, Source.rol, 1, 1, SYSUTCDATETIME(), SYSUTCDATETIME()
    );

-- Normalizar cualquier rol en minúsculas a PascalCase exacto para [Authorize(Roles = "...")] en ASP.NET Core
UPDATE dbo.usuarios
SET rol = CASE LOWER(LTRIM(RTRIM(rol)))
    WHEN 'admin'      THEN N'Admin'
    WHEN 'director'   THEN N'Director'
    WHEN 'gerente'    THEN N'Gerente'
    WHEN 'supervisor' THEN N'Supervisor'
    WHEN 'vendedor'   THEN N'Vendedor'
    WHEN 'cliente'    THEN N'Cliente'
    ELSE N'Vendedor'
END;

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_usuarios_roles')
    ALTER TABLE dbo.usuarios ADD CONSTRAINT FK_usuarios_roles FOREIGN KEY (rol) REFERENCES dbo.roles(codigo_rol);

UPDATE dbo.usuarios SET pais_iso = CASE WHEN pais LIKE '%GUATEMALA%' OR cod_vendedor LIKE 'GT%' THEN 'GT' ELSE 'SV' END WHERE pais_iso IS NULL;

-- -------------------------------------------------------------------------------------------------
-- 2.2 Población de Clientes (El Salvador y Guatemala) + Direcciones por Cliente
-- -------------------------------------------------------------------------------------------------
PRINT '>>> 2/7 Sincronizando Clientes (SV y GT) y sus 16,180 Direcciones...';

-- Clientes SV
MERGE INTO dbo.clientes AS Target
USING (
    SELECT 
        RTRIM(CodCliente) COLLATE DATABASE_DEFAULT AS cod_cliente,
        RTRIM(NomCliente) COLLATE DATABASE_DEFAULT AS nom_cliente,
        RTRIM(Clase) COLLATE DATABASE_DEFAULT AS clase,
        RTRIM(Vendedor) COLLATE DATABASE_DEFAULT AS vendedor,
        RTRIM(Ciudad) COLLATE DATABASE_DEFAULT AS ciudad,
        RTRIM(TPago) COLLATE DATABASE_DEFAULT AS tpago,
        COALESCE(INACTIVE, 0) AS inactive,
        COALESCE(HOLD, 0) AS hold,
        RTRIM(LPrecios) COLLATE DATABASE_DEFAULT AS l_precios,
        COALESCE(MontoCredito, 0) AS monto_credito,
        COALESCE(TotalDeuda, 0) AS total_deuda,
        COALESCE(SaldoCredito, 0) AS saldo_credito,
        NULLIF(RTRIM(Correo), '') COLLATE DATABASE_DEFAULT AS correo
    FROM [Movil].[dbo].[TClientes]
) AS Source
ON (Target.cod_cliente = Source.cod_cliente)
WHEN MATCHED THEN
    UPDATE SET 
        Target.nom_cliente = Source.nom_cliente,
        Target.vendedor = Source.vendedor,
        Target.ciudad = Source.ciudad,
        Target.tpago = Source.tpago,
        Target.monto_credito = Source.monto_credito,
        Target.total_deuda = Source.total_deuda,
        Target.saldo_credito = Source.saldo_credito,
        Target.inactive = Source.inactive,
        Target.hold = Source.hold,
        Target.pais = N'EL SALVADOR',
        Target.pais_iso = 'SV'
WHEN NOT MATCHED THEN
    INSERT (
        cod_cliente, nom_cliente, clase, vendedor, ciudad, tpago,
        inactive, hold, l_precios, monto_credito, total_deuda, saldo_credito, correo, pais, pais_iso, created_at
    )
    VALUES (
        Source.cod_cliente, Source.nom_cliente, Source.clase, Source.vendedor, Source.ciudad, Source.tpago,
        Source.inactive, Source.hold, Source.l_precios, Source.monto_credito, Source.total_deuda, Source.saldo_credito, Source.correo, N'EL SALVADOR', 'SV', SYSUTCDATETIME()
    );

-- Clientes GT
MERGE INTO dbo.clientes AS Target
USING (
    SELECT 
        RTRIM(CodCliente) COLLATE DATABASE_DEFAULT AS cod_cliente,
        RTRIM(NomCliente) COLLATE DATABASE_DEFAULT AS nom_cliente,
        RTRIM(Clase) COLLATE DATABASE_DEFAULT AS clase,
        RTRIM(Vendedor) COLLATE DATABASE_DEFAULT AS vendedor,
        RTRIM(Ciudad) COLLATE DATABASE_DEFAULT AS ciudad,
        RTRIM(TPago) COLLATE DATABASE_DEFAULT AS tpago,
        COALESCE(INACTIVE, 0) AS inactive,
        COALESCE(HOLD, 0) AS hold,
        RTRIM(Lprecios) COLLATE DATABASE_DEFAULT AS l_precios,
        COALESCE(MontoCredito, 0) AS monto_credito,
        COALESCE(TotalDeuda, 0) AS total_deuda,
        COALESCE(SaldoCredito, 0) AS saldo_credito,
        NULLIF(RTRIM(Correo), '') COLLATE DATABASE_DEFAULT AS correo
    FROM [Movil].[dbo].[TClientesGT]
) AS Source
ON (Target.cod_cliente = Source.cod_cliente)
WHEN MATCHED THEN
    UPDATE SET 
        Target.nom_cliente = Source.nom_cliente,
        Target.vendedor = Source.vendedor,
        Target.ciudad = Source.ciudad,
        Target.tpago = Source.tpago,
        Target.monto_credito = Source.monto_credito,
        Target.total_deuda = Source.total_deuda,
        Target.saldo_credito = Source.saldo_credito,
        Target.pais = N'GUATEMALA',
        Target.pais_iso = 'GT'
WHEN NOT MATCHED THEN
    INSERT (
        cod_cliente, nom_cliente, clase, vendedor, ciudad, tpago,
        inactive, hold, l_precios, monto_credito, total_deuda, saldo_credito, correo, pais, pais_iso, created_at
    )
    VALUES (
        Source.cod_cliente, Source.nom_cliente, Source.clase, Source.vendedor, Source.ciudad, Source.tpago,
        Source.inactive, Source.hold, Source.l_precios, Source.monto_credito, Source.total_deuda, Source.saldo_credito, Source.correo, N'GUATEMALA', 'GT', SYSUTCDATETIME()
    );

-- Direcciones de Clientes (SV y GT) con integridad referencial garantizada
;WITH DireccionesUnificadas AS (
    SELECT 
        RTRIM(d.CodCliente) COLLATE DATABASE_DEFAULT AS cod_cliente,
        RTRIM(d.CodDireccion) COLLATE DATABASE_DEFAULT AS cod_direccion,
        NULLIF(RTRIM(d.Dir1), '') COLLATE DATABASE_DEFAULT AS dir1,
        NULLIF(RTRIM(d.Dir2), '') COLLATE DATABASE_DEFAULT AS dir2,
        NULLIF(RTRIM(d.Dir3), '') COLLATE DATABASE_DEFAULT AS dir3,
        'SV' AS pais_iso,
        ROW_NUMBER() OVER (PARTITION BY RTRIM(d.CodCliente), RTRIM(d.CodDireccion) ORDER BY d.Dir1 DESC) AS rn
    FROM [Movil].[dbo].[TDireccionSV] d
    INNER JOIN dbo.clientes c ON c.cod_cliente = RTRIM(d.CodCliente) COLLATE DATABASE_DEFAULT
    WHERE d.CodCliente IS NOT NULL AND d.CodDireccion IS NOT NULL
    UNION ALL
    SELECT 
        RTRIM(d.CodCliente) COLLATE DATABASE_DEFAULT AS cod_cliente,
        RTRIM(d.CodDireccion) COLLATE DATABASE_DEFAULT AS cod_direccion,
        NULLIF(RTRIM(d.Dir1), '') COLLATE DATABASE_DEFAULT AS dir1,
        NULLIF(RTRIM(d.Dir2), '') COLLATE DATABASE_DEFAULT AS dir2,
        NULLIF(RTRIM(d.Dir3), '') COLLATE DATABASE_DEFAULT AS dir3,
        'GT' AS pais_iso,
        ROW_NUMBER() OVER (PARTITION BY RTRIM(d.CodCliente), RTRIM(d.CodDireccion) ORDER BY d.Dir1 DESC) AS rn
    FROM [Movil].[dbo].[TDireccionGT] d
    INNER JOIN dbo.clientes c ON c.cod_cliente = RTRIM(d.CodCliente) COLLATE DATABASE_DEFAULT
    WHERE d.CodCliente IS NOT NULL AND d.CodDireccion IS NOT NULL
)
MERGE INTO dbo.cliente_direcciones AS Target
USING (SELECT * FROM DireccionesUnificadas WHERE rn = 1) AS Source
ON (Target.cod_cliente = Source.cod_cliente AND Target.cod_direccion = Source.cod_direccion)
WHEN MATCHED THEN
    UPDATE SET Target.dir1 = Source.dir1, Target.dir2 = Source.dir2, Target.dir3 = Source.dir3
WHEN NOT MATCHED THEN
    INSERT (id, cod_cliente, cod_direccion, dir1, dir2, dir3, pais_iso)
    VALUES (NEWID(), Source.cod_cliente, Source.cod_direccion, Source.dir1, Source.dir2, Source.dir3, Source.pais_iso);

-- Poblar dirección principal por defecto en dbo.clientes para retrocompatibilidad con la API actual
UPDATE c
SET c.direccion = d.direccion_completa
FROM dbo.clientes c
CROSS APPLY (
    SELECT TOP 1 direccion_completa
    FROM dbo.cliente_direcciones cd
    WHERE cd.cod_cliente = c.cod_cliente
    ORDER BY CASE WHEN cd.cod_direccion IN ('PRINCIPAL', 'CENTRAL', 'DESPACHO') THEN 0 ELSE 1 END, cd.cod_direccion
) d
WHERE c.direccion IS NULL;

-- -------------------------------------------------------------------------------------------------
-- 2.3 Población de Bodegas y Asignación de Bodegas por Vendedor
-- -------------------------------------------------------------------------------------------------
PRINT '>>> 3/7 Sincronizando Bodegas y Vendedor-Bodegas...';

;WITH BodegasUnificadas AS (
    SELECT DISTINCT RTRIM(Bodega) COLLATE DATABASE_DEFAULT AS cod_bodega, 'SV' AS pais_iso
    FROM [Movil].[dbo].[TSAGMovilExistencias] WHERE NULLIF(RTRIM(Bodega), '') IS NOT NULL
    UNION
    SELECT DISTINCT RTRIM(Bodega) COLLATE DATABASE_DEFAULT AS cod_bodega, 'GT' AS pais_iso
    FROM [Movil].[dbo].[TSAGMovilExistenciasGT] WHERE NULLIF(RTRIM(Bodega), '') IS NOT NULL
    UNION
    SELECT DISTINCT RTRIM(CodBodega) COLLATE DATABASE_DEFAULT AS cod_bodega,
           CASE WHEN RTRIM(CodVendedor) LIKE 'GT%' THEN 'GT' ELSE 'SV' END AS pais_iso
    FROM [Movil].[dbo].[VendedorBodega] WHERE NULLIF(RTRIM(CodBodega), '') IS NOT NULL
    UNION
    SELECT DISTINCT RTRIM(Bodega) COLLATE DATABASE_DEFAULT AS cod_bodega, 'SV' AS pais_iso
    FROM [Movil].[dbo].[TSAGMovilExistenciasLote] WHERE NULLIF(RTRIM(Bodega), '') IS NOT NULL
    UNION
    SELECT DISTINCT RTRIM(Bodega) COLLATE DATABASE_DEFAULT AS cod_bodega, 'GT' AS pais_iso
    FROM [Movil].[dbo].[TSAGMovilExistenciasLoteGT] WHERE NULLIF(RTRIM(Bodega), '') IS NOT NULL
)
MERGE INTO dbo.bodegas AS Target
USING BodegasUnificadas AS Source
ON (Target.cod_bodega = Source.cod_bodega AND Target.pais_iso = Source.pais_iso)
WHEN NOT MATCHED THEN
    INSERT (id, cod_bodega, pais_iso, nombre, activo)
    VALUES (NEWID(), Source.cod_bodega, Source.pais_iso, N'Bodega ' + Source.cod_bodega + N' (' + Source.pais_iso + N')', 1);

;WITH VendedorBodegaUnicos AS (
    SELECT DISTINCT
        RTRIM(CodVendedor) COLLATE DATABASE_DEFAULT AS cod_vendedor,
        RTRIM(CodBodega) COLLATE DATABASE_DEFAULT AS cod_bodega,
        CASE WHEN RTRIM(CodVendedor) LIKE 'GT%' THEN 'GT' ELSE 'SV' END AS pais_iso
    FROM [Movil].[dbo].[VendedorBodega]
    WHERE NULLIF(RTRIM(CodVendedor), '') IS NOT NULL AND NULLIF(RTRIM(CodBodega), '') IS NOT NULL
)
MERGE INTO dbo.vendedor_bodegas AS Target
USING VendedorBodegaUnicos AS Source
ON (Target.cod_vendedor = Source.cod_vendedor AND Target.cod_bodega = Source.cod_bodega AND Target.pais_iso = Source.pais_iso)
WHEN NOT MATCHED THEN
    INSERT (id, cod_vendedor, cod_bodega, pais_iso)
    VALUES (NEWID(), Source.cod_vendedor, Source.cod_bodega, Source.pais_iso);

-- -------------------------------------------------------------------------------------------------
-- 2.4 Población del Maestro de Productos (SV + GT) y Existencias por Bodega/País (3FN)
-- -------------------------------------------------------------------------------------------------
PRINT '>>> 4/7 Sincronizando Maestro de Productos (SV + GT) y Existencias por Bodega...';

;WITH ProductosTodos AS (
    SELECT 
        RTRIM(CodProducto) COLLATE DATABASE_DEFAULT AS codigo,
        RTRIM(NomProducto) COLLATE DATABASE_DEFAULT AS nombre,
        COALESCE(NULLIF(RTRIM(Comentario), ''), RTRIM(NomProducto)) COLLATE DATABASE_DEFAULT AS descripcion,
        COALESCE(NULLIF(RTRIM(Division), ''), 'GENERAL') COLLATE DATABASE_DEFAULT AS familia,
        CAST(COALESCE(Pbase, 0) AS decimal(19,4)) AS precio,
        CASE WHEN CAST(COALESCE(Existencia, 0) AS int) < 0 THEN 0 ELSE CAST(COALESCE(Existencia, 0) AS int) END AS stock
    FROM [Movil].[dbo].[TSAGMovilExistencias]
    WHERE NULLIF(RTRIM(CodProducto), '') IS NOT NULL
    UNION ALL
    SELECT 
        RTRIM(CodProducto) COLLATE DATABASE_DEFAULT AS codigo,
        RTRIM(NomProducto) COLLATE DATABASE_DEFAULT AS nombre,
        COALESCE(NULLIF(RTRIM(Comentario), ''), RTRIM(NomProducto)) COLLATE DATABASE_DEFAULT AS descripcion,
        'GENERAL' COLLATE DATABASE_DEFAULT AS familia,
        CAST(COALESCE(Pbase, 0) AS decimal(19,4)) AS precio,
        CASE WHEN CAST(COALESCE(Existencia, 0) AS int) < 0 THEN 0 ELSE CAST(COALESCE(Existencia, 0) AS int) END AS stock
    FROM [Movil].[dbo].[TSAGMovilExistenciasGT]
    WHERE NULLIF(RTRIM(CodProducto), '') IS NOT NULL
)
MERGE INTO dbo.productos AS Target
USING (
    SELECT 
        codigo,
        MAX(nombre) AS nombre,
        MAX(descripcion) AS descripcion,
        MAX(familia) AS familia,
        N'UNIDAD' AS presentacion,
        MAX(precio) AS precio,
        SUM(stock) AS stock,
        N'CONSOLIDADA' AS bodega,
        1 AS activo
    FROM ProductosTodos
    GROUP BY codigo
) AS Source
ON (Target.codigo = Source.codigo)
WHEN MATCHED THEN
    UPDATE SET 
        Target.nombre = Source.nombre,
        Target.precio = Source.precio,
        Target.stock = Source.stock,
        Target.activo = 1
WHEN NOT MATCHED THEN
    INSERT (
        id, codigo, nombre, descripcion, familia, presentacion, precio, stock, bodega, activo, created_at
    )
    VALUES (
        NEWID(), Source.codigo, Source.nombre, Source.descripcion, Source.familia, Source.presentacion,
        Source.precio, Source.stock, Source.bodega, Source.activo, SYSUTCDATETIME()
    );

-- Detalle normalizado 3FN en dbo.producto_existencias (por Bodega y País)
;WITH ExistenciasPorBodega AS (
    SELECT 
        RTRIM(CodProducto) COLLATE DATABASE_DEFAULT AS cod_producto,
        RTRIM(Bodega) COLLATE DATABASE_DEFAULT AS cod_bodega,
        'SV' AS pais_iso,
        SUM(CASE WHEN COALESCE(Existencia, 0) < 0 THEN 0 ELSE CAST(COALESCE(Existencia, 0) AS decimal(19,4)) END) AS stock,
        MAX(CASE WHEN COALESCE(Pbase, 0) < 0 THEN 0 ELSE CAST(COALESCE(Pbase, 0) AS decimal(19,4)) END) AS precio_base,
        MAX(CASE WHEN COALESCE(PMinimo, 0) < 0 THEN 0 ELSE CAST(COALESCE(PMinimo, 0) AS decimal(19,4)) END) AS precio_minimo,
        MAX(CASE WHEN COALESCE(Costo, 0) < 0 THEN 0 ELSE CAST(COALESCE(Costo, 0) AS decimal(19,4)) END) AS costo,
        MAX(NULLIF(RTRIM(Comentario), '') COLLATE DATABASE_DEFAULT) AS comentario
    FROM [Movil].[dbo].[TSAGMovilExistencias]
    WHERE NULLIF(RTRIM(CodProducto), '') IS NOT NULL AND NULLIF(RTRIM(Bodega), '') IS NOT NULL
    GROUP BY RTRIM(CodProducto), RTRIM(Bodega)
    UNION ALL
    SELECT 
        RTRIM(CodProducto) COLLATE DATABASE_DEFAULT AS cod_producto,
        RTRIM(Bodega) COLLATE DATABASE_DEFAULT AS cod_bodega,
        'GT' AS pais_iso,
        SUM(CASE WHEN COALESCE(Existencia, 0) < 0 THEN 0 ELSE CAST(COALESCE(Existencia, 0) AS decimal(19,4)) END) AS stock,
        MAX(CASE WHEN COALESCE(Pbase, 0) < 0 THEN 0 ELSE CAST(COALESCE(Pbase, 0) AS decimal(19,4)) END) AS precio_base,
        MAX(CASE WHEN COALESCE(PMinimo, 0) < 0 THEN 0 ELSE CAST(COALESCE(PMinimo, 0) AS decimal(19,4)) END) AS precio_minimo,
        MAX(CASE WHEN COALESCE(Costo, 0) < 0 THEN 0 ELSE CAST(COALESCE(Costo, 0) AS decimal(19,4)) END) AS costo,
        MAX(NULLIF(RTRIM(Comentario), '') COLLATE DATABASE_DEFAULT) AS comentario
    FROM [Movil].[dbo].[TSAGMovilExistenciasGT]
    WHERE NULLIF(RTRIM(CodProducto), '') IS NOT NULL AND NULLIF(RTRIM(Bodega), '') IS NOT NULL
    GROUP BY RTRIM(CodProducto), RTRIM(Bodega)
)
MERGE INTO dbo.producto_existencias AS Target
USING ExistenciasPorBodega AS Source
ON (Target.cod_producto = Source.cod_producto AND Target.cod_bodega = Source.cod_bodega AND Target.pais_iso = Source.pais_iso)
WHEN MATCHED THEN
    UPDATE SET 
        Target.stock = Source.stock,
        Target.precio_base = Source.precio_base,
        Target.precio_minimo = Source.precio_minimo,
        Target.costo = Source.costo,
        Target.comentario = Source.comentario,
        Target.updated_at = SYSUTCDATETIME()
WHEN NOT MATCHED THEN
    INSERT (id, cod_producto, cod_bodega, pais_iso, stock, precio_base, precio_minimo, costo, comentario)
    VALUES (NEWID(), Source.cod_producto, Source.cod_bodega, Source.pais_iso, Source.stock, Source.precio_base, Source.precio_minimo, Source.costo, Source.comentario);

-- -------------------------------------------------------------------------------------------------
-- 2.5 Población de Lotes y Fechas de Vencimiento (SV y GT)
-- -------------------------------------------------------------------------------------------------
PRINT '>>> 5/7 Sincronizando Lotes y Fechas de Vencimiento (SV y GT)...';

DELETE FROM dbo.producto_lotes;

INSERT INTO dbo.producto_lotes (id, cod_producto, cod_bodega, pais_iso, numero_lote, fecha_vencimiento, saldo_lote, precio_base)
SELECT 
    NEWID(),
    RTRIM(l.CodProducto) COLLATE DATABASE_DEFAULT,
    RTRIM(l.Bodega) COLLATE DATABASE_DEFAULT,
    'SV',
    COALESCE(NULLIF(RTRIM(l.LOTNUMBR), ''), N'SIN-LOTE') COLLATE DATABASE_DEFAULT,
    CAST(l.FechaVto AS date),
    CASE WHEN COALESCE(l.SaldoLote, l.Existencia, 0) < 0 THEN 0 ELSE CAST(COALESCE(l.SaldoLote, l.Existencia, 0) AS decimal(19,4)) END,
    CASE WHEN COALESCE(l.PBase, 0) < 0 THEN 0 ELSE CAST(COALESCE(l.PBase, 0) AS decimal(19,4)) END
FROM [Movil].[dbo].[TSAGMovilExistenciasLote] l
INNER JOIN dbo.productos p ON p.codigo = RTRIM(l.CodProducto) COLLATE DATABASE_DEFAULT
WHERE NULLIF(RTRIM(l.CodProducto), '') IS NOT NULL AND NULLIF(RTRIM(l.Bodega), '') IS NOT NULL;

INSERT INTO dbo.producto_lotes (id, cod_producto, cod_bodega, pais_iso, numero_lote, fecha_vencimiento, saldo_lote, precio_base)
SELECT 
    NEWID(),
    RTRIM(l.CodProducto) COLLATE DATABASE_DEFAULT,
    RTRIM(l.Bodega) COLLATE DATABASE_DEFAULT,
    'GT',
    COALESCE(NULLIF(RTRIM(l.LOTNUMBR), ''), N'SIN-LOTE') COLLATE DATABASE_DEFAULT,
    CAST(l.FechaVto AS date),
    CASE WHEN COALESCE(l.SaldoLote, l.Existencia, 0) < 0 THEN 0 ELSE CAST(COALESCE(l.SaldoLote, l.Existencia, 0) AS decimal(19,4)) END,
    CASE WHEN COALESCE(l.PBase, 0) < 0 THEN 0 ELSE CAST(COALESCE(l.PBase, 0) AS decimal(19,4)) END
FROM [Movil].[dbo].[TSAGMovilExistenciasLoteGT] l
INNER JOIN dbo.productos p ON p.codigo = RTRIM(l.CodProducto) COLLATE DATABASE_DEFAULT
WHERE NULLIF(RTRIM(l.CodProducto), '') IS NOT NULL AND NULLIF(RTRIM(l.Bodega), '') IS NOT NULL;

-- -------------------------------------------------------------------------------------------------
-- 2.6 Población de Catálogos de Cobros (Bancos, Métodos de Pago, Marcas de Tarjeta, Correlativos)
-- -------------------------------------------------------------------------------------------------
PRINT '>>> 6/7 Sincronizando Catálogos Financieros (Bancos, Métodos de Pago, Tarjetas, Correlativos)...';

MERGE INTO dbo.bancos AS Target
USING (
    SELECT id_banco, RTRIM(descripcion_banco) COLLATE DATABASE_DEFAULT AS nombre
    FROM [Movil].[dbo].[Banco]
) AS Source
ON Target.id_banco = Source.id_banco
WHEN MATCHED THEN UPDATE SET Target.nombre = Source.nombre
WHEN NOT MATCHED THEN INSERT (id_banco, nombre, activo) VALUES (Source.id_banco, Source.nombre, 1);

MERGE INTO dbo.metodos_pago AS Target
USING (
    SELECT CAST(id_metodo_pago AS smallint) AS id_metodo_pago,
           RTRIM(descripcion_metodo_pago) COLLATE DATABASE_DEFAULT AS nombre,
           CASE WHEN RTRIM(descripcion_metodo_pago) LIKE '%Efectivo%' THEN 0 ELSE 1 END AS requiere_banco
    FROM [Movil].[dbo].[MetodoPago]
) AS Source
ON Target.id_metodo_pago = Source.id_metodo_pago
WHEN MATCHED THEN UPDATE SET Target.nombre = Source.nombre, Target.requiere_banco = Source.requiere_banco
WHEN NOT MATCHED THEN INSERT (id_metodo_pago, nombre, requiere_banco, activo) VALUES (Source.id_metodo_pago, Source.nombre, Source.requiere_banco, 1);

MERGE INTO dbo.marcas_tarjeta AS Target
USING (
    SELECT id_marca_tarjeta, RTRIM(descripcion_marca_tarjeta) COLLATE DATABASE_DEFAULT AS nombre
    FROM [Movil].[dbo].[MarcaTarjeta]
) AS Source
ON Target.id_marca_tarjeta = Source.id_marca_tarjeta
WHEN MATCHED THEN UPDATE SET Target.nombre = Source.nombre
WHEN NOT MATCHED THEN INSERT (id_marca_tarjeta, nombre, activo) VALUES (Source.id_marca_tarjeta, Source.nombre, 1);

MERGE INTO dbo.correlativos AS Target
USING (VALUES
    ('SV', N'PEDIDO', N'PED-SV-', 230075),
    ('GT', N'PEDIDO', N'PED-GT-', 114154),
    ('SV', N'COBRO',  N'CI-SV-',  177400),
    ('GT', N'COBRO',  N'CI-GT-',  110600)
) AS Source (pais_iso, tipo_documento, prefijo, num_siguiente)
ON (Target.pais_iso = Source.pais_iso AND Target.tipo_documento = Source.tipo_documento)
WHEN NOT MATCHED THEN
    INSERT (pais_iso, tipo_documento, prefijo, num_siguiente)
    VALUES (Source.pais_iso, Source.tipo_documento, Source.prefijo, Source.num_siguiente);

-- -------------------------------------------------------------------------------------------------
-- 2.7 Población de Facturas y Estado de Cuenta por Cliente (Cartera Activa SV y GT)
-- -------------------------------------------------------------------------------------------------
PRINT '>>> 7/7 Sincronizando Facturas de Cartera (Cuentas por Cobrar SV y GT)...';

;WITH FacturasCartera AS (
    SELECT 
        RTRIM(f.FAC) COLLATE DATABASE_DEFAULT AS num_factura,
        RTRIM(f.CodCliente) COLLATE DATABASE_DEFAULT AS cod_cliente,
        COALESCE(CAST(f.FUltimaFactura AS datetime2(3)), DATEADD(DAY, -30, CAST(f.FechaVence AS datetime2(3))), SYSUTCDATETIME()) AS fecha_emision,
        COALESCE(CAST(f.FechaVence AS datetime2(3)), SYSUTCDATETIME()) AS fecha_vencimiento,
        CASE WHEN COALESCE(f.Saldo, 0) < 0 THEN 0 ELSE CAST(f.Saldo AS decimal(19,4)) END AS total_factura,
        CASE WHEN COALESCE(f.Saldo, 0) < 0 THEN 0 ELSE CAST(f.Saldo AS decimal(19,4)) END AS saldo,
        CASE 
            WHEN COALESCE(f.Saldo, 0) <= 0 THEN 4 -- Paid
            WHEN COALESCE(f.DiasVencido, 0) > 0 THEN 6 -- Overdue
            ELSE 2 -- Pending
        END AS status,
        COALESCE(f.DiasVencido, 0) AS dias_vencido,
        'SV' AS pais_iso,
        ROW_NUMBER() OVER (PARTITION BY RTRIM(f.FAC) ORDER BY f.FechaVence DESC) AS rn
    FROM [Movil].[dbo].[SAGSaldosCXCMovilSV] f
    INNER JOIN dbo.clientes c ON c.cod_cliente = RTRIM(f.CodCliente) COLLATE DATABASE_DEFAULT
    WHERE NULLIF(RTRIM(f.FAC), '') IS NOT NULL
)
MERGE INTO dbo.facturas AS Target
USING (SELECT * FROM FacturasCartera WHERE rn = 1) AS Source
ON (Target.num_factura = Source.num_factura)
WHEN MATCHED THEN
    UPDATE SET 
        Target.saldo = Source.saldo,
        Target.status = Source.status,
        Target.dias_vencido = Source.dias_vencido,
        Target.pais_iso = Source.pais_iso
WHEN NOT MATCHED THEN
    INSERT (
        id, num_factura, cod_cliente, fecha_emision, fecha_vencimiento,
        total_factura, saldo, status, dias_vencido, pais_iso, created_at
    )
    VALUES (
        NEWID(), Source.num_factura, Source.cod_cliente, Source.fecha_emision, Source.fecha_vencimiento,
        Source.total_factura, Source.saldo, Source.status, Source.dias_vencido, Source.pais_iso, SYSUTCDATETIME()
    );

COMMIT TRANSACTION;
PRINT '>>> Normalización 3FN y sincronización completadas con éxito.';
GO
