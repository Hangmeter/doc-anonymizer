# Эксперимент DeepSeek на синтетических примерах

Это отдельная команда разработки. Она не включена в веб-приложение, Docker-образ или резервный маршрут модели. Не используйте в эксперименте документы пользователей, даже если они уже обезличены: в публичный API отправляется только вымышленный текст из встроенного списка.

## Запуск

Из корня репозитория, в Node.js 20+; зависимостей npm и базы данных не нужно.

```sh
node backend/tools/deepseek-eval.js --list
node backend/tools/deepseek-eval.js --local-contract
node backend/tools/deepseek-eval.js --local mixed
node backend/tools/deepseek-eval.js --local probe-inn-context
```

`--list` показывает 18 ID и их группы. `--local-contract` считает общий офлайн-результат по 15 примерам текущего контракта. `--local <id>` даёт разбор одного примера; для группы `probe` это наблюдение, а не оценка по контракту.

Для **одного потенциально платного запроса** из Bash:

```bash
read -r -s -p 'DeepSeek API key: ' DEEPSEEK_API_KEY; printf '\n'
export DEEPSEEK_API_KEY
node backend/tools/deepseek-eval.js --live mixed
unset DEEPSEEK_API_KEY
```

Исходные ID `mixed`, `repeat`, `negative` сохранены. Остальные см. в `--list` или в [зафиксированном синтетическом наборе](../backend/tools/deepseek-fixtures.json). Команда не читает stdin, произвольные пути и текст аргументов. Без режима `--live` запроса нет. Не вставляйте ключ в команды, комментарии, Git или чат. Команда выполняет один запрос без повторов и редиректов, с таймаутом 15 секунд. Модель: `deepseek-flash`, без reasoning, с JSON-ответом и пределом 800 токенов вывода. Используется [официальный API Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/).

## Как читать отчёт

Группа `contract` содержит 3 исходных и 12 новых тестов. Локальные правила и модель сравниваются с одной ручной разметкой, зафиксированной до прогонов. Совпадение точное: тип и диапазон UTF-16 должны совпасть. Для модели диапазон определяется по дословному тексту и номеру его непересекающегося вхождения слева направо (с 1). Ошибка границ или категории считается и лишней находкой, и пропуском правильной.

- `truePositive` — совпавшие находки, `falsePositive` — лишние, `falseNegative` — пропуски. `byType` показывает те же числа для email, телефонов и ИНН.
- `invalid` — часть лишних находок: дубли, несуществующие вхождения и некорректные элементы. `unclassified` — подмножество `invalid`, которое невозможно отнести ни к одному типу. Сумма FP по типам плюс `unclassified` равна общему FP. Некорректный или обрезанный ответ целиком считается ошибкой запуска, а не нулём находок.
- Группа `probe` (Unicode-email, телефон с типографскими тире, ИНН в поле «Номер заявки») идёт отдельно: `fullMatch` означает, что весь искомый фрагмент предложен в нужной категории. `otherFindings` и `invalid` помогают понять остальной ответ. Эти случаи не входят в итоговые TP/FP/FN; `fullMatch` для номера заявки — предложение проверить, а не доказательство, что это ИНН.
- Отчёт содержит только ID, группу, модель, счётчики и признаки совпадения. Текст, сырой ответ, заголовки и ключ не выводятся.

Для сравнения выбранных запусков DeepSeek сохраняйте один JSON на каждый ID и суммируйте счётчики только для `group: "contract"`, не смешивая повторные прогоны одного ID и группу `probe`. Сравнивайте локальные и облачные результаты на одном и том же наборе ID. Команды пакетного live-запуска нет.

Если установлен `jq`, сохранённые JSON-отчёты можно свести без сети. Пример читает только готовые отчёты, исключает `probe` и не даёт дважды посчитать один ID:

```sh
jq -s '
def sum_counts($scores):
  reduce $scores[] as $s ({truePositive: 0, falsePositive: 0, falseNegative: 0};
    .truePositive += $s.truePositive | .falsePositive += $s.falsePositive |
    .falseNegative += $s.falseNegative);
map(select(.group == "contract" and .deepseek != null)) as $r |
($r | map(.fixture)) as $ids |
if ($ids | length) == 0 then error("no contract reports")
elif ($ids | length) != ($ids | unique | length) then error("duplicate fixture ID")
else {
  fixtures: $ids,
  byType: (reduce ["email", "phone", "inn"][] as $type ({};
    .[$type] = {
      local: sum_counts($r | map(.local.byType[$type])),
      deepseek: sum_counts($r | map(.deepseek.byType[$type]))
    })),
  unclassified: ($r | map(.deepseek.unclassified) | add)
} end
' reports/*.json
```

Первый ручной прогон на трёх исходных примерах дал 5 из 5 совпадений у обоих методов, без пропусков и лишних находок. Это дымовая проверка, не результат расширенного набора. В CI весь обмен с DeepSeek подменён моками; реальные метрики расширенного набора ещё не получены.
