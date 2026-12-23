# Часть 1: Подготовка и подключение

**Лимит:** 1% от общего расхода. Отвечай кратко, по-русски, без субагентов. Всё в игре на английском.
**Сначала прочитай:** PLAN.md и docs/design.md в корне репозитория. Делай только эту часть.

## Задачи
1. Проверь версии Unreal, Blender, Xcode и macOS.
2. Создай вместе со мной проект MonsterFight (Games, Third Person, Blueprint) в папке репозитория.
3. Unreal: включи плагин Unreal MCP, перезапусти редактор, сгенерируй конфиг для Claude Code.
4. Blender: поставь uv и аддон из https://github.com/ahujasid/blender-mcp, выполни
   `claude mcp add blender -- uvx blender-mcp`, отключи телеметрию (DISABLE_TELEMETRY=true).
5. Проверь командой /mcp. После этого Claude Code запускается из папки MonsterFight.

## Готово, когда
Claude видит и Unreal, и Blender.

## В конце
Добавь одну строку в раздел Progress в PLAN.md, сделай commit и push в текущую ветку.
Если задача не укладывается в лимит, остановись и предложи упрощение.
