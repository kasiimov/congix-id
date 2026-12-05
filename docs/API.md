# Congix ID API

Базовый URL — значение `APP_URL` (локально `http://localhost:4000`). Тела запросов и ответов — JSON, кроме `/oauth/token`, который принимает и `application/x-www-form-urlencoded`.

Лимиты попыток хранятся в PostgreSQL (`rate_limit_buckets`), поэтому несколько инстансов API делят один бюджет; в памяти остаётся только режим `RATE_LIMIT_STORE=memory`.

Аутентификация — `Authorization: Bearer <access token>`. Access-токен живёт `ACCESS_TOKEN_TTL` (по умолчанию 15 минут) и привязан к сессии: отзыв сессии делает его недействительным сразу, без ожидания истечения.

Каждый ответ содержит `X-Request-ID` (входящий заголовок принимается, если он состоит из `[A-Za-z0-9._-]` до 64 символов). Ответы под `/api` и `/oauth` отдаются с `Cache-Control: no-store`.

## Коды ошибок

| Код | Когда |
|-----|-------|
| 400 | Неверное тело/параметры, битый JSON, невалидный или просроченный одноразовый токен |
| 401 | Нет токена, токен недействителен, сессия отозвана, неверный пароль/2FA-код, неверный client_secret |
| 403 | Аккаунт заблокирован, нет нужного скоупа |
| 404 | Объект не найден |
| 409 | Email уже зарегистрирован, 2FA уже включена |
| 429 | Превышен лимит попыток (`Retry-After` в секундах) |
| 503 | `/health`: база недоступна |

Формат ошибки: `{ "error": "текст" }`. OAuth-эндпоинты отвечают в формате RFC 6749: `{ "error": "invalid_grant", "error_description": "…" }`.

## Аккаунты

| Метод и путь | Тело | Успех |
|---|---|---|
| `POST /api/auth/register` | `email`, `password`, `name?` — всегда создаётся обычный аккаунт с ролью `user` | `201` + токены + `user` + `scopes` |
| `POST /api/auth/login` | `email`, `password` | `200` + токены, либо `{ twoFactorRequired: true, ticket }` |
| `POST /api/auth/refresh` | `refreshToken` | `200` + новая пара токенов (старый refresh отзывается) |
| `POST /api/auth/logout` | `refreshToken` | `204`, идемпотентно |
| `POST /api/auth/logout-all` | — | `204`, отзывает все сессии пользователя |
| `GET /api/auth/me` | — | `200` + `user` + `scopes` |
| `PATCH /api/auth/me` | `name` (1–60 символов) | `200` + обновлённый `user` |
| `DELETE /api/auth/me` | `password` — подтверждение владельца | `204`, аккаунт и все его данные удаляются (сессии, коды, учебные данные) |
| `GET /api/auth/sessions` | — | `200` + сессии, у текущей `current: true` |
| `DELETE /api/auth/sessions/:id` | — | `204` / `404` |

Регистрация сразу отправляет письмо с подтверждением и создаёт сессию. Ответ с токенами выглядит так:

```json
{
  "token": "<jwt>",
  "refreshToken": "<opaque>",
  "expiresIn": "15m",
  "user": { "id": "uuid", "email": "a@b.c", "name": null, "role": "user", "emailVerified": false },
  "scopes": ["profile:read"]
}
```

## Почта и пароль

| Метод и путь | Тело | Успех |
|---|---|---|
| `POST /api/auth/verify-email/request` | `email` | `202` (одинаково для существующего и неизвестного адреса) |
| `POST /api/auth/verify-email/confirm` | `token` | `200` |
| `POST /api/auth/password/reset/request` | `email` | `202` (одинаково для существующего и неизвестного адреса) |
| `POST /api/auth/password/reset/confirm` | `token`, `password` | `200`, все сессии отзываются |
| `POST /api/auth/password/change` | `currentPassword`, `newPassword` (8–128) | `200`; остальные сессии остаются, поэтому вход не рвётся |

Повторная отправка письма — не чаще раза в 60 секунд (cooldown), токены одноразовые: подтверждение живёт 24 часа, сброс пароля — 30 минут.

## Двухфакторная аутентификация

TOTP (RFC 6238), 6 цифр, шаг 30 секунд, окно ±1 шаг.

| Метод и путь | Доступ | Тело | Успех |
|---|---|---|---|
| `GET /api/auth/2fa` | Bearer | — | `200` + `{ enabled }` |
| `POST /api/auth/2fa/setup` | Bearer | — | `200` + `secret` + `otpauthUrl` |
| `POST /api/auth/2fa/enable` | Bearer | `code` | `200` + `recoveryCodes` (10 штук, показываются один раз) |
| `POST /api/auth/2fa/disable` | Bearer | `password`, `code` (TOTP или резервный) | `200` |
| `POST /api/auth/2fa/verify` | ticket | `ticket`, `code` | `200` + токены |

При включённой 2FA `POST /api/auth/login` возвращает `{ "twoFactorRequired": true, "ticket": "…" }`. Тикет живёт 5 минут, одноразовый, и не принимается как access-токен. Секрет TOTP хранится в БД зашифрованным (AES-256-GCM), резервные коды — только хешами.

## Вход через внешние сервисы

Начало входа — `GET /api/auth/oauth/:provider[?return=https://…]`. `return` —
страница другого продукта Congix (только из разрешённых origin): туда после
входа придёт `?code=…&provider=…`, а `POST /api/auth/oauth/exchange` обменяет
код на токены. Без `return` результат забирает SPA Congix ID по адресу
`APP_URL/app#/social`.

Google, GitHub, GitLab и Yandex подключаются ключами в окружении; пока пары `*_CLIENT_ID` / `*_CLIENT_SECRET` нет, провайдер показан в интерфейсе выключенным.

| Метод и путь | Описание |
|---|---|
| `GET /api/auth/oauth/providers` | Список провайдеров `{ id, name, enabled }` |
| `GET /api/auth/oauth/:provider` | Начало входа: `302` на страницу провайдера (state-тикет на 10 минут) |
| `GET /api/auth/oauth/:provider/callback` | Callback провайдера; создаёт сессию и возвращает `302` на `/app#/social?code=…` |
| `POST /api/auth/oauth/exchange` | `code` → токены; код одноразовый, живёт 10 минут |

Аккаунт ищется по подтверждённому email провайдера; при первом входе создаётся обычный `user` с недоступным случайным паролем (войти по паролю можно после сброса). Неподтверждённая у провайдера почта отклоняется. Сам вход (`social_login`) пишется в аудит. Токены никогда не попадают в URL: браузер получает только одноразовый код в `#/social?code=…`.

Переменные: `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, `GITHUB_*`, `GITLAB_*`, `YANDEX_*`. Redirect URI для консоли провайдера: `${APP_URL}/api/auth/oauth/<provider>/callback`.

## Congix Code (`/api/code`)

Congix Code — статический сайт на своём домене, поэтому вся серверная часть
для него живёт здесь. Все эндпоинты требуют `Authorization: Bearer <access>`.

| Метод | Путь | Ответ |
|---|---|---|
| `GET` | `/api/code/plan` | `{ plan: { pro, proUntil, courses, aiUntil }, createdAt }` — тариф и дата регистрации |
| `GET` | `/api/code/state` | `{ data, revision }` — снимок учебных данных; пустой снимок — `{ data: {}, revision: 0 }` |
| `PUT` | `/api/code/state` | Тело `{ data: object, revision: number }`. Успех — `{ revision }`; устаревшая версия — `409 { error, data, revision }` с актуальным снимком |
| `DELETE` | `/api/code/state` | `204` — удаляет учебные данные, аккаунт остаётся |

Снимок — непрозрачный JSON для Congix Code (до 4 МБ): прогресс, тесты,
задачи с черновиками, проекты. `data` должен быть объектом, `revision` —
неотрицательным целым. Гонки двух устройств решает `revision`: клиент
сливает полученный снимок со своим и повторяет запись.

Тариф хранится в `users."codePlan"`; отдельного админ-эндпоинта пока нет.

## Скоупы и админка

Скоупы выдаются по роли и пересчитываются из БД на каждом запросе, поэтому смена роли действует немедленно:

| Роль | Скоупы |
|---|---|
| `user` (по умолчанию при регистрации) | `profile:read` |
| `student` | `profile:read` |
| `teacher` | `profile:read`, `courses:manage` |
| `admin` | `profile:read`, `admin:users`, `admin:roles`, `admin:clients`, `audit:read` |

Самостоятельная регистрация всегда создаёт роль `user`: выбор «студент/преподаватель» убран. Роли `student` и `teacher` остаются в базе для продуктов, которые выдают их позже, и назначаются администратором через `PATCH /api/admin/users/:id/role`.

| Метод и путь | Скоуп |
|---|---|
| `GET /api/admin/users?limit&offset&q` | `admin:users` |
| `PATCH /api/admin/users/:id/role` (`role`) | `admin:roles` |
| `POST /api/admin/users/:id/block` / `unblock` | `admin:users` |
| `GET /api/admin/audit?limit&offset` | `audit:read` |
| `POST /api/admin/oauth/clients` (`name`, `redirectUris[]`, `scopes[]?`, `isPublic?`) | `admin:clients` |
| `POST /api/admin/oauth/clients/:clientId/revoke-tokens` | `admin:clients` |

Нельзя менять роль и блокировать самого себя. Блокировка отзывает все сессии и закрывает вход (`403`); разблокировка возвращает доступ. Аудит (`audit_log`) хранит входы, смену роли, блокировки, 2FA, сброс пароля и регистрацию OAuth-клиентов.

## OAuth 2.0 / OIDC

| Метод и путь | Описание |
|---|---|
| `GET /.well-known/openid-configuration` | Discovery: issuer, endpoints, поддерживаемые flow, алгоритмы |
| `GET /oauth/jwks.json` | Публичные ключи подписи (RS256) |
| `GET /oauth/authorize`, `POST /oauth/authorize` | Authorization code; API-клиент передаёт Bearer-токен, браузер без сессии перенаправляется в `/app#/authorize` и продолжает после входа |
| `POST /oauth/token` | `authorization_code`, `refresh_token` и `client_credentials` |
| `GET /oauth/userinfo` | Claims по access-токену (пользовательскому или машинному) |
| `GET /oauth/consent`, `POST /oauth/consent` | HTML-страница согласия и её решение (тикет вместо Bearer) |

Параметры `/oauth/authorize`: `client_id`, `redirect_uri` (точное совпадение с зарегистрированным), `response_type=code`, `state?`, `nonce?`, `scope?` (подмножество скоупов клиента). Public-клиент обязан передавать `code_challenge` и `code_challenge_method=S256`; confidential-клиент может использовать PKCE, но при обмене кода обязан подтвердить `client_secret`. Если передан `nonce`, он включается в ID-токен после обмена кода. Успех — `302` на `redirect_uri` с `code` и `state`; браузерное приложение после авторизации может запросить JSON с `redirect_to`. После проверки redirect URI ошибки тоже возвращаются редиректом (`error`, `error_description`).

Для внешнего OIDC-провайдера, который сам обменивает authorization code на сервере (например, Firebase Authentication with Identity Platform), зарегистрируйте confidential-клиент. Укажите точный callback провайдера и храните выданный `client_secret` только в настройках самого провайдера. Веб-интерфейс Congix ID авторизует пользователя, показывает согласие и продолжает исходный OIDC-запрос; API-токены пользователя остаются только на домене Congix ID. `APP_URL` и `OIDC_ISSUER` должны указывать на этот же публичный API-домен.

### Согласие пользователя

Если пользователь ещё не давал этому клиенту запрошенные скоупы, `/oauth/authorize` не выдаёт код, а отвечает `200`:

```json
{
  "consent_required": true,
  "client": { "client_id": "congix_…", "name": "Public app" },
  "scopes": ["openid", "email", "profile"]
}
```

В ответе есть `consent_url` — готовая страница согласия. Если запрос пришёл из браузера (`Accept: text/html`), API сразу делает на неё `302`.

Страница `GET /oauth/consent?ticket=…` рендерится сервером: имя клиента и список скоупов, две кнопки (`decision=allow` / `deny`), строгий CSP без скриптов, `Cache-Control: no-store`. Тикет одноразовый, живёт 5 минут и заменяет cookie-сессию, поэтому страница работает без Bearer-заголовка. Фронтенд может вместо страницы повторить тот же запрос с `decision=allow` или `decision=deny`.

Разрешённые скоупы запоминаются в `oauth_grants`, и следующие авторизации этого клиента проходят без экрана. Отказ — редирект с `error=access_denied`. При `prompt=none` без выданного согласия — редирект с `error=consent_required` (как требует OIDC).

Обмен кода:

```bash
curl -X POST "$APP_URL/oauth/token" \
  -H 'content-type: application/x-www-form-urlencoded' \
  --data-urlencode grant_type=authorization_code \
  --data-urlencode client_id="$CLIENT_ID" \
  --data-urlencode code="$CODE" \
  --data-urlencode redirect_uri="$REDIRECT_URI" \
  --data-urlencode code_verifier="$VERIFIER"
```

Ответ: `access_token`, `token_type: "Bearer"`, `expires_in`, `refresh_token`, `scope` и `id_token` при скоупе `openid`. Код одноразовый и живёт 5 минут; refresh-токен привязан к `client_id` и ротируется. Public-клиенты не имеют секрета и обязаны использовать PKCE, confidential — передают `client_secret` и при обмене кода, и при refresh.

### client_credentials

Только для confidential-клиентов: `grant_type=client_credentials`, `client_id`, `client_secret`, `scope?` (по умолчанию все скоупы клиента). Ответ — `access_token`, `token_type`, `expires_in`, `scope`, без refresh-токена и без `id_token`. Такой токен действует только в `/oauth/userinfo` (возвращает `sub` = `client_id`); пользовательские эндпоинты его отклоняют. Public-клиент получает `unauthorized_client`, скоуп вне списка клиента — `invalid_scope`.

Машинные токены хранятся в `client_tokens`, поэтому их можно отозвать досрочно: `POST /api/admin/oauth/clients/:clientId/revoke-tokens` (скоуп `admin:clients`) возвращает `{ "revoked": N }`, после чего отозванный токен сразу получает `401`. Новый токен выдаётся тем же `client_credentials`.

## Веб-интерфейс

Статический SPA живёт в `public/` и раздаётся самим API, без сборки и внешних CDN:

| Метод и путь | Описание |
|---|---|
| `GET /app` | Экран входа, регистрации, дашборд (обзор, 2FA, сессии, админка, OAuth-клиенты) |
| `GET /verify-email?token=…` | Подтверждение почты по ссылке из письма |
| `GET /reset-password?token=…` | Установка нового пароля по ссылке из письма |
| `GET /app/*` | Ассеты: `app.js`, `styles.css`, `favicon.svg` |

Страницы отдаются с `Cache-Control: no-store` и CSP (`default-src 'self'`, без inline-скриптов и внешних источников). Access-токен хранится только в памяти вкладки, refresh-токен — в `localStorage` и ротируется сервером; при 401 клиент один раз обновляет пару токенов и повторяет запрос. `GET /` по-прежнему отвечает JSON.

## Служебные эндпоинты

| Метод и путь | Описание |
|---|---|
| `GET /` | `{ "message": "Congix ID API is running" }` |
| `GET /health` | `200` + `{ status, database, uptime }`, `503` если БД недоступна |
| `GET /metrics` | Счётчики запросов в формате Prometheus; при заданном `METRICS_TOKEN` требует `Authorization: Bearer <token>` |

## Переменные окружения

| Переменная | Назначение |
|---|---|
| `DATABASE_URL` | Строка подключения к PostgreSQL (обязательна) |
| `PORT` | Порт API (по умолчанию 4000) |
| `APP_URL` | Публичный базовый URL для ссылок в письмах и issuer по умолчанию |
| `JWT_SECRET` | Подпись access-токенов и 2FA-тикетов (в production обязательна) |
| `DATA_ENCRYPTION_KEY` | Шифрование TOTP-секретов; при отсутствии берётся `JWT_SECRET` |
| `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL_DAYS` | Время жизни токенов (15 минут, 30 дней) |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, `LOGIN_RATE_LIMIT_MAX` | Лимиты попыток |
| `RATE_LIMIT_STORE` | `postgres` (по умолчанию: счётчики в `rate_limit_buckets`, общие для всех инстансов) или `memory` (только для одного процесса) |
| `TRUST_PROXY` | Число хопов прокси или подсеть для корректного IP |
| `CORS_ORIGINS` | Дополнительные origin через запятую. Origin Congix Code (`congix-code.uz`, `www.congix-code.uz`, `congix-code.netlify.app`) разрешены всегда |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Отправка писем; в production `SMTP_HOST` обязателен |
| `OIDC_ISSUER`, `OIDC_PRIVATE_KEY`, `OIDC_KEY_ID` | Issuer и RSA-ключ подписи ID-токенов (`OIDC_PRIVATE_KEY` обязателен в production) |
| `METRICS_TOKEN` | Если задан, `/metrics` требует Bearer-токен |

## Проверка

```bash
npm run typecheck
npm run build
npm run db:init          # применяет db/schema.sql
npm test                 # поднимает SMTP-фейк и два инстанса API, гоняет все наборы
```

`npm test` нужен `DATABASE_URL` на одноразовую базу; наборы лежат в `tests/`, в CI (`.github/workflows/ci.yml`) используется сервисный PostgreSQL. Раннер сам поднимает фейковый SMTP, два dev-инстанса и один production-инстанс (с проверкой fail-fast конфига, HSTS, CORS и `/metrics` с токеном).
