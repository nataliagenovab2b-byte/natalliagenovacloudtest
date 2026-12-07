# Контактная форма для клиник

Сайт `natalliagenovacloudtest` уже развёрнут в Cloudflare как Worker только со статическими файлами. Поэтому `Pages Functions` в нём не запускаются. Этот отдельный Worker обслуживает **только** точный маршрут `natalliagenova.com/api/contact`; все страницы и существующий GitHub → Cloudflare деплой остаются на прежнем Worker.

## Настройки Cloudflare

1. Worker `natalliagenova-contact`, код `src/index.js`, конфигурация `wrangler.jsonc`, маршрут `natalliagenova.com/api/contact` в зоне `natalliagenova.com`. У сайта уже есть Custom Domain на том же домене; Worker Route имеет приоритет на своём пути.
2. Секрет Worker `TURNSTILE_SECRET_KEY` — приватный ключ Turnstile, переданный владельцем сайта. Добавлять как **Secret**, не как обычную переменную и не в Git.
3. Email Sending binding `EMAIL`, ограниченный `destination_address: request@natalliagenova.com`. Отправитель в коде: `website@natalliagenova.com`; адрес для ответа берётся из заявки.
4. Turnstile widget с публичным site key в `figma-preview/b2b.js`: Managed, разрешённый hostname `natalliagenova.com`. Если используется `www`, его надо отдельно разрешить и настроить маршрут для `www`.
5. Email Sending для `natalliagenova.com` уже имеет статус Enabled / Configured в аккаунте Cloudflare (проверено 7 декабря 2026). `request@natalliagenova.com` уже Verified. На бесплатном плане письма можно отправлять только на подтверждённые адреса.
6. Существующие MX-записи и Email Routing не изменять. Для этого Worker никаких изменений DNS почты не требуется.

Для развёртывания через Wrangler после входа в аккаунт: `cd contact-worker && npx wrangler deploy`. Секрет задаётся отдельно: `npx wrangler secret put TURNSTILE_SECRET_KEY`. Сайт продолжает публиковаться текущей GitHub-интеграцией без изменения команды сборки.

## Проверка

`npm run check && npm run test:api && npm run build` проверяет синтаксис, отказ при неверной форме/проверке и принятие заявки только после успешного ответа `EMAIL.send()`. Для сквозной проверки после развёртывания следует отправить тестовую заявку с `natalliagenova.com/b2b.html`, проверить статус API `202`, затем наличие письма в ящике `request@natalliagenova.com` и запись в Cloudflare Email Sending Activity log. Ответ `202` означает принятие сервисом отправки, а не доставку в ящик.
