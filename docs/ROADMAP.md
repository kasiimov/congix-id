# Congix ID → уровень Yandex ID

Цель: из «регистрация/логин + JWT» сделать полноценный identity-сервис, как Yandex ID: короткоживущие access-токены, refresh-сессии с отзывом, защита от перебора, подтверждение почты, 2FA, роли/скоупы, позже — OAuth 2.0/OIDC-провайдер.

## Этапы

| # | Этап | Что входит | Статус |
|---|------|-----------|--------|
| M1 | Сессии и refresh-токены | таблица `sessions`, opaque refresh-токен (в БД только SHA-256), ротация при обновлении, `logout` / `logout-all`, список устройств и отзыв одной сессии, access-токен 15 мин, мгновенный отзыв через проверку сессии | готово, E2E 39/39 |
| M2 | Защита от перебора | rate limit на `/login`, `/register`, `/refresh`, блокировка по IP+аккаунту, одинаковое время ответа для «нет пользователя» и «неверный пароль», счётчики в PostgreSQL — общие для нескольких инстансов | готово, E2E 15/15 |
| M3 | Почта | подтверждение email и сброс пароля: одноразовые токены (хеш в БД, TTL, cooldown), общий ответ на неизвестный адрес, сброс пароля отзывает все сессии, отправка через SMTP | готово, E2E 27/27 (доставка проверена SMTP-сервером) |
| M4 | 2FA | TOTP (RFC 6238) без зависимостей, секрет шифруется в БД, резервные коды хешами, двухшаговый логин через одноразовый короткоживущий ticket | готово, E2E 32/32 |
| M5 | Роли и скоупы | `scopes` в токене, роли читаются из БД на каждом запросе, `requireScope`, админ-эндпоинты (пользователи, роли, блокировка), аудит | готово, E2E 27/27 |
| M6 | OAuth 2.0 / OIDC | реестр клиентов, authorization code (PKCE для public-клиентов), браузерный вход/согласие, `/oauth/token` (+`client_credentials` с отзывом), `/.well-known/openid-configuration`, JWKS, `userinfo` | реализовано; обновлённый E2E локально не запускался (нужна одноразовая PostgreSQL) |
| M7 | Эксплуатация | allowlist CORS, security headers, структурные логи, метрики, уборка просроченных записей, тесты и CI, production-режим под тестами, документация API | готово, E2E 241/241, CI |

## Устройство кода

- `src/controllers/authController.ts` — регистрация, вход (с шагом 2FA), refresh, logout, сессии, `me`.
- `src/controllers/accountController.ts` — подтверждение email и сброс пароля.
- `src/controllers/twoFactorController.ts` — setup/enable/disable 2FA и второй шаг логина.
- `src/controllers/adminController.ts` — пользователи, роли, блокировка, аудит, регистрация OAuth-клиентов.
- `src/controllers/oauthController.ts` — authorize (согласие)/token/userinfo; `src/oauth.ts` — клиенты, коды, гранты; `src/oidc.ts` — ключи, ID-токены, JWKS, discovery.
- `src/middleware/auth.ts` — пользовательские и машинные (`client_credentials`) принципалы.
- `src/sessions.ts` — refresh-сессии и текущая роль; `src/authTokens.ts` — токены почты.
- `src/totp.ts` — TOTP; `src/twoFactor.ts` — состояние 2FA и резервные коды; `src/crypto.ts` — AES-256-GCM и HMAC.
- `src/tokens.ts` — подпись access-токенов и 2FA-тикетов; `src/scopes.ts` — скоупы ролей; `src/audit.ts` — аудит.
- `src/passwords.ts` — bcrypt; `src/users.ts` — тип и выборки пользователя; `src/emails.ts` + `src/mailer.ts` — письма.
- `src/rateLimit.ts` — лимиты; `src/validation.ts` — разбор входных данных; `db/schema.sql` — схема.
- `src/httpMiddleware.ts` — security headers и JSON-логи запросов; `src/metrics.ts` — счётчики для `/metrics`; `src/maintenance.ts` — уборка просроченных записей.
- `tests/` — E2E-наборы и раннер (`npm test`); `.github/workflows/ci.yml` — typecheck, build и E2E в CI; `docs/API.md` — справочник API.

## Правила, которых держимся на всех этапах

- Секреты только в окружении; `.env` не в git, секрет, попавший в историю, считается скомпрометированным.
- Пароли — bcrypt cost 12, не длиннее 72 байт (ограничение bcrypt), в ответах никогда нет хеша.
- Токены и коды — случайные ≥ 32 байта, в БД только хеш (TOTP-секрет — шифртекст AES-256-GCM), одноразовые, с TTL.
- Права проверяются по роли из БД на каждом запросе, а не по данным в токене.
- Ошибки не раскрывают, существует ли email.
- Каждый этап заканчивается проверкой: typecheck, build и E2E на временном PostgreSQL.

## M1 — чек-лист

- [x] `db/schema.sql`: таблица `sessions` с `refreshTokenHash` (UNIQUE), `expiresAt`, `revokedAt`, каскад по `users`.
- [x] `src/sessions.ts`: создание, ротация, отзыв по токену/по id, отзыв всех, список, проверка активности.
- [x] `/api/auth/refresh` — ротация, старый refresh-токен после ротации недействителен.
- [x] `/api/auth/logout`, `/api/auth/logout-all`, `GET/DELETE /api/auth/sessions`.
- [x] `requireAuth` проверяет сессию в БД → отзыв действует сразу.
- [x] E2E: полный цикл на временном PostgreSQL (39 проверок).

## M2 — чек-лист

- [x] `src/rateLimit.ts`: in-memory фиксированное окно, `Retry-After`, ответ 429 с общим текстом.
- [x] Лимит по IP на `/register`, `/login`, `/refresh` (`RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`).
- [x] Отдельный лимит по IP+аккаунту на `/login` (`LOGIN_RATE_LIMIT_MAX`) — перебор одного аккаунта не блокирует другие.
- [x] Одинаковое время ответа при неизвестном email (сравнение с фиктивным bcrypt-хешем).
- [x] `TRUST_PROXY`, чтобы за прокси лимитер видел реальный IP клиента.
- [x] Счётчики в `rate_limit_buckets` (атомарный upsert): лимиты общие для всех инстансов, `RATE_LIMIT_STORE=memory` — только для одного процесса; при сбое хранилища лимитер пропускает запрос (fail-open) и пишет ошибку.
- [x] E2E: 429 и `Retry-After`, изоляция аккаунтов, обычные 401, общий бюджет двух инстансов (15 проверок).

## M3 — чек-лист

- [x] Таблица `auth_tokens`: `userId`, `purpose` (`verify_email` / `reset_password`), хеш, `expiresAt`, `usedAt`.
- [x] `users.emailVerifiedAt`, флаг `emailVerified` в ответах о пользователе.
- [x] `POST /api/auth/verify-email/request` и `/confirm`; письмо на регистрации, cooldown 60 с на повторную отправку.
- [x] `POST /api/auth/password/reset/request` и `/confirm`; после сброса отзываются все сессии и остальные reset-токены.
- [x] Одинаковый ответ 202 для существующего и несуществующего адреса.
- [x] SMTP через nodemailer; без SMTP письма пишутся в лог только в dev, в production конфиг требует `SMTP_HOST`.
- [x] E2E: одноразовость, cooldown, сброс пароля убивает сессии, токен не попадает в лог при SMTP (27 проверок).

## M4 — чек-лист

- [x] TOTP (RFC 6238) на `node:crypto`: base32-секрет, 6 цифр, шаг 30 с, окно ±1 шаг, `timingSafeEqual`.
- [x] Секрет TOTP хранится как AES-256-GCM-шифртекст (`DATA_ENCRYPTION_KEY`, иначе `JWT_SECRET`), `/me` его не отдаёт.
- [x] `/2fa/setup`, `/2fa/enable` (10 резервных кодов один раз), `/2fa/disable` (пароль + код или резервный код).
- [x] Логин при 2FA: пароль → `2faTicket` на 5 минут (одноразовый, `login_tickets`) → `/2fa/verify` выдаёт сессию; тикет не принимается как access-токен, повторное использование отклоняется.
- [x] Резервные коды: одноразовые, HMAC-хеши, повторный ввод отклоняется.
- [x] E2E: setup/enable/disable, неверный код, тикет вместо токена, повтор тикета и кода, вход без 2FA-шага невозможен (32 проверки).

## M5 — чек-лист

- [x] Скоупы по ролям (`profile:read`, `courses:manage`, `admin:users`, `admin:roles`, `audit:read`) и `scopes` в access-токене и ответах логина/`me`.
- [x] Роль и email берутся из БД на каждом запросе: смена роли действует на живую сессию, старый токен не даёт лишних прав.
- [x] `requireScope`, отказ 403 с именем недостающего скоупа.
- [x] `GET /api/admin/users` (пагинация, поиск, `total`), `PATCH /api/admin/users/:id/role`, `POST .../block` и `.../unblock`.
- [x] Блокировка отзывает все сессии, блокированный логин получает 403; нельзя менять роль и блокировать себя.
- [x] `audit_log`: входы, смена роли, блокировка/разблокировка, 2FA, сброс пароля; `GET /api/admin/audit` под скоупом.
- [x] E2E: 403 без скоупа, роль из БД на старом токене, пагинация/поиск, блокировка и разблокировка, записи аудита (27 проверок).

## M6 — чек-лист

- [x] Таблицы `oauth_clients` (clientId, secret hash, redirect URIs, scopes) и `oauth_codes` (хеш кода, PKCE-challenge, TTL 5 мин, `usedAt`).
- [x] `POST /api/admin/oauth/clients` под скоупом `admin:clients`: public-клиенты без секрета и confidential с секретом (хранится хеш).
- [x] `GET /oauth/authorize`: только `response_type=code`, PKCE S256, точное совпадение `redirect_uri`, `state`, проверка запрошенных скоупов.
- [x] `POST /oauth/token`: `authorization_code` (одноразовый код, проверка PKCE и redirect_uri, секрет для confidential) и `refresh_token` с ротацией.
- [x] Refresh-токен привязан к клиенту (`sessions."oauthClientId"`): чужой `client_id` получает `invalid_grant` до ротации, confidential-клиент требует секрет и на refresh, секрет сравнивается через `timingSafeEqual`.
- [x] `GET /.well-known/openid-configuration`, `GET /oauth/jwks.json` (RS256, `OIDC_PRIVATE_KEY` или эфемерный ключ в dev), `GET /oauth/userinfo`.
- [x] ID-токен RS256 с `iss`/`aud`/`sub`/`email`/`email_verified`/`role`, подпись проверена по JWKS.
- [x] Согласие: без выданного гранта `/oauth/authorize` отвечает `consent_required` с клиентом, скоупами и `consent_url`, браузер получает `302` на HTML-страницу `/oauth/consent` (тикет на 5 минут вместо cookie-сессии, строгий CSP, кнопки allow/deny), `decision=allow|deny` завершает его, `oauth_grants` запоминает скоупы, `prompt=none` даёт `consent_required` редиректом.
- [x] `client_credentials` для confidential-клиентов: токен без refresh, `sub` = `client_id` в `userinfo`, на пользовательских эндпоинтах отклоняется; `client_tokens` хранит jti, поэтому админ отзывает токены через `POST /api/admin/oauth/clients/:clientId/revoke-tokens`.
- [x] E2E: регистрация клиентов, discovery, JWKS, согласие (JSON, HTML-страница, отказ, повтор тикета), полный code-flow с PKCE, 401/400 на неверный verifier и redirect, повтор кода, confidential-клиент, userinfo, refresh, client_credentials и его отзыв (66 проверок).

## M7 — чек-лист

- [x] CORS allowlist по `CORS_ORIGINS` вместо `cors()` без ограничений: в проде без списка CORS-заголовки не отправляются, в dev открыто для локального фронтенда.
- [x] Security headers (`X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Cross-Origin-Opener-Policy`, HSTS в проде) и `Cache-Control: no-store` + `Pragma: no-cache` на `/api` и `/oauth`.
- [x] Структурные логи: JSON-строка на запрос (метод, путь без query, статус, длительность, requestId), без тел и токенов; входящий `X-Request-ID` принимается после валидации, иначе генерируется.
- [x] `/metrics`: счётчики запросов и суммарной длительности по методу/маршруту/статусу в формате Prometheus; опциональный `METRICS_TOKEN`.
- [x] Уборка просроченных записей: `sessions`, `auth_tokens`, `oauth_codes`, `login_tickets` чистятся при старте и раз в час (`npm run db:cleanup` для ручного запуска).
- [x] E2E-наборы в репозитории (`tests/*.mjs`, раннер `npm test`) и GitHub Actions: `npm ci`, typecheck, build, `db:init`, полный E2E на сервисном PostgreSQL.
- [x] Production-режим под тестами: отдельный инстанс с `NODE_ENV=production`, https-issuer, RSA-ключом и SMTP проверяет HSTS, отсутствие CORS для незнакомого origin, `/metrics` с токеном и рабочий вход; конфиг отдельно проверяется на отказ без `JWT_SECRET`/`SMTP_HOST`/`OIDC_PRIVATE_KEY` и с http-issuer.
- [x] Документация API: `docs/API.md` с эндпоинтами, кодами ошибок, OAuth-флоу и переменными окружения.

## M8 — веб-интерфейс

- [x] Статический SPA в `public/` (`index.html`, `styles.css`, `app.js`), без сборки и внешних зависимостей: раздаётся Express с CSP и `no-store`.
- [x] Экран входа и регистрации: валидация, индикатор надёжности пароля, выбор роли, показ пароля, обработка 429/401.
- [x] Двухфакторный вход по тикету, резервные коды, настройка TOTP с секретом и `otpauth`-ссылкой.
- [x] Дашборд: профиль и скоупы, статус почты и 2FA, чек-лист безопасности, список сессий с отзывом и выходом со всех устройств.
- [x] Админка: поиск и пагинация пользователей, смена роли, блокировка, журнал аудита; регистрация OAuth-клиентов и отзыв машинных токенов.
- [x] Страницы `/verify-email` и `/reset-password` для ссылок из писем; `GET /api/auth/2fa` отдаёт текущий статус защиты.
- [x] Вход через Google, GitHub, GitLab и Yandex: state-тикет, одноразовый код для SPA, связывание по подтверждённому email, аудит `social_login` (`docs/SOCIAL.md`).
- [x] Экран входа в стиле Яндекс ID: центрированная карточка на фотографии, иконки провайдеров, страницы справки/поддержки/конфиденциальности/условий и переключение RU / UZ / EN.

Итог: 8 наборов, 241 проверка — 39 + 15 + 27 + 32 + 27 + 66 + 22 + 13.
