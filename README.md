# SAGRISA PWA

Frontend mobile-first de la plataforma comercial SAGRISA (React + TypeScript + Vite + VitePWA). La identidad, permisos y datos de negocio se consumen exclusivamente desde la API de SAGRISA; el frontend no accede directamente a SQL Server ni contiene datos ficticios.

## Desarrollo local

```bash
npm install
npm run dev
```

## Validación y compilación de producción

Configurar `VITE_API_URL` (ver `.env.example`) apuntando a la API de producción antes de compilar:

```bash
npm run lint
npm run build
```

## Roles y sesión

- El acceso utiliza usuario (`DUI`, `CodVendedor` o código de cliente) + `PIN` contra `POST /api/auth/login` (configurable con `VITE_AUTH_LOGIN_PATH`).
- Los permisos y alcances por rol se validan en navegación, rutas protegidas y en cada endpoint del backend.
- Al cerrar sesión se limpian credenciales y cachés locales del usuario.

## PWA y modo offline

- VitePWA precarga el app shell y las fuentes tipográficas locales (`Inter` y `Montserrat`).
- Solo el rol **Vendedor** cuenta con cola offline (`localforage` / IndexedDB) para pedidos y cobros (con facturas cacheadas y fecha de actualización), además de vista móvil persistente de operaciones pendientes.
