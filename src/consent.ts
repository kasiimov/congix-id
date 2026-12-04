export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STYLE = `
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center;
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: #f4f5f7; color: #16181d; padding: 24px;
  }
  main { width: 100%; max-width: 420px; background: #fff; border-radius: 16px;
    padding: 32px; box-shadow: 0 12px 40px rgba(16, 20, 30, .12); }
  h1 { font-size: 20px; margin: 0 0 8px; }
  p { margin: 0 0 16px; color: #4a5160; line-height: 1.5; }
  ul { margin: 0 0 24px; padding-left: 20px; color: #16181d; }
  li { margin-bottom: 6px; }
  .actions { display: flex; gap: 12px; }
  button { flex: 1; font: inherit; font-weight: 600; padding: 12px 16px;
    border-radius: 10px; border: 1px solid transparent; cursor: pointer; }
  .allow { background: #2563eb; color: #fff; }
  .allow:hover { background: #1d4ed8; }
  .deny { background: #fff; color: #16181d; border-color: #c9ced8; }
  .deny:hover { background: #f0f2f5; }
  @media (prefers-color-scheme: dark) {
    body { background: #0f1115; color: #e8eaf0; }
    main { background: #171a21; box-shadow: none; }
    p { color: #a3aab8; }
    ul { color: #e8eaf0; }
    .deny { background: #171a21; color: #e8eaf0; border-color: #3a4150; }
    .deny:hover { background: #1f232c; }
  }
`;

export interface ConsentPageInput {
  clientName: string;
  scopes: string[];
  ticket: string;
  userEmail: string;
}

export function renderConsentPage(input: ConsentPageInput): string {
  const scopes = input.scopes
    .map((scope) => `<li><code>${escapeHtml(scope)}</code></li>`)
    .join('\n');

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Доступ к аккаунту — Congix ID</title>
  <style>${STYLE}</style>
</head>
<body>
  <main>
    <h1>Разрешить доступ?</h1>
    <p><strong>${escapeHtml(input.clientName)}</strong> запрашивает доступ к аккаунту
      ${escapeHtml(input.userEmail)}.</p>
    <p>Приложение получит:</p>
    <ul>
${scopes}
    </ul>
    <form method="post" action="/oauth/consent" class="actions">
      <input type="hidden" name="ticket" value="${escapeHtml(input.ticket)}">
      <button class="allow" type="submit" name="decision" value="allow">Разрешить</button>
      <button class="deny" type="submit" name="decision" value="deny">Отклонить</button>
    </form>
  </main>
</body>
</html>`;
}

export function renderConsentError(message: string): string {
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Ссылка недоступна — Congix ID</title>
  <style>${STYLE}</style>
</head>
<body>
  <main>
    <h1>Запрос устарел</h1>
    <p>${escapeHtml(message)}</p>
  </main>
</body>
</html>`;
}
