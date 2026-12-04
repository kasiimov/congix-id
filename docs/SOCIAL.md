# Подключение входа через внешние сервисы

Congix ID умеет входить через **Google, GitHub, GitLab и Yandex**. Провайдер появляется в интерфейсе активным только когда в окружении есть его `client_id` и `client_secret`; без ключей иконка показывается выключенной.

## Как это работает

1. Браузер открывает `GET /api/auth/oauth/<provider>`.
2. API подписывает state-тикет (JWT, 10 минут) и делает `302` на страницу провайдера.
3. Провайдер возвращает браузер на `GET /api/auth/oauth/<provider>/callback?code=…&state=…`.
4. API проверяет state, меняет код на access-токен, читает профиль и требует **подтверждённый email**.
5. Аккаунт ищется по email; если его нет — создаётся обычный `user` с недоступным случайным паролем.
6. API кладёт одноразовый код в `social_login_codes` и делает `302` на `/app#/social?code=…`.
7. SPA обменивает код через `POST /api/auth/oauth/exchange` и получает обычную пару токенов.

Токены никогда не попадают в URL, state защищает от подделки callback, а событие `social_login` пишется в аудит.

## Что нужно заранее

- Публичный `APP_URL` (в продакшене только HTTPS). Локально подойдёт `http://localhost:3000`.
- Для каждого провайдера — пара ключей и зарегистрированный callback:
  ```
  ${APP_URL}/api/auth/oauth/<provider>/callback
  ```
  Пример: `https://id.congix.uz/api/auth/oauth/google/callback`.
- Ключи храните только в окружении сервера (`.env`, секреты хостинга). В браузер они не попадают.

## Общий чек-лист для любого провайдера

- [ ] Создать OAuth-приложение в консоли провайдера.
- [ ] Вписать callback URL из примера выше (схема, домен и путь должны совпадать посимвольно).
- [ ] Положить `CLIENT_ID` и `CLIENT_SECRET` в окружение API.
- [ ] Перезапустить API (конфиг читается при старте).
- [ ] Проверить: `curl -s $APP_URL/api/auth/oauth/providers` → у нужного провайдера `"enabled": true`.
- [ ] Открыть `/app`, нажать иконку провайдера и пройти вход.
- [ ] Проверить в кабинете: сессия появилась, почта подтверждена, событие видно в аудите (для администратора).

## Google

1. Откройте [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services** → **Credentials**.
2. **Create credentials** → **OAuth client ID** → тип **Web application**.
3. **Authorized redirect URIs**: `${APP_URL}/api/auth/oauth/google/callback`.
4. Скопируйте **Client ID** и **Client secret**.

```env
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
```

Запрашиваемые права: `openid email profile`. Google возвращает `email_verified`; аккаунты с неподтверждённой почтой отклоняются.

## GitHub

1. GitHub → **Settings** → **Developer settings** → **OAuth Apps** → **New OAuth App**.
2. **Homepage URL**: `APP_URL`.
3. **Authorization callback URL**: `${APP_URL}/api/auth/oauth/github/callback`.
4. Создайте приложение и сгенерируйте **Client secret**.

```env
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
```

Права: `read:user user:email`. API отдельно запрашивает `/user/emails` и берёт только **primary + verified** адрес: публичный email в профиле GitHub не считается подтверждённым.

## GitLab

1. [gitlab.com](https://gitlab.com/) → аватар → **Preferences** → **Applications**.
2. **Redirect URI**: `${APP_URL}/api/auth/oauth/gitlab/callback`.
3. **Scopes**: `read_user`. Приложение confidential (с секретом).

```env
GITLAB_CLIENT_ID=...
GITLAB_CLIENT_SECRET=...
```

Сейчас поддерживается gitlab.com. Для self-hosted GitLab нужен свой домен — поменяйте `https://gitlab.com/oauth/authorize` и `/oauth/token`, `/api/v4/user` в `src/social.ts`.

## Yandex

1. [oauth.yandex.ru](https://oauth.yandex.ru/) → **Создать приложение** → **Веб-сервисы**.
2. **Redirect URI**: `${APP_URL}/api/auth/oauth/yandex/callback`.
3. Доступы: **email** и данные профиля (логин, имя).
4. Скопируйте **ClientID** и **Client secret**.

```env
YANDEX_CLIENT_ID=...
YANDEX_CLIENT_SECRET=...
```

Yandex возвращает уже подтверждённый `default_email`, поэтому дополнительная проверка не нужна.

## Локальная проверка

```bash
# .env
APP_URL=http://localhost:3000
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...

npm run build && npm start
curl -s http://localhost:3000/api/auth/oauth/providers
```

Для localhost провайдеры разрешают `http`; для любого другого домена нужен HTTPS. Callback в консоли провайдера должен указывать на тот же `APP_URL`, с которого вы тестируете.

## Частые ошибки

| Симптом | Причина | Что делать |
|---|---|---|
| `redirect_uri_mismatch` у провайдера | callback не совпадает с зарегистрированным | Добавьте точный `${APP_URL}/api/auth/oauth/<provider>/callback` |
| Иконка выключена, `enabled: false` | нет пары ключей | Заполните `*_CLIENT_ID` и `*_CLIENT_SECRET`, перезапустите API |
| `503` при клике | провайдер не сконфигурирован | То же: добавить ключи |
| Редирект с `error=email_unverified` | у провайдера почта не подтверждена | Подтвердите email у провайдера или войдите паролем |
| `error=no_email` | провайдер не отдал email | Проверьте права приложения (scope) |
| `error=expired` | state старше 10 минут или потерян | Повторите вход |
| `401` на `/oauth/exchange` | код использован или истёк (10 минут) | Начните вход заново |
| Вход есть, но паролем не войти | соцаккаунт создан со случайным паролем | «Забыли пароль?» → сброс |

## Безопасность

- Секреты провайдеров живут только на сервере; в `public/` их нет.
- `state` подписывается `JWT_SECRET` и привязан к провайдеру.
- Одноразовый код живёт 10 минут и гасится при обмене; в URL попадает только он.
- Аккаунт связывается по подтверждённому email; заблокированный аккаунт получает `error=blocked`.
- При первом входе создаётся роль `user`, пароль недоступен до сброса.
- Событие `social_login` попадает в `audit_log` с IP и User-Agent.

## Добавить ещё одного провайдера

1. `src/social.ts`: добавьте id в `SocialProviderId`, `PROVIDER_NAMES` и ветку в `buildProvider` (authorize URL, обмен кода, профиль).
2. `src/config.ts`: добавьте пару `clientId` / `clientSecret` в `social`.
3. `.env.example`: допишите переменные.
4. `public/app.js`: добавьте иконку в `SOCIAL_ICONS` (кнопка появится сама, список приходит из API).
5. `docs/SOCIAL.md`: допишите раздел с консолью провайдера и callback.

Провайдер без подтверждённого email подключать нельзя: иначе чужой человек сможет занять чужой адрес.
