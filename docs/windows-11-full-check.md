# Приёмочный прогон на Windows 11 с NVIDIA GPU

Инструкция для проверки полного Docker-развёртывания на отдельном мощном ПК с Windows 11. Она закрывает P3 и помогает выполнить P4/P5 из [чек-листа](progress.md#подготовка-к-оценке-и-сдаче): чистый запуск, загрузку моделей, все четыре инструмента и подключение VSCode Copilot.

На этой машине (macOS) сценарий не выполнялся: проверить его можно только на Windows 11 с Docker Desktop. Команды ниже даны для PowerShell.

## Что понадобится

| Требование | Значение |
|---|---|
| ОС | Windows 11 с обновлениями; включён WSL 2 |
| Docker | Docker Desktop с движком **WSL 2** (не Hyper-V) |
| GPU | NVIDIA; для ускорения нужен актуальный драйвер с поддержкой WSL 2 GPU Paravirtualization |
| VRAM | 8 ГБ достаточно для примера `llama3.1:8b`; при меньшем объёме Ollama может частично считать на CPU |
| Диск | Не меньше 15 ГБ свободно: образы, около 6 ГБ моделей и данные ChromaDB |
| Сеть | Доступ к Docker Hub и реестру моделей Ollama на время первого запуска |
| Git | Git for Windows или другой клиент с `git` в `PATH` |

Запуск без GPU тоже допустим: Compose по умолчанию работает на CPU. GPU ускоряет эмбеддинги и генерацию, но не является требованием задания.

## 1. Подготовить Docker и проверить GPU

1. Установи или обнови [Docker Desktop](https://www.docker.com/products/docker-desktop/) и запусти его.
2. В **Settings → General** проверь, что включён **Use the WSL 2 based engine**, и примени изменения.
3. Обнови WSL и драйвер NVIDIA (ссылка на драйверы CUDA для WSL 2 — в [официальных требованиях Docker Desktop](https://docs.docker.com/desktop/features/gpu/)):

```powershell
wsl --update
wsl --status
```

4. Проверь Docker и Compose:

```powershell
docker version
docker compose version
```

5. Проверь, что контейнер видит GPU:

```powershell
docker run --rm --gpus all nvidia/cuda:12.0-base nvidia-smi
```

Команда должна напечатать таблицу `nvidia-smi` с именем видеокарты. Если появляется ошибка вида `could not select device driver` или `no CUDA-capable device`, не переходи к GPU-режиму: проверь движок WSL 2, обнови драйвер NVIDIA, перезагрузи ПК. Без GPU продолжай по базовому сценарию на CPU.

## 2. Клонировать проект

```powershell
git clone https://github.com/hrustalevdev/corrective-rag-mcp.git
cd corrective-rag-mcp
```

Полный Compose не требует `.env`: адреса `ollama` и `chromadb` заданы внутри файла. `.env` нужен только для переопределения коллекции или параметров. Если он нужен, создай его копию:

```powershell
Copy-Item .env.example .env
```

Для приёмочного прогона выбери отдельную коллекцию, чтобы не смешать данные с другими проверками. Например, добавь в `.env`:

```dotenv
CHROMA_COLLECTION=rag_w11_acceptance
```

Не используй `localhost` в `OLLAMA_BASE_URL` для этого сценария: app обращается к сервису `ollama` внутри Compose-сети.

Проверь, что порты 8000 и 11434 свободны. Если на хосте уже запущена нативная Ollama, останови её: она занимает 11434.

```powershell
Get-NetTCPConnection -LocalPort 8000,11434 -ErrorAction SilentlyContinue
```

## 3. Запустить полный Compose

Базовый сценарий совпадает с процессом сдачи из задания:

```powershell
docker compose up --build
```

Первый запуск собирает образ app, скачивает `bge-m3` и `llama3.1:8b` и занимает заметное время. Дождись строки о завершении `ollama-models` с кодом 0. Если задача завершилась с ненулевым кодом, app не стартует: смотри раздел «Если что-то пошло не так».

Во втором терминале проверь состояние:

```powershell
docker compose ps
```

Ожидается:

- `chromadb` — запущен и `healthy`;
- `ollama` — запущен;
- `ollama-models` — завершился с кодом 0;
- `app` — запущен.

Проверь, что обе модели доступны внутри контейнера:

```powershell
docker compose exec ollama ollama list
```

Сохрани доказательства первого запуска:

```powershell
New-Item -ItemType Directory -Force evidence
docker compose ps | Tee-Object evidence\compose-ps.txt
docker compose logs ollama-models | Tee-Object evidence\ollama-models.log
docker compose logs app | Tee-Object evidence\app.log
docker compose images | Tee-Object evidence\images.txt
```

## 4. Опционально: включить NVIDIA GPU

Этот шаг не заменяет базовый прогон, а ускоряет его. Пропусти его, если `nvidia-smi` из шага 1 не работает.

Базовый режим уже подтвердил запуск сервисов и наличие моделей. Дальше функциональные проверки из раздела 6 можно выполнить в GPU-режиме: app и ChromaDB те же, отличается только запуск Ollama. Если нужен строго базовый сценарий без override, выполни раздел 6 до перехода на GPU.

Останови CPU-вариант, не удаляя данные:

```powershell
docker compose down
```

Запусти с дополнительным файлом `docker-compose.gpu.yml`, который резервирует GPU для сервиса Ollama:

```powershell
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up --build
```

Проверь по логам, что Ollama действительно использует GPU. В строке о вычислительном устройстве должно быть `library=cuda` и имя видеокарты; при CPU там будет `library=cpu`:

```powershell
docker compose -f docker-compose.yml -f docker-compose.gpu.yml logs ollama | Select-String "inference compute"
```

Отдельно проверь загрузку GPU на практике: задай вопрос через `ask_question`, затем выполни

```powershell
docker compose -f docker-compose.yml -f docker-compose.gpu.yml exec ollama ollama ps
```

В колонке `PROCESSOR` загруженная модель должна быть на GPU (например, `100% GPU`), а не `100% CPU`. Дополнительно посмотри диспетчер задач или `nvidia-smi` на хосте во время индексации. Если Ollama ушла в CPU, повтори шаг 1: чаще всего причина в драйвере или движке Docker.

Для GPU-режима клиент MCP запускается с теми же двумя файлами:

```text
docker compose -f C:/путь/к/проекту/docker-compose.yml -f C:/путь/к/проекту/docker-compose.gpu.yml run --rm --no-deps -T app
```

Самому app GPU не нужен: модели работают в контейнере `ollama`.

## 5. Подключить MCP к VSCode Copilot

Проверку выбора инструментов лучше проводить в отдельной пустой папке, чтобы Copilot не мог ответить прямым чтением `sample_docs`. Создай, например, `C:\rag-check-client` и открой её в VSCode.

1. Включи GitHub Copilot и режим агента в чате.
2. Создай в этой папке `.mcp.json` с абсолютными путями к своей копии проекта. В JSON используй прямые слэши. Замени `C:/corrective-rag-mcp` на фактический путь; пробелы в пути допустимы.

```json
{
  "mcpServers": {
    "rag-knowledge-base": {
      "type": "stdio",
      "command": "docker",
      "args": [
        "compose",
        "-f",
        "C:/corrective-rag-mcp/docker-compose.yml",
        "run",
        "--rm",
        "--no-deps",
        "-T",
        "app"
      ],
      "tools": ["*"]
    }
  }
}
```

Для внешней Ollama или GPU-режима добавь второй `-f` с соответствующим файлом, как показано выше и в [mcp-config-external-example.json](../mcp-config-external-example.json).

3. Если VSCode использует editor-managed `.vscode/mcp.json`, создай сервер через интерфейс добавления MCP: у этого формата корневой ключ `servers`, а не `mcpServers`. Формат зависит от версии клиента — см. [справку VSCode](https://github.com/microsoft/vscode-docs/blob/main/docs/agents/reference/mcp-configuration.md).
4. Разреши запуск сервера `rag-knowledge-base` для доверенной папки и включи его инструменты для чата агента.
5. Убедись, что видны `index_folder`, `index_status`, `find_relevant_docs`, `ask_question`. Если сервер не появился, проверь вывод MCP в VSCode, JSON-синтаксис и что Docker Desktop запущен.

Файл `.mcp.json` содержит локальные пути и исключён из Git. Не копируй демо-документы в клиентскую папку.

## 6. Проверки

Выполняй по порядку и записывай результат в таблицу из раздела 7. Ожидаемые значения относятся к текущему демо-корпусу и конфигурации; число чанков может отличаться, только если менялись документы или разбиение.

| № | Действие | Ожидаемый результат |
|---|---|---|
| 1 | Вызови `index_status` | Пустая коллекция: статус `empty`, 0 файлов и чанков |
| 2 | Вызови `index_folder` с путём `/app/sample_docs` | Успешное завершение; 26 файлов, около 767 чанков |
| 3 | Вызови `index_status` | `ready`, 26 файлов и то же число чанков, время последней индексации |
| 4 | Вызови `find_relevant_docs` с запросом `dragon abilities`, `top_k: 5` | До пяти чанков с источниками и score; LLM не вызывается |
| 5 | Задай в чате без имени инструмента: «На каком порту работает внутренний API Void Protocol?» | Агент сам вызывает MCP; ответ содержит **51847** и документ-источник |
| 6 | Спроси: «Сколько минут аудио записано на Resonance Beacon и на каком языке?» | Ответ **37 минут** на неизвестном языке, источник `config/quests-database.json` |
| 7 | Попроси проиндексировать несуществующую папку, например `/app/no-such-dir` | Ошибка `isError`; предыдущий индекс не уничтожен |
| 8 | Вызови `find_relevant_docs` с `top_k: 0` или `top_k: 21` (например, через MCP Inspector или прямой вызов инструмента) | Ошибка валидации аргумента; сервер не падает |
| 9 | Останови сервис Ollama (`docker compose stop ollama`) и задай вопрос | Понятная ошибка внешнего сервиса, а не зависание |
| 10 | Запусти Ollama снова (`docker compose start ollama`) и задай вопрос | Ответ снова приходит |
| 11 | Переподключи MCP-сервер в VSCode или перезапусти окно | `index_status` снова `ready`, 26 файлов и прежнее число чанков без переиндексации |
| 12 | Выполни поиск `NASD-1847` | Находится станция New Amora; BM25 восстановлен после перезапуска |

Отдельно оцени оформление ответа: в результате `ask_question` источники должны быть в поле `sources`, а в итоговом тексте Copilot желательно и упоминание документа. Если клиент не выводит цитату, зафиксируй это как ограничение клиента, но проверь, что сервер вернул `sources`.

В шагах 9–10 команды `stop`/`start` выполняй с тем же набором файлов, с которым запускал режим: для GPU-профиля добавляй `-f docker-compose.gpu.yml`.

Если Copilot ответил фактом без вызова MCP, проверь ленту вызовов. Ответ из прямого чтения файлов не подтверждает RAG. Повтори вопрос в новом чате в отдельной клиентской папке.

## 7. Собрать доказательства

Заполни таблицу фактами своего прогона. Она же подходит для переноса в [findings](findings.md).

| Проверка | Результат | Время | Доказательство |
|---|---|---|---|
| Версия Windows и Docker | | | `winver`, `docker version` |
| GPU и `nvidia-smi` в контейнере | | | вывод команды |
| Сборка образа | | | `docker compose images` |
| Загрузка моделей | | | лог `ollama-models` |
| Первая индексация | 26 файлов / ≈767 чанков | | ответ `index_folder` |
| Поиск без LLM | | | ответ `find_relevant_docs` |
| Ответ про порт | 51847 | | скриншот чата и/или `ask_question` |
| Ответ про Resonance Beacon | 37 минут | | скриншот чата |
| Ошибка пути | `isError` | | вывод инструмента |
| Неверный `top_k` | ошибка валидации | | вывод инструмента |
| Отказ Ollama | ошибка | | лог/ответ |
| Восстановление индекса | ready / 26 файлов | | `index_status` после переподключения |
| Самостоятельный выбор инструмента | да/нет | | лента вызовов Copilot |

Дополнительно сохрани:

```powershell
docker compose ps | Tee-Object evidence\final-compose-ps.txt
docker compose logs app | Tee-Object evidence\final-app.log
docker compose logs ollama | Tee-Object evidence\final-ollama.log
```

Логи и скриншоты не коммить в репозиторий: папка `evidence/` добавлена в `.gitignore`. В [progress](progress.md) и [findings](findings.md) внеси дату, железо, версии, длительности и ограничения прогона. Успешный `docker compose up` сам по себе не доказывает клиентский сценарий: нужны вызовы из Copilot.

## 8. Если что-то пошло не так

| Симптом | Что проверить |
|---|---|
| `docker` не найден | Docker Desktop запущен; перезапусти терминал после установки |
| `ollama-models` завершился с ошибкой | Логи `docker compose logs ollama-models`; свободное место и сеть; повтори `docker compose up ollama-models`, затем `docker compose up --build` |
| `chromadb` не становится `healthy` | `docker compose logs chromadb`; порт 8000 не занят; подожди дольше — healthcheck повторяется |
| app стартует, но индекс пустой | В логах app ищи `restore attempt`; проверь коллекцию и что ChromaDB была `healthy` |
| GPU не используется | Шаг 1; движок WSL 2; обновление драйвера; перезагрузка; `library=cuda` в логах Ollama |
| MCP-сервер не появился в VSCode | JSON и абсолютные пути; Docker Desktop; команда `docker compose ... config --quiet`; вывод MCP в VSCode |
| Copilot отвечает без MCP | Отдельная пустая папка; инструменты включены в чате; новый чат; лента вызовов |
| Индексация идёт очень долго | На CPU это ожидаемо; включи GPU-профиль или дождись завершения |
| Коллекция содержит старые данные | Для прогона задай новое `CHROMA_COLLECTION` до запуска Compose и клиента |

## 9. Остановка

```powershell
docker compose down
```

Повторяй эту команду без `-v`: данные ChromaDB сохраняются в volume. Для GPU-режима передавай те же два файла, что и при запуске. `down -v` удаляет базу и допустим только для одноразовой тестовой коллекции.

## Границы инструкции

- Сценарий не выполнялся на Windows 11 в этом репозитории; шаги основаны на официальной документации Docker Desktop, Ollama и на уже проверенном коде Compose.
- Внешний режим Mac сюда не входит: его команды и ограничения — в [README](../README.md#сценарий-2-mac-с-внешней-ollama), [краткой инструкции для Mac](mac-check.md) и [ADR](decisions/2026-12-06-deployment-modes.md).
- Числа в таблицах — ожидаемые для текущего корпуса, а не универсальные benchmark; фактическое время зависит от железа и первого скачивания моделей.
- Проверка на мощном ПК подтверждает инфраструктурный сценарий; самостоятельный выбор инструментов Copilot зависит от версии клиента и модели и фиксируется отдельно.
