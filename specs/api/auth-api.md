---
id: API-002
title: Autenticación y sesiones del panel
status: implemented
created: 2026-10-22
updated: 2026-10-22
owner: equipo
---

## Resumen

Login, cierre de sesión y consulta del usuario actual para el panel interno, con sesión en cookie `httpOnly` y protección por rol.

## Contexto

El panel gestiona peticiones de clientes y datos internos. No hay registro público: los usuarios los crea el mantenedor mediante seed o administración directa.

## Criterios de aceptación

- [ ] AC-1: Dado un usuario con credenciales válidas, cuando envía `POST /api/auth/login`, entonces recibe `200`, los datos del usuario y una cookie `session` `httpOnly`, `SameSite=Strict` y `Secure` en producción.
- [ ] AC-2: Dado un usuario con credenciales inválidas, cuando intenta iniciar sesión, entonces recibe `401` con un mensaje genérico y sin cookie.
- [ ] AC-3: Dado un usuario autenticado, cuando solicita `GET /api/auth/me`, entonces recibe su identificador, email y rol.
- [ ] AC-4: Dado un usuario autenticado, cuando envía `POST /api/auth/logout`, entonces la cookie se elimina y las peticiones posteriores sin cookie reciben `401`.
- [ ] AC-5: Dados cinco intentos fallidos para el mismo email e IP dentro de 15 minutos, cuando llega un nuevo intento, entonces se responde `429` con `Retry-After`.
- [ ] AC-6: Dado un rol `member`, cuando accede a un recurso exclusivo de `admin`, entonces recibe `403`.
- [ ] AC-7: Dada una contraseña almacenada, cuando se verifica, entonces se usa `argon2id` y nunca se compara en texto plano.
- [ ] AC-8: Dado un token expirado, manipulado o ausente, cuando se accede a un recurso protegido, entonces se responde `401`.
- [ ] AC-9: Dado el arranque en producción sin `JWT_SECRET` o con menos de 32 caracteres, cuando inicia la API, entonces el proceso falla con un error explícito.

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/auth/login` | Iniciar sesión |
| POST | `/api/auth/logout` | Cerrar sesión |
| GET | `/api/auth/me` | Usuario actual |

## Casos de error

- CE-1: Si faltan email o contraseña, la API debe responder `400` sin indicar cuál credencial falló.
- CE-2: Si el usuario está desactivado, la API debe responder `401` con el mismo mensaje genérico.
- CE-3: Si el rate limit está activo, la API debe responder `429` y no evaluar la contraseña.
- CE-4: Si la cookie se manipula, la API debe descartarla y responder `401`.
- CE-5: Si ocurre un error interno durante el login, la API debe registrar el fallo y responder `500` sin detalles.

## Fuera de alcance

- Registro público de usuarios.
- Recuperación de contraseña por email.
- OAuth, SSO, MFA o passkeys.
- Refresh tokens y revocación distribuida.
- Gestión de usuarios desde la interfaz.

## Dependencias

- DATA-001 (usuarios y auditoría).
- API-001 (endpoints protegidos).

## Documentación

### Uso

El panel envía las credenciales, recibe la cookie y la incluye automáticamente en las peticiones posteriores. El guard de Angular consulta `/api/auth/me` al arrancar.

### Ejemplos

```http
POST /api/auth/login
{ "email": "admin@example.com", "password": "..." }

200 OK
Set-Cookie: session=...; HttpOnly; SameSite=Strict; Path=/
{ "id": "usr_01", "email": "admin@example.com", "role": "admin" }
```

### Supuestos

- La sesión dura 12 horas y no se renueva en cada petición.
- El secreto JWT se comparte solo entre procesos de la API.
- Los usuarios iniciales se crean con `ADMIN_EMAIL` y `ADMIN_PASSWORD` en el seed.

## Testing

### Tipos de test

- Integración de login, logout y `me` con SQLite temporal.
- Unitarios de hash, firma y expiración de tokens.
- Integración de rate limit con reloj simulado.

### Casos clave

- Login válido e inválido.
- Cookie ausente, expirada y manipulada.
- Rol insuficiente.
- Bloqueo tras cinco intentos.

### Casos de error

- `400`, `401`, `403`, `429`, `500`.

### Consideraciones especiales

- Nunca usar contraseñas reales en fixtures.
- Limpiar cookies y contadores entre tests.
