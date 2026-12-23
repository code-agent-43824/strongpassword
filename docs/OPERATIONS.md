# Эксплуатация: деплой в прод

Push в `main` выкатывает сайт и MCP-сервис на strongpassword.site. Это делает джоба
`deploy-production` в `.github/workflows/check.yml`, но только после зелёной джобы `test`
и только если в сообщении head-коммита нет `[skip deploy]`.

## Как устроен деплой

1. CI упаковывает ревизию через `git archive` и по SSH кладёт архив в
   `~/strongpassword-deploy/incoming/` пользователя деплоя.
2. На сервере запускается `scripts/deploy-production.sh` из той же ревизии. Скрипт:
   - собирает неизменяемый релиз в `/var/www/strongpassword-releases/<sha>`;
   - прогоняет там тесты и проверку синтаксиса на Node сервера (`NODE_BIN` в скрипте);
   - поднимает канарейку MCP на свободном порту и проверяет `/mcp/health`;
   - убирает из релиза файлы для разработки, перечисленные в `scripts/dev-only.txt`: на сайт
     попадают только файлы сайта;
   - атомарно переключает симлинк `/var/www/strongpassword` на новый релиз и перезапускает
     `strongpassword-mcp.service`;
   - проверяет локальный и публичный `/mcp/health`, то, что главная страница отдаёт
     `index.html` нового релиза, и что заголовок `x-markdown-tokens` равен числу слов
     `index.md` нового релиза.
3. Если любая проверка после переключения падает, скрипт сам возвращает симлинк на прежний
   релиз и перезапускает сервис.
4. Хранятся последние релизы (их число задаёт `KEEP_RELEASES` в скрипте) и предыдущий.
   Каталоги `pre-cicd-*` не удаляются никогда.

Пути в Caddy и в systemd-юните не меняются: оба по-прежнему смотрят в
`/var/www/strongpassword`, просто теперь это симлинк. Файлы `deploy/caddy.example` и
`deploy/strongpassword-mcp.service` — справочные копии: деплой их не применяет, правка
на сервере делается вручную.

Если в production-окружении на GitHub не заданы `PRODUCTION_*`, джоба только выводит
предупреждение и ничего не выкатывает; ствол при этом остаётся зелёным.

## Одноразовая настройка

Её делает владелец: нужен доступ к серверу и права администратора репозитория.

1. **Пользователь деплоя** — тот, от которого работает сервис (`User=` в
   `deploy/strongpassword-mcp.service`). Скрипту нужен `sudo` без пароля для `install`, `ln`,
   `mv` и `systemctl restart`. Проверка на сервере: `sudo -n true && echo ok`.
2. **Ключ деплоя.** На своей машине:

   ```bash
   ssh-keygen -t ed25519 -N '' -C strongpassword-deploy -f strongpassword-deploy
   ```

   Содержимое `strongpassword-deploy.pub` нужно дописать в `~/.ssh/authorized_keys`
   пользователя деплоя на сервере.
3. **Отпечаток сервера:**

   ```bash
   ssh-keyscan -t ed25519 strongpassword.site
   ```

   Сверьте его с выводом `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` на самом сервере.
4. **GitHub → Settings → Environments → `production`** (окружение появится само после первого
   запуска джобы, его можно создать и заранее):
   - Variables: `PRODUCTION_HOST` = `strongpassword.site`, `PRODUCTION_USER` = пользователь из п. 1;
   - Secrets: `PRODUCTION_SSH_KEY` = приватный ключ `strongpassword-deploy`,
     `PRODUCTION_KNOWN_HOSTS` = строка из п. 3.
5. **Заголовок `x-markdown-tokens`.** В конфиге Caddy на сервере замените фиксированное
   число на чтение файла из релиза, как в `deploy/caddy.example`:

   ```
   header x-markdown-tokens "{file./var/www/strongpassword/.markdown-tokens}"
   ```

   Затем `sudo systemctl reload caddy` и проверка:

   ```bash
   curl -sI -H 'Accept: text/markdown' https://strongpassword.site/ | grep -i x-markdown-tokens
   ```

   Значение должно совпасть с `cat /var/www/strongpassword/.markdown-tokens`. Пока в конфиге
   стоит фиксированное число, деплой, который меняет `index.md`, откатится.
6. **Первый деплой** — следующий push в `main` или «Re-run» последнего запуска Check.
   Скрипт переносит нынешний вручную скопированный каталог в
   `/var/www/strongpassword-releases/pre-cicd-<время>` и ставит на его место симлинк.

## Правки конфига Caddy

CI конфиг Caddy не трогает: `deploy/caddy.example` — образец, и каждую его правку владелец
переносит на сервер руками, затем `sudo systemctl reload caddy`.

Правки от 2026-12-23, проверены на локальном Caddy 2.11.9:

- `Vary: Accept` у HTML-версии главной;
- `handle_errors`: неизвестный адрес отдаёт `404.html` с кодом 404;
- `Cache-Control: no-cache` для файлов сайта; `no-store` от MCP остаётся.

Проверка:

```bash
curl -sI https://strongpassword.site/ | grep -iE '^(vary|cache-control)'
```

```bash
curl -s -w '%{http_code}\n' https://strongpassword.site/no-such-page | tail -3
```

```bash
curl -sI https://strongpassword.site/mcp/health | grep -i '^cache-control'
```

## Проверка по расписанию

`.github/workflows/uptime.yml` каждые полчаса запускает `scripts/check-live.sh`. Если сайт
не ответил трижды подряд, открывается issue на владельца; когда сайт снова отвечает, issue
закрывается. GitHub может запускать проверку с задержкой и отключает расписание после 60 дней
без активности в репозитории (включается во вкладке Actions).

## Проверка после деплоя

- В логе джобы `deploy-production` есть строка `deployed <sha>`.
- `curl -s https://strongpassword.site/mcp/health` отвечает `"ok":true`.
- `cat /var/www/strongpassword/.release-revision` на сервере показывает выкаченный коммит.

## Ручной откат

```bash
sudo ln -sfn /var/www/strongpassword-releases/<sha> /var/www/strongpassword.next
sudo mv -Tf /var/www/strongpassword.next /var/www/strongpassword
sudo systemctl restart strongpassword-mcp.service
```
