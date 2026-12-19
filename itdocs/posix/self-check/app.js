/* Общая логика страниц самопроверки курса POSIX.
   Работает как обычные статические файлы GitHub Pages (без сервера и сборки). */
(function (SC) {
  "use strict";

  SC.modules = [];

  SC.registerModule = function (mod) {
    if (!mod || !mod.id || !Array.isArray(mod.statements)) {
      throw new Error("Некорректное описание модуля");
    }
    SC.modules.push(mod);
  };

  SC.sortModules = function () {
    SC.modules.sort(function (a, b) {
      return String(a.num || a.id).localeCompare(String(b.num || b.id));
    });
  };
  SC.sortModules();

  SC.storageKey = function (mode, moduleId) {
    return "posix-self-check:" + mode + ":" + moduleId;
  };

  SC.readSaved = function (mode, moduleId, length) {
    try {
      var raw = localStorage.getItem(SC.storageKey(mode, moduleId));
      if (!raw) return [];
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr) || arr.length !== length) return [];
      return arr.map(function (v) {
        if (mode === "confidence") return Boolean(v);
        if (v === true) return true;
        if (v === false) return false;
        return null;
      });
    } catch (e) {
      return [];
    }
  };

  SC.writeSaved = function (mode, moduleId, arr) {
    try {
      localStorage.setItem(SC.storageKey(mode, moduleId), JSON.stringify(arr));
    } catch (e) {
      /* localStorage может быть недоступен в приватном режиме — просто пропускаем */
    }
  };

  SC.esc = function (s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  };

  /* Уровень понимания по проценту правильных ответов. */
  SC.levelFor = function (pct, answered) {
    if (!answered) {
      return { key: "none", label: "Пока нет ответов", short: "—", hint: "Отметьте утверждения, чтобы получить оценку." };
    }
    if (pct >= 90) return { key: "strong", label: "Отлично", short: "отлично", hint: "Тема освоена уверенно, можно переходить к практике и задачам со звёздочкой." };
    if (pct >= 75) return { key: "strong", label: "Хорошо", short: "хорошо", hint: "Основа уверенная; разберите отдельные ошибки и повторите спорные места." };
    if (pct >= 50) return { key: "mid", label: "Средне", short: "средне", hint: "База есть, но есть пробелы — вернитесь к теории по неверным пунктам и практике." };
    if (pct >= 25) return { key: "low", label: "Слабо", short: "слабо", hint: "Тема требует повторного изучения: прочитайте теорию и выполните практику заново." };
    return { key: "low", label: "Очень слабо", short: "очень слабо", hint: "Начните с теории модуля и разберите примеры вывода команд." };
  };

  /* Детерминированное перемешивание: порядок одинаков при каждом открытии страницы,
     поэтому сохранённые ответы не «съезжают» между индексами. */
  SC.shuffleDeterministic = function (list, seedText) {
    var arr = list.slice();
    var seed = 2166136261 >>> 0;
    for (var i = 0; i < seedText.length; i++) {
      seed = Math.imul(seed ^ seedText.charCodeAt(i), 16777619) >>> 0;
    }
    function nextRandom() {
      seed = (seed + 0x6D2B79F5) >>> 0;
      var t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1) >>> 0;
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    for (var j = arr.length - 1; j > 0; j--) {
      var k = Math.floor(nextRandom() * (j + 1));
      var tmp = arr[j];
      arr[j] = arr[k];
      arr[k] = tmp;
    }
    return arr;
  };

  /* Равномерно распределяет меньшинство (обычно ложные утверждения) среди
     большинства, сохраняя случайный порядок внутри каждой группы. */
  SC.spreadStatements = function (list, seedText) {
    var shuffled = SC.shuffleDeterministic(list, seedText);
    var left = [];
    var right = [];
    shuffled.forEach(function (st) {
      if (st.t) left.push(st); else right.push(st);
    });
    if (!left.length || !right.length) return shuffled;
    var minority = right.length <= left.length ? right : left;
    var majority = right.length <= left.length ? left : right;
    var total = shuffled.length;
    var m = minority.length;
    var positions = {};
    var used = {};
    for (var k = 0; k < m; k++) {
      var pos = Math.floor((k + 0.5) * total / m);
      while (used[pos]) pos = (pos + 1) % total;
      used[pos] = true;
      positions[pos] = minority[k];
    }
    var result = [];
    var majIdx = 0;
    for (var i = 0; i < total; i++) {
      result.push(positions[i] ? positions[i] : majority[majIdx++]);
    }
    return result;
  };

  /* В режиме «Я знаю» показываем только положительные утверждения (t: true).
     В режиме проверки — все, включая ложные (t: false), в детерминированно
     перемешанном порядке, чтобы верные и ложные шли вперемешку. */
  SC.activeStatements = function (mode, mod) {
    if (mode === "confidence") {
      return mod.statements.filter(function (st) { return st.t; });
    }
    return SC.spreadStatements(mod.statements, mod.id);
  };

  /* Правильный ответ: в режиме «Я знаю» — отметить утверждение,
     в режиме проверки — выбрать «верно» для t: true и «неверно» для t: false.
     Отсутствие ответа (null) правильным не считается. */
  SC.isCorrect = function (statement, answer) {
    if (answer === null || answer === undefined) return false;
    return Boolean(answer) === Boolean(statement.t);
  };

  SC.makeUnique = function () {
    var counter = 0;
    return function (prefix) {
      counter += 1;
      return (prefix || "u") + "-" + counter;
    };
  };

  SC.renderPage = function (options) {
    var mode = options.mode;
    var isVerify = mode === "verify";
    var root = document.getElementById("app");
    if (!root) return;
    if (!SC.modules.length) {
      root.innerHTML = '<div class="hero"><h1>Модули не загружены</h1><p>Проверьте, что файлы из каталога <code>modules/</code> подключены в HTML.</p></div>';
      return;
    }

    SC.sortModules();
    var makeId = SC.makeUnique();
    var state = {}; // moduleId -> boolean[] (confidence) или (true|false|null)[] (verify)

    SC.modules.forEach(function (mod) {
      var list = SC.activeStatements(mode, mod);
      var saved = SC.readSaved(mode, mod.id, list.length);
      if (saved.length === list.length) {
        state[mod.id] = saved;
      } else {
        state[mod.id] = new Array(list.length).fill(isVerify ? null : false);
      }
    });

    var html = [];
    html.push('<div class="page">');

    // Верхняя навигация
    html.push('<div class="topbar">');
    html.push('<div class="brand"><strong>POSIX · самопроверка</strong><span>Учебный курс: bash и Linux</span></div>');
    html.push('<nav class="nav" aria-label="Навигация">');
    html.push('<a href="index.html"' + (!isVerify ? ' class="active"' : "") + '>Я знаю</a>');
    html.push('<a href="verify.html"' + (isVerify ? ' class="active"' : "") + '>Проверка утверждений</a>');
    html.push('<a href="#levels">Как считается оценка</a>');
    html.push('</nav>');
    html.push('</div>');

    // Заголовок
    html.push('<section class="hero">');
    html.push('<h1>' + SC.esc(options.title) + '</h1>');
    html.push('<p>' + SC.esc(options.lead) + '</p>');
    html.push('<div class="mode-note">' + options.note + '</div>');
    html.push('</section>');

    // Сводка
    html.push('<section class="summary" aria-live="polite">');
    html.push('<div class="summary-top">');
    html.push('<div class="overall">');
    html.push('<div class="ring" id="overall-ring"><span id="overall-pct">0%</span></div>');
    html.push('<div class="overall-text"><h2 id="overall-title">Общий результат</h2><p id="overall-hint">Отметьте утверждения в модулях ниже.</p></div>');
    html.push('</div>');
    html.push('<div class="actions">');
    html.push('<button type="button" id="btn-reveal">Показать разбор</button>');
    html.push('<button type="button" id="btn-hide">Скрыть разбор</button>');
    html.push('<button type="button" class="danger" id="btn-reset">Сбросить ответы</button>');
    html.push('</div>');
    html.push('</div>');
    html.push('<div class="progress-line"><i id="overall-progress"></i></div>');
    html.push('<div class="module-scores" id="module-scores"></div>');
    html.push('<div class="legend">');
    html.push('<span>Обозначения:</span>');
    html.push('<label><input type="checkbox" id="auto-reveal"> показывать разбор сразу после ответа</label>');
    html.push('<label><input type="checkbox" id="only-errors"> ' + (isVerify ? "в разборе показывать только ошибки" : "в разборе показывать только неотмеченные пункты") + '</label>');
    html.push('</div>');
    html.push('</section>');

    // Легенда уровней
    html.push('<section class="legend-box" id="levels">');
    html.push('<h2>Как считается оценка</h2>');
    if (!isVerify) {
      html.push('<p>В каждом модуле перечислены утверждения «я знаю и могу воспроизвести самостоятельно». ' +
        'Отмечайте только те, которые действительно умеете выполнить без подсказки. ' +
        'Оценка модуля — доля отмеченных утверждений от общего числа пунктов модуля: ' +
        'отмечено — значит, тема освоена; не отмечено — зона для повторения.</p>');
    } else {
      html.push('<p>В каждом модуле утверждения перемешаны: часть верна, часть — типичные заблуждения. ' +
        'Для каждого утверждения выберите <b>«Верно»</b> или <b>«Неверно»</b>. ' +
        'Оценка модуля — доля правильных ответов от общего числа утверждений модуля: ' +
        'неотвеченные пункты не засчитываются, поэтому указывайте ответ для каждого утверждения.</p>');
    }
    html.push('<table class="level-table"><thead><tr><th>Процент</th><th>Уровень</th><th>Что это значит</th></tr></thead><tbody>');
    html.push('<tr><td>90–100%</td><td><span class="level-badge">Отлично</span></td><td>Тема освоена уверенно, можно переходить к практике и задачам со звёздочкой.</td></tr>');
    html.push('<tr><td>75–89%</td><td><span class="level-badge">Хорошо</span></td><td>Основа уверенная; разберите отдельные ошибки и повторите спорные места.</td></tr>');
    html.push('<tr><td>50–74%</td><td><span class="level-badge">Средне</span></td><td>База есть, но есть пробелы — вернитесь к теории по неверным пунктам и практике.</td></tr>');
    html.push('<tr><td>25–49%</td><td><span class="level-badge">Слабо</span></td><td>Тема требует повторного изучения: прочитайте теорию и выполните практику заново.</td></tr>');
    html.push('<tr><td>0–24%</td><td><span class="level-badge">Очень слабо</span></td><td>Начните с теории модуля и разберите примеры вывода команд.</td></tr>');
    html.push('</tbody></table>');
    html.push('</section>');

    // Модули
    SC.modules.forEach(function (mod) {
      var list = SC.activeStatements(mode, mod);
      html.push('<section class="module" id="module-' + SC.esc(mod.id) + '" data-module="' + SC.esc(mod.id) + '">');
      html.push('<div class="module-header">');
      html.push('<div>');
      html.push('<h2><span class="num">' + SC.esc(mod.num || "") + '</span> ' + SC.esc(mod.title) + '</h2>');
      html.push('<p class="subtitle">' + SC.esc(mod.subtitle || "") + '</p>');
      html.push('<div class="links">');
      if (mod.theory) html.push('<a href="' + SC.esc(mod.theory) + '">Теория</a>');
      if (mod.practice) html.push('<a href="' + SC.esc(mod.practice) + '">Практика</a>');
      html.push('</div>');
      html.push('</div>');
      html.push('<div class="module-score">');
      html.push('<div class="bar"><i data-bar="' + SC.esc(mod.id) + '"></i></div>');
      html.push('<span class="text" data-score="' + SC.esc(mod.id) + '">0 / ' + list.length + '</span>');
      html.push('</div>');
      html.push('</div>');

      html.push('<ol class="statements">');
      list.forEach(function (st, idx) {
        var cbId = makeId("cb");
        var radioName = makeId("ans");
        html.push('<li class="statement' + (isVerify ? ' statement-verify' : '') + '" data-module="' + SC.esc(mod.id) + '" data-index="' + idx + '" data-true="' + (st.t ? "1" : "0") + '">');
        html.push('<div class="statement-row">');
        if (!isVerify) {
          html.push('<input type="checkbox" id="' + cbId + '" data-check="' + SC.esc(mod.id) + '" data-index="' + idx + '" aria-label="Утверждение ' + (idx + 1) + '">');
          html.push('<div class="statement-body">');
          html.push('<label class="statement-text" for="' + cbId + '">' + SC.esc(st.text) + '</label>');
        } else {
          html.push('<div class="statement-body">');
          html.push('<div class="statement-text">' + SC.esc(st.text) + '</div>');
          html.push('<div class="answer-options" role="radiogroup" aria-label="Выберите ответ для утверждения ' + (idx + 1) + '">');
          html.push('<label class="answer-option"><input type="radio" name="' + radioName + '" value="1" data-answer="' + SC.esc(mod.id) + '" data-index="' + idx + '"> Верно</label>');
          html.push('<label class="answer-option"><input type="radio" name="' + radioName + '" value="0" data-answer="' + SC.esc(mod.id) + '" data-index="' + idx + '"> Неверно</label>');
          html.push('</div>');
        }
        html.push('<div class="statement-result" aria-live="polite"></div>');
        html.push('</div>');
        html.push('</div>');
        html.push('</li>');
      });
      html.push('</ol>');
      html.push('</section>');
    });

    html.push('<p class="footer-note">Файл автономный: работает локально и на GitHub Pages без сервера и внешних библиотек. ' +
      'Ответы сохраняются в localStorage браузера. <a href="README.md">Описание и как добавить модуль</a>.</p>');
    html.push('</div>');

    root.innerHTML = html.join("");

    var autoReveal = document.getElementById("auto-reveal");
    var onlyErrors = document.getElementById("only-errors");
    var revealAllMode = false; // нажата ли кнопка «Показать разбор»

    function moduleById(id) {
      return SC.modules.filter(function (m) { return m.id === id; })[0];
    }

    function isAnswered(value) {
      return isVerify ? (value === true || value === false) : Boolean(value);
    }

    function pctFor(modId) {
      var mod = moduleById(modId);
      var list = SC.activeStatements(mode, mod);
      var arr = state[modId];
      var correct = 0;
      var answered = 0;
      list.forEach(function (st, i) {
        var value = arr[i];
        if (isAnswered(value)) answered += 1;
        if (SC.isCorrect(st, value)) correct += 1;
      });
      var total = list.length;
      var pct = 0;
      if (total) {
        pct = Math.round((correct / total) * 100);
        if (correct < total && pct === 100) pct = 99;
      }
      return { correct: correct, answered: answered, total: total, pct: pct };
    }

    function renderResultsFor(moduleEl) {
      var modId = moduleEl.getAttribute("data-module");
      var mod = moduleById(modId);
      var list = SC.activeStatements(mode, mod);
      var arr = state[modId];
      var stat = pctFor(modId);
      var lvl = SC.levelFor(stat.pct, stat.answered);

      moduleEl.classList.remove("level-strong", "level-mid", "level-low");
      if (stat.answered) moduleEl.classList.add("level-" + lvl.key);

      var bar = moduleEl.querySelector('[data-bar="' + modId + '"]');
      if (bar) bar.style.width = stat.pct + "%";
      var scoreText = moduleEl.querySelector('[data-score="' + modId + '"]');
      if (scoreText) scoreText.textContent = stat.correct + " / " + stat.total + " · " + stat.pct + "% · " + lvl.short;

      moduleEl.querySelectorAll(".statement").forEach(function (li) {
        var idx = Number(li.getAttribute("data-index"));
        var st = list[idx];
        var value = arr[idx];
        var answered = isAnswered(value);
        var correct = SC.isCorrect(st, value);
        var result = li.querySelector(".statement-result");

        var shouldReveal = revealAllMode || autoReveal.checked;
        if (onlyErrors.checked) {
          if (isVerify) {
            shouldReveal = answered && !correct;
          } else {
            shouldReveal = !value;
          }
        }

        li.classList.toggle("revealed", shouldReveal);
        if (!result) return;

        if (!shouldReveal) {
          result.innerHTML = "";
          return;
        }

        var resultState;
        var verdict;
        var statusLine;
        var truthLine = "";

        if (!isVerify) {
          var checked = Boolean(value);
          resultState = checked ? "correct" : "wrong";
          verdict = checked ? "Засчитано" : "Пока нет";
          statusLine = checked
            ? "Вы отметили: «Да, я знаю и могу воспроизвести»."
            : "Вы не отметили утверждение — пока не готовы это воспроизвести.";
        } else {
          truthLine = st.t ? "Утверждение верное." : "Утверждение ложное.";
          if (!answered) {
            resultState = "neutral";
            verdict = "Нет ответа";
            statusLine = "Вы не выбрали ответ.";
          } else {
            resultState = correct ? "correct" : "wrong";
            verdict = correct ? "Верно" : "Неверно";
            statusLine = value
              ? "Ваш ответ: утверждение верное (согласен)."
              : "Ваш ответ: утверждение ложное (не согласен).";
          }
        }

        result.className = "statement-result " + resultState;
        result.innerHTML =
          '<div class="verdict">' + SC.esc(verdict) + '</div>' +
          '<div class="status-line">' + SC.esc(statusLine) + (truthLine ? " " + SC.esc(truthLine) : "") + '</div>' +
          '<div class="why">' + SC.esc(st.why || "") + '</div>';
      });
    }

    function renderSummary() {
      var totalCorrect = 0;
      var totalQuestions = 0;
      var totalAnswered = 0;
      var cards = [];

      SC.modules.forEach(function (mod) {
        var stat = pctFor(mod.id);
        totalCorrect += stat.correct;
        totalQuestions += stat.total;
        totalAnswered += stat.answered;
        var lvl = SC.levelFor(stat.pct, stat.answered);
        var cardClass = stat.answered ? "level-" + lvl.key : "";
        cards.push(
          '<a class="score-card ' + cardClass + '" href="#module-' + SC.esc(mod.id) + '">' +
            '<div class="score-head"><b>' + SC.esc(mod.num || "") + ' · ' + SC.esc(mod.title) + '</b><span class="num">' + stat.pct + '%</span></div>' +
            '<div class="score-bar"><i style="width:' + stat.pct + '%"></i></div>' +
            '<div class="score-meta"><span class="level">' + SC.esc(lvl.label) + '</span><span>' + stat.correct + ' / ' + stat.total + '</span></div>' +
          '</a>'
        );
      });

      var pct = totalQuestions ? Math.round((totalCorrect / totalQuestions) * 100) : 0;
      if (totalQuestions && totalCorrect < totalQuestions && pct === 100) pct = 99;
      var lvlAll = SC.levelFor(pct, totalAnswered);
      var ring = document.getElementById("overall-ring");
      ring.style.setProperty("--pct", String(pct));
      document.getElementById("overall-pct").textContent = pct + "%";
      document.getElementById("overall-title").textContent = "Общий результат: " + lvlAll.label;
      document.getElementById("overall-hint").textContent =
        "Правильных: " + totalCorrect + " из " + totalQuestions + " · " +
        (isVerify ? "отвечено" : "отмечено") + ": " + totalAnswered + " из " + totalQuestions + ". " + lvlAll.hint;
      document.getElementById("overall-progress").style.width = pct + "%";
      document.getElementById("module-scores").innerHTML = cards.join("");
    }

    function refreshAll() {
      SC.modules.forEach(function (mod) {
        var el = document.getElementById("module-" + mod.id);
        if (el) renderResultsFor(el);
      });
      renderSummary();
    }

    function findControls(modId, idx) {
      return Array.prototype.filter.call(
        root.querySelectorAll("input[data-check], input[data-answer]"),
        function (el) {
          return el.getAttribute("data-check") === modId || el.getAttribute("data-answer") === modId;
        }
      ).filter(function (el) {
        return el.getAttribute("data-index") === String(idx);
      });
    }

    // Восстановление сохранённых ответов
    SC.modules.forEach(function (mod) {
      var arr = state[mod.id];
      arr.forEach(function (value, idx) {
        var controls = findControls(mod.id, idx);
        controls.forEach(function (el) {
          if (!isVerify) {
            el.checked = Boolean(value);
          } else {
            el.checked = value === true ? el.value === "1" : (value === false ? el.value === "0" : false);
          }
        });
      });
    });

    // Обработчики ответов
    root.querySelectorAll("input[data-check]").forEach(function (cb) {
      cb.addEventListener("change", function () {
        var modId = cb.getAttribute("data-check");
        var idx = Number(cb.getAttribute("data-index"));
        state[modId][idx] = cb.checked;
        SC.writeSaved(mode, modId, state[modId]);
        refreshAll();
      });
    });

    root.querySelectorAll("input[data-answer]").forEach(function (radio) {
      radio.addEventListener("change", function () {
        if (!radio.checked) return;
        var modId = radio.getAttribute("data-answer");
        var idx = Number(radio.getAttribute("data-index"));
        state[modId][idx] = radio.value === "1";
        SC.writeSaved(mode, modId, state[modId]);
        refreshAll();
      });
    });

    document.getElementById("btn-reveal").addEventListener("click", function () {
      revealAllMode = true;
      refreshAll();
    });

    document.getElementById("btn-hide").addEventListener("click", function () {
      revealAllMode = false;
      autoReveal.checked = false;
      onlyErrors.checked = false;
      refreshAll();
    });

    document.getElementById("btn-reset").addEventListener("click", function () {
      if (!window.confirm("Сбросить все ответы на этой странице?")) return;
      SC.modules.forEach(function (mod) {
        var list = SC.activeStatements(mode, mod);
        state[mod.id] = new Array(list.length).fill(isVerify ? null : false);
        SC.writeSaved(mode, mod.id, state[mod.id]);
        list.forEach(function (st, idx) {
          findControls(mod.id, idx).forEach(function (el) { el.checked = false; });
        });
      });
      revealAllMode = false;
      autoReveal.checked = false;
      onlyErrors.checked = false;
      refreshAll();
    });

    autoReveal.addEventListener("change", refreshAll);
    onlyErrors.addEventListener("change", refreshAll);

    refreshAll();
  };
})(globalThis.SelfCheck = globalThis.SelfCheck || {});
