#!/usr/bin/env python3
"""Сборка двух автономных HTML-страниц самопроверки курса POSIX.

Страницы index.html и verify.html должны быть одиночными файлами со встроенными
CSS и JS (без внешних зависимостей). Исходники лежат рядом:
  style.css, app.js, modules/*.js.
После изменения исходников запустите из каталога itdocs/posix/self-check:

    python3 build.py
"""
from pathlib import Path

HERE = Path(__file__).resolve().parent
MODULES_DIR = HERE / "modules"


def module_files():
    return sorted(MODULES_DIR.glob("*.js"))


def build(mode, title, lead, note, out_name):
    css = (HERE / "style.css").read_text(encoding="utf-8")
    app = (HERE / "app.js").read_text(encoding="utf-8")
    parts = []
    for path in module_files():
        parts.append(f"/* ===== {path.name} ===== */\n" + path.read_text(encoding="utf-8"))
    modules = "\n".join(parts)

    for block, name in ((css, "style.css"), (app, "app.js"), (modules, "modules/*.js")):
        if "</style" in block.lower() or "</script" in block.lower():
            raise SystemExit(f"Ошибка сборки: в {name} найден закрывающий тег style/script")

    html = f"""<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{title}</title>
  <meta name="description" content="Самопроверка знаний по курсу POSIX: модули 01–11.">
  <style>
{css}
  </style>
</head>
<body>
  <main id="app"></main>
  <script>
{app}
  </script>
  <script>
{modules}
  </script>
  <script>
    SelfCheck.renderPage({{
      mode: "{mode}",
      title: "{title}",
      lead: "{lead}",
      note: "{note}"
    }});
  </script>
</body>
</html>
"""
    out = HERE / out_name
    out.write_text(html, encoding="utf-8")
    return out


def main():
    if not module_files():
        raise SystemExit("Не найдено ни одного файла в modules/")
    files = [
        build(
            "confidence",
            "Самопроверка: «Да, я знаю»",
            "По каждому учебному модулю собраны утверждения о том, что вы умеете объяснить и воспроизвести самостоятельно. Отмечайте только те, которые действительно можете выполнить без подсказки.",
            'Режим <b>«Я знаю»</b>: истинные утверждения. Отмечайте пункт, если согласны: «Да, я знаю и могу самостоятельно воспроизвести». Оценка по модулю показывает, насколько уверенно вы владеете темой; неотмеченные пункты — зона для повторения теории и практики.',
            "index.html",
        ),
        build(
            "verify",
            "Самопроверка: верные и ложные утверждения",
            "В каждом модуле утверждения перемешаны: часть из них верна, часть — типичные заблуждения. Для каждого утверждения выберите «Верно» или «Неверно», затем проверьте разбор.",
            'Режим <b>«Проверка утверждений»</b>: выберите «Верно» для верного утверждения и «Неверно» для ложного. Оценка по модулю считается по числу правильных ответов; неотвеченные пункты не засчитываются. В разборе указано, верно ли утверждение и почему.',
            "verify.html",
        ),
    ]
    for path in files:
        print(f"собрано: {path.relative_to(HERE)} ({path.stat().st_size} байт)")


if __name__ == "__main__":
    main()
