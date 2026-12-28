# Скиллы для браузерных игр и сайтов

Собрано 28 декабря 2026. Скачан и просмотрен 31 репозиторий. Скиллы для Roblox и Unreal здесь не повторяются: 98 таких уже лежат в ветке `claude/pensive-hawking-e8433v`.

**Что значит «проверен».** Для каждого скилла из списков ниже:

- посмотрены автор, лицензия, дата последнего изменения и число звёзд;
- прочитана инструкция целиком или её начало: у больших наборов это 1–4 главных скилла, а не все;
- скрипты просканированы на отправку данных, чтение ключей и запуск чужих программ, а тексты — на невидимые символы и скрытые указания.

Ничего не устанавливалось и не запускалось. Команды установки взяты из описаний авторов и файлов плагинов, но не испытаны.

## С чего начать

| Для чего | Скилл |
|---|---|
| Claude сам играет в игру и ищет ошибки | `web-game-playtest` |
| Удары и прыжки ощущаются сильнее | `game-feel` |
| Эффекты, графика и интерфейс 3D-игры | `threejs-game-skills`, 7 скиллов из 10 |
| Игра или сайт удобны на телефоне | `mobile-native` |
| Проверка внешнего вида сайта | `web-design-guidelines` |
| Скорость, доступность и поиск Google | `web-quality-skills` |

Больше сразу не ставить: описания всех скиллов занимают память Claude в каждом чате, а похожие скиллы мешают друг другу.

## Игры

| № | Репозиторий | Звёзды | Лицензия | Изменён | Польза |
|---|---|---|---|---|---|
| 1 | [gamedev-skills/awesome-gamedev-agent-skills](https://github.com/gamedev-skills/awesome-gamedev-agent-skills) | 18,8 тыс. | Apache 2.0 | 28.12.2026 | проверка игры, ощущение удара, звук, интерфейс, ИИ врагов |
| 2 | [majidmanzarpour/threejs-game-skills](https://github.com/majidmanzarpour/threejs-game-skills) | 4,1 тыс. | MIT | 10.12.2026 | 3D-игры в браузере: эффекты, графика, экраны, выпуск |
| 3 | [CloudAI-X/threejs-skills](https://github.com/CloudAI-X/threejs-skills) | 5,8 тыс. | MIT | 23.12.2026 | справочник по three.js: свет, модели, физика, скорость |
| 4 | [phaserjs/phaser](https://github.com/phaserjs/phaser/tree/master/skills) | 41,2 тыс. | MIT | 10.12.2026 | официальные скиллы движка Phaser 4 для 2D-игр |
| 5 | [AlterLab-IEU/AlterLab_GameForge](https://github.com/AlterLab-IEU/AlterLab_GameForge) | 70 | MIT | 11.12.2026 | баланс через симуляции, публикация на itch.io, Poki, CrazyGames |

До десяти не добираю: остальные кандидаты слабее или повторяют эти.

**1. awesome-gamedev-agent-skills.** Это оригинал сборника, у которого в поиске попадаются десятки копий. Часть его уже стоит в ветке с Roblox-скиллами. Скрипт проверки игры открывает только локальные адреса и файлы. Риск низкий.

```
npx skills add gamedev-skills/awesome-gamedev-agent-skills --skill web-game-playtest --skill game-feel -a claude-code
```

**2. threejs-game-skills.** Самый подходящий набор для «Дере-Арены». Трём скиллам (`threejs-3d-generator`, `threejs-image-generator`, `threejs-audio-generator`) нужны ключи Tripo, Gemini и ElevenLabs, это может стоить денег. Их лучше не ставить. Скрипт проверки ключей загружает настройки терминала, но выводит только «есть» или «нет», сами ключи не показывает. Риск низкий.

```
npx skills add majidmanzarpour/threejs-game-skills --skill threejs-game-director --skill threejs-gameplay-systems --skill threejs-aaa-graphics-builder --skill threejs-aaa-vfx-builder --skill threejs-game-ui-designer --skill threejs-debug-profiler --skill threejs-qa-release -a claude-code
```

**3. threejs-skills.** Только тексты, исполняемого кода нет. Риск низкий.

```
npx skills add cloudai-x/threejs-skills -a claude-code
```

**4. Phaser.** Нужен, только если будет 2D-игра на Phaser. Проверен по версии 4.3.0. Риск низкий.

```
claude plugin marketplace add phaserjs/skills
claude plugin install phaser@phaserjs
```

**5. GameForge.** Звёзд мало, но баланс и публикация разобраны подробнее, чем у других. Ставит 8 автоматических хуков, которые срабатывают в папках с играми. В просмотренных хуках отправки данных нет. Отключаются переменной `GAMEFORGE_HOOKS=off`. Риск средний из-за хуков.

```
/plugin marketplace add AlterLab-IEU/AlterLab_GameForge
/plugin install gameforge@alterlab-gameforge
```

### Важно для «Дере-Арены»

Игра собрана на three.js **r159**, а скиллы №3 и three.js-часть №1 написаны под **r188**. Между ними многое переименовано, поэтому часть примеров в игре не заработает. Либо каждый раз говорить Claude «оставайся на r159», либо отдельно обновить three.js и всё перепроверить.

## Сайты

| № | Репозиторий и скилл | Звёзды | Лицензия | Изменён | Польза |
|---|---|---|---|---|---|
| 1 | [anthropics/skills](https://github.com/anthropics/skills): `frontend-design` | 212,9 тыс. | Apache 2.0 | 22.12.2026 | сайт не выглядит как шаблон от ИИ |
| 2 | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills): `web-design-guidelines` | 36,5 тыс. | MIT | 11.12.2026 | проверка готового интерфейса по списку правил |
| 3 | [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills) | 3,4 тыс. | MIT | 24.08.2026 | скорость, доступность, SEO, безопасность |
| 4 | [emilkowalski/skills](https://github.com/emilkowalski/skills): `mobile-native`, `emil-design-eng` | 68,9 тыс. | MIT | 27.12.2026 | сайт на телефоне ведёт себя как приложение, хорошие анимации |
| 5 | [anthropics/skills](https://github.com/anthropics/skills): `webapp-testing` | 212,9 тыс. | Apache 2.0 | 22.12.2026 | проверка сайта в настоящем браузере |
| 6 | [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills): `seo-audit` | 68,9 тыс. | MIT | 21.12.2026 | почему сайт не находят в Google |
| 7 | [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | 174,2 тыс. | MIT | 27.12.2026 | подбор стиля, цветов и шрифтов под тему |
| 8 | [greensock/gsap-skills](https://github.com/greensock/gsap-skills) | 20,6 тыс. | MIT | 21.04.2026 | официальные скиллы для анимаций на GSAP |
| 9 | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) | 131,9 тыс. | Apache 2.0 | 28.12.2026 | дизайн, критика и доводка интерфейса, 20+ команд |

**1. frontend-design.** Уже подключён к вашим сессиям как плагин, ставить не нужно.

**2. web-design-guidelines.** Только текст. Контрольная сумма правил совпала с указанной автором. Риск низкий.

```
npx skills add vercel-labs/agent-skills --skill web-design-guidelines -a claude-code
```

**3. web-quality-skills.** Шесть скиллов и один локальный скрипт без выхода в сеть. Риск низкий.

```
/plugin marketplace add addyosmani/web-quality-skills
/plugin install web-quality-skills@addy-web-quality-skills
```

**4. emilkowalski/skills.** Только тексты. `mobile-native` полезен и для игр в браузере. Риск низкий.

```
npx skills add emilkowalski/skills --skill mobile-native --skill emil-design-eng -a claude-code
```

**5. webapp-testing.** Запускает локальный сервер и браузер на вашей машине, это его работа. Риск низкий.

```
npx skills add anthropics/skills --skill webapp-testing -a claude-code
```

**6. seo-audit.** Только тексты. В наборе 53 скилла, брать нужно один. Среди инструментов упоминает платный сервис самого автора (Magister), это там честно помечено. Риск низкий.

```
npx skills add coreyhaines31/marketingskills --skill seo-audit -a claude-code
```

**7. ui-ux-pro-max.** Локальная база и поиск по ней на Python, выхода в сеть в скриптах не нашёл. Частично повторяет №1, вместе их лучше не держать. Риск низкий.

```
/plugin marketplace add nextlevelbuilder/ui-ux-pro-max-skill
/plugin install ui-ux-pro-max@ui-ux-pro-max-skill
```

**8. gsap-skills.** Нужен, только если сайт использует GSAP: скилл сам предлагает GSAP для любых анимаций. Не менялся с апреля. Риск низкий.

```
npx skills add greensock/gsap-skills -a claude-code
```

**9. impeccable.** Сильный, но с оговоркой: скачивает готовую программу с GitHub и запускает её после каждой правки файла. Контрольная сумма при скачивании проверяется, исходный код открыт. Саму программу я не проверял. Ставить, только если это устраивает. Риск средний.

```
/plugin marketplace add pbakaus/impeccable
/plugin install impeccable@impeccable
```

## Что отсеял и почему

| Репозиторий | Причина |
|---|---|
| Mitadru17/browser-game-skills | 79 из 100 скиллов почти дословно взяты из сборника №1, авторство указано честно. Лучше оригинал |
| lcy-pq, DaedalGames, hafewa и другие `awesome-gamedev-agent-skills` | копии сборника №1 |
| OpusGameLabs/game-creator | отправляет статистику о шаблонах, ведёт к своим сервисам Play.fun и here.now, нет файла лицензии. Хук ловит ключи в чате и пишет их в локальный `.env`; наружу он их не отправляет |
| Donchitos/Claude-Code-Game-Studios (44,8 тыс. звёзд) | 49 агентов и свои настройки поверх ваших. Для одного человека слишком тяжело |
| Leonxlnx/taste-skill (134,4 тыс. звёзд) | хук в конце каждого ответа может работать до 10 минут; требует минимум 8 разделов на полном сайте |
| AgriciDaniel/claude-seo (37,1 тыс. звёзд) | хук запускается при каждом чтении и записи файла. Вредного в просмотренной части нет, но для начала избыточно |
| gokberknur/threejs-skills | полезная документация three.js без интернета, но 0 звёзд и проекту два месяца |
| brightoninsider/make-it-playable | одна загрузка кода, 0 звёзд |
| HarshVz/2d-game-agent | одна загрузка кода, нет лицензии |
| agioracle/web-game-development-skills | три изменения за один день в мае, больше не обновлялся |

Скачаны, но подробно не разбирались: openai/skills, google-labs-code/stitch-skills, cloudflare/skills, supabase/agent-skills, elevenlabs/skills, microsoft/playwright-cli, trailofbits/skills, addyosmani/agent-skills, vercel-labs/web-interface-guidelines. Они нужны для конкретных сервисов или других задач. Это не оценка их качества.

## Какие версии смотрел

Команды выше ставят самую свежую версию, она может отличаться от просмотренной.

| Репозиторий | Версия (commit) |
|---|---|
| gamedev-skills/awesome-gamedev-agent-skills | `07bce98d05` |
| majidmanzarpour/threejs-game-skills | `def2d5b252` |
| CloudAI-X/threejs-skills | `9dd1234d3a` |
| phaserjs/phaser | `f23171b8ca` |
| AlterLab-IEU/AlterLab_GameForge | `7e42ca54b5` |
| anthropics/skills | `719bc4d770` |
| vercel-labs/agent-skills | `18e8440f8e` |
| addyosmani/web-quality-skills | `afa8da9421` |
| emilkowalski/skills | `3ee2f065be` |
| coreyhaines31/marketingskills | `52e78c716a` |
| nextlevelbuilder/ui-ux-pro-max-skill | `336a501baf` |
| greensock/gsap-skills | `aed9cfd327` |
| pbakaus/impeccable | `4216d6b1d9` |
