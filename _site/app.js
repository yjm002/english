(function () {
  "use strict";

  var DATA = window.__NCE__;
  var BOOKS = DATA.books;
  var BY_ID = {};
  BOOKS.forEach(function (b) { BY_ID[b.id] = b; });
  var CN = ["", "一", "二", "三", "四"];
  var DONE_KEY = "nce.unified.done.v1";
  var LAST_KEY = "nce.unified.last.v1";
  var THEME_KEY = "nce.unified.theme.v1";
  var QUIZ_KEY = "nce.unified.quiz.v1";
  var REVIEW_KEY = "nce.unified.review.v1";
  var MODE_KEY = "nce.unified.quizmode.v1";
  var OUTPUT_KEY = "nce.unified.output.v1";
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var pad = function (n) { return String(n).padStart(2, "0"); };

  var state = {
    done: loadDone(),
    quiz: loadQuiz(),
    quizMode: loadQuizMode(),
    output: loadOutput(),
    review: loadReview(),
    storageOk: storageAvailable(),
    readText: "",
    searchIndex: null,
    noteTimer: null,
    toastTimer: null
  };

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function stripTags(value) {
    return String(value || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }

  function escapeReg(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function toast(message) {
    var el = $("#toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "toast";
      el.setAttribute("role", "status");
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { el.classList.remove("show"); }, 1900);
  }

  /* ---------- progress ---------- */

  function loadDone() {
    try {
      var raw = localStorage.getItem(DONE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          return { 1: parsed[1] || [], 2: parsed[2] || [], 3: parsed[3] || [], 4: parsed[4] || [] };
        }
      }
    } catch (e) {}
    var migrated = { 1: [], 2: [], 3: [], 4: [] };
    try { migrated[1] = JSON.parse(localStorage.getItem("nce1.done.v1") || "[]"); } catch (e) {}
    try { migrated[2] = JSON.parse(localStorage.getItem("nce2.done.v1") || "[]"); } catch (e) {}
    try { migrated[3] = JSON.parse(localStorage.getItem("nce3.read.v1") || "[]"); } catch (e) {}
    Object.keys(migrated).forEach(function (k) {
      if (!Array.isArray(migrated[k])) migrated[k] = [];
    });
    return migrated;
  }

  function saveDone() {
    try { localStorage.setItem(DONE_KEY, JSON.stringify(state.done)); } catch (e) {}
  }

  function doneCount(book) {
    var set = state.done[book.id] || [];
    return book.items.filter(function (item) { return set.indexOf(item.n) !== -1; }).length;
  }

  function isDone(book, n) {
    return (state.done[book.id] || []).indexOf(n) !== -1;
  }

  function toggleDone(book, n) {
    var list = state.done[book.id] || (state.done[book.id] = []);
    var at = list.indexOf(n);
    if (at === -1) list.push(n); else list.splice(at, 1);
    saveDone();
    var on = at === -1;
    $$(".js-mark").forEach(function (btn) {
      btn.classList.toggle("done", on);
      btn.textContent = on ? "已学 ✓" : "标记已学";
    });
    var count = doneCount(book);
    var total = book.total;
    $$(".js-rail-count").forEach(function (el) { el.textContent = "已学 " + count + " / " + total + (book.id === 1 ? " 章" : " 课"); });
    $$(".js-rail-bar").forEach(function (el) { el.style.setProperty("--p", Math.round(count / total * 100) + "%"); });
    toast(on ? "已标记为已学" : "已取消标记");
  }

  /* ---------- quiz & review ---------- */

  function storageAvailable() {
    try {
      var k = "nce.unified.test";
      localStorage.setItem(k, "1");
      localStorage.removeItem(k);
      return true;
    } catch (e) { return false; }
  }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function addDays(date, days) {
    var p = String(date).split("-");
    var d = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
    d.setDate(d.getDate() + days);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function formatDate(date) {
    var p = String(date || "").split("-");
    return p.length === 3 ? parseInt(p[1], 10) + " 月 " + parseInt(p[2], 10) + " 日" : String(date || "");
  }

  function lessonKey(book, item) {
    return book.id + ":" + item.n;
  }

  function loadOutput() {
    try {
      var d = JSON.parse(localStorage.getItem(OUTPUT_KEY) || "{}");
      if (!d || typeof d !== "object" || Array.isArray(d)) return {};
      var out = {};
      Object.keys(d).forEach(function (k) {
        var v = d[k];
        if (v && typeof v.text === "string") out[k] = { text: v.text, updated: v.updated || "" };
      });
      return out;
    } catch (e) { return {}; }
  }

  function saveOutput() {
    if (!state.storageOk) return;
    try { localStorage.setItem(OUTPUT_KEY, JSON.stringify(state.output)); }
    catch (e) { state.storageOk = false; toast("无法保存输出练习，关闭页面后会丢失"); }
  }

  function loadQuizMode() {
    try { return localStorage.getItem(MODE_KEY) === "type" ? "type" : "choice"; }
    catch (e) { return "choice"; }
  }

  function setQuizMode(mode) {
    state.quizMode = mode === "type" ? "type" : "choice";
    try { localStorage.setItem(MODE_KEY, state.quizMode); } catch (e) {}
  }

  function typedMode() { return state.quizMode === "type"; }

  function quizStats() {
    var answered = 0, correct = 0;
    Object.keys(state.quiz.attempts).forEach(function (k) {
      var a = state.quiz.attempts[k];
      if (a) { answered++; if (a.correct) correct++; }
    });
    return { answered: answered, correct: correct, pct: answered ? Math.round(correct / answered * 100) : 0 };
  }

  function loadQuiz() {
    var empty = { v: 1, attempts: {}, lessons: {} };
    try {
      var raw = localStorage.getItem(QUIZ_KEY);
      if (!raw) return empty;
      var d = JSON.parse(raw);
      if (!d || d.v !== 1 || !d.attempts || typeof d.attempts !== "object" || Array.isArray(d.attempts)) return empty;
      var out = { v: 1, attempts: {}, lessons: {} };
      Object.keys(d.attempts).forEach(function (k) {
        var a = d.attempts[k];
        if (a && typeof a.choice === "string" && typeof a.correct === "boolean") {
          out.attempts[k] = { choice: a.choice, correct: a.correct, at: a.at || "" };
        }
      });
      if (d.lessons && typeof d.lessons === "object" && !Array.isArray(d.lessons)) {
        Object.keys(d.lessons).forEach(function (k) {
          var l = d.lessons[k];
          if (l && Array.isArray(l.qids)) {
            out.lessons[k] = {
              qids: l.qids.filter(function (x) { return typeof x === "string"; }),
              score: parseInt(l.score, 10) || 0,
              total: parseInt(l.total, 10) || 0,
              updated: l.updated || ""
            };
          }
        });
      }
      return out;
    } catch (e) { return empty; }
  }

  // shortcut: whole-blob last-write-wins across tabs; merge only if multi-tab editing matters.
  function saveQuiz() {
    if (!state.storageOk) return;
    try { localStorage.setItem(QUIZ_KEY, JSON.stringify(state.quiz)); }
    catch (e) { state.storageOk = false; toast("无法保存小测记录，关闭页面后会丢失"); }
  }

  function loadReview() {
    var empty = { v: 1, items: {} };
    try {
      var raw = localStorage.getItem(REVIEW_KEY);
      if (!raw) return empty;
      var d = JSON.parse(raw);
      if (!d || d.v !== 1 || !d.items || typeof d.items !== "object" || Array.isArray(d.items)) return empty;
      var out = { v: 1, items: {} }, today = todayStr(), max = addDays(today, 365);
      Object.keys(d.items).forEach(function (k) {
        var it = d.items[k];
        if (!it || typeof it !== "object" || !it.prompt || it.prompt.indexOf("{{blank}}") < 0 || !it.answer || !Array.isArray(it.options) || it.options.length < 2) return;
        var book = parseInt(it.book, 10), n = parseInt(it.n, 10);
        if (book < 1 || book > 4 || n < 1) return;
        var due = /^\d{4}-\d{2}-\d{2}$/.test(it.due) ? it.due : today;
        if (due > max) due = max;
        var answer = String(it.answer);
        out.items[k] = {
          qid: k, book: book, n: n,
          lesson: it.lesson || ("Lesson " + n),
          title: it.title || "",
          prompt: it.prompt, answer: answer,
          options: it.options.filter(function (o) { return typeof o === "string"; }),
          mask: it.mask || (answer.charAt(0) + "_".repeat(Math.max(0, answer.length - 1))),
          length: parseInt(it.length, 10) || answer.length,
          gloss: it.gloss || "",
          box: Math.max(0, Math.min(5, parseInt(it.box, 10) || 0)),
          lapses: Math.max(0, parseInt(it.lapses, 10) || 0),
          due: due,
          updated: it.updated || "",
          answeredOn: it.answeredOn || ""
        };
      });
      return out;
    } catch (e) { return empty; }
  }

  function saveReview() {
    if (!state.storageOk) return;
    try { localStorage.setItem(REVIEW_KEY, JSON.stringify(state.review)); }
    catch (e) { state.storageOk = false; toast("无法保存复习记录，关闭页面后会丢失"); }
  }

  function dueReview() {
    var today = todayStr();
    return Object.keys(state.review.items).map(function (k) { return state.review.items[k]; })
      .filter(function (it) { return it.due <= today && it.answeredOn !== today; })
      .sort(function (a, b) {
        if (a.due !== b.due) return a.due < b.due ? -1 : 1;
        if (a.book !== b.book) return a.book - b.book;
        if (a.n !== b.n) return a.n - b.n;
        return a.qid < b.qid ? -1 : 1;
      });
  }

  function dueCount() { return dueReview().length; }

  function nextReviewDate() {
    var today = todayStr();
    var dates = Object.keys(state.review.items).map(function (k) { return state.review.items[k]; })
      .map(function (it) { return it.due; }).filter(function (d) { return d > today; }).sort();
    return dates.length ? dates[0] : "";
  }

  function updateReviewBadges() {
    var n = dueCount(), label = n ? "今日复习，" + n + " 题待做" : "今日复习，今天没有待复习";
    $$(".js-review-count").forEach(function (el) { el.textContent = n ? String(n) : ""; });
    $$(".js-review-link").forEach(function (a) { a.setAttribute("aria-label", label); });
  }

  function reviewLink(className) {
    var n = dueCount();
    return '<a class="' + (className || "") + ' js-review-link" href="#/review" aria-label="' +
      (n ? "今日复习，" + n + " 题待做" : "今日复习，今天没有待复习") + '">今日复习<span class="js-review-count">' +
      (n ? n : "") + '</span></a>';
  }

  function queueReview(book, item, q) {
    var today = todayStr(), old = state.review.items[q.qid] || {};
    state.review.items[q.qid] = {
      qid: q.qid, book: book.id, n: item.n,
      lesson: lessonLabel(book, item), title: itemTitle(book, item).en,
      prompt: q.prompt, answer: q.answer, options: q.options.slice(),
      mask: q.mask, length: q.length, gloss: q.gloss || "",
      box: old.box || 0, lapses: old.lapses || 0,
      due: today, updated: today, answeredOn: ""
    };
    saveReview();
    updateReviewBadges();
  }

  function quizPrompt(q, answered) {
    var parts = String(q.prompt || "").split("{{blank}}");
    var blank = answered ? esc(q.mask || "") : "______";
    return esc(parts[0] || "") +
      '<span class="quiz-blank" aria-hidden="true">' + blank + '</span>' +
      '<span class="sr-only" lang="zh-CN">空格</span>' +
      esc(parts.slice(1).join("{{blank}}"));
  }

  function quizFeedback(q, choice, ok) {
    if (ok) return "正确。";
    return "再想想。正确答案是 " + q.answer + "（首字母 " + (q.mask || q.answer).charAt(0) +
      "，共 " + q.length + " 个字母）。";
  }

  function quizScore(book, item) {
    var qs = item.quiz || [], answered = 0, correct = 0;
    qs.forEach(function (q) {
      var a = state.quiz.attempts[q.qid];
      if (a) { answered++; if (a.correct) correct++; }
    });
    if (!answered) return "";
    if (answered < qs.length) return "已答 " + answered + "/" + qs.length;
    return "首次 " + correct + "/" + qs.length;
  }

  function modeSwitch(extra) {
    return '<div class="quiz-mode' + (extra ? ' ' + extra : '') + '" role="group" aria-label="答题方式">' +
      '<button class="quiz-mode-btn" type="button" data-mode="choice" aria-pressed="' + (typedMode() ? 'false' : 'true') + '">选择</button>' +
      '<button class="quiz-mode-btn" type="button" data-mode="type" aria-pressed="' + (typedMode() ? 'true' : 'false') + '">默写</button>' +
    '</div>';
  }

  function quizSourceHtml(prompt, answer) {
    var parts = String(prompt || "").split("{{blank}}");
    return esc(parts[0]) + '<b>' + esc(answer) + '</b>' + esc(parts.slice(1).join("{{blank}}"));
  }

  function sourceLine(prompt, answer) {
    return '<span class="source-label" lang="zh-CN">原句：</span><span lang="en">' + quizSourceHtml(prompt, answer) + '</span>';
  }

  function quizInputHtml(q, a, i) {
    return '<div class="quiz-type">' +
      '<input class="quiz-input' + (a ? (a.correct ? " correct" : " wrong") : "") + '" type="text" lang="en"' +
        ' autocomplete="off" autocapitalize="off" spellcheck="false"' +
        ' value="' + esc(a ? a.choice : "") + '"' +
        ' placeholder="首字母 ' + esc((q.mask || q.answer).charAt(0)) + ' · 共 ' + q.length + ' 个字母"' +
        ' aria-label="第 ' + (i + 1) + ' 题答案"' + (a ? ' disabled' : '') + '>' +
      (a ? '' : '<button class="btn js-quiz-check" type="button">核对</button>') +
    '</div>';
  }

  function quizHtml(book, item) {
    var qs = item.quiz || [];
    if (!qs.length) return "";
    var key = lessonKey(book, item), rec = state.quiz.lessons[key];
    var stale = rec && rec.qids && rec.qids.length && !qs.some(function (q) { return state.quiz.attempts[q.qid]; });
    var html = '<details class="quiz-box">' +
      '<summary><span class="quiz-label">读后自查</span>' +
        '<span class="quiz-meta">' + qs.length + ' 题 · ' + (typedMode() ? '默写' : '选择') + '</span>' +
        '<span class="quiz-score js-quiz-score">' + (stale ? "题目已更新" : quizScore(book, item)) + '</span>' +
      '</summary><div class="quiz-body">' +
        (state.storageOk ? '' : '<p class="quiz-warn">本浏览器无法保存小测记录，关闭页面后会丢失。</p>') +
        '<p class="quiz-note">先读一遍原文，再遮住它，用“选择”或“默写”凭记忆作答；答错的题会进入今日复习。</p>' +
        '<div class="quiz-tools">' + modeSwitch("") +
          '<button class="quiz-hide-prose" type="button" aria-pressed="false">遮住原文</button>' +
        '</div>';
    if (stale) html += '<p class="quiz-warn">题目已更新，旧记录不再对应。可以点“重做本课”重新开始。</p>';
    qs.forEach(function (q, i) {
      var a = state.quiz.attempts[q.qid];
      var options = typedMode() ? quizInputHtml(q, a, i) :
        '<div class="quiz-options" role="group" aria-label="第 ' + (i + 1) + ' 题选项">' +
          q.options.map(function (opt) {
            var cls = "quiz-opt";
            if (a && opt.toLowerCase() === q.answer.toLowerCase()) cls += " correct";
            if (a && opt.toLowerCase() === String(a.choice).toLowerCase() && !a.correct) cls += " wrong";
            return '<button class="' + cls + '" type="button" data-v="' + esc(opt) + '" lang="en"' +
              (a ? ' aria-disabled="true"' : '') + '>' + esc(opt) + '</button>';
          }).join("") +
        '</div>';
      html += '<div class="quiz-q" data-qid="' + esc(q.qid) + '">' +
        '<p class="quiz-prompt" lang="en">' + quizPrompt(q, !!a) + '</p>' + options +
        '<p class="quiz-feedback' + (a ? (a.correct ? " ok" : " bad") : "") + '" role="status">' +
          (a ? esc(quizFeedback(q, a.choice, a.correct)) : "") + '</p>' +
        '<p class="quiz-source"' + (a ? '' : ' hidden') + '>' + (a ? sourceLine(q.prompt, q.answer) : '') + '</p>' +
        '<p class="quiz-gloss"' + (a && q.gloss ? '' : ' hidden') + '>' + esc(q.gloss || "") + '</p>' +
      '</div>';
    });
    html += '<button class="btn ghost js-quiz-reset" type="button">重做本课</button></div></details>';
    return html;
  }

  function answerQuiz(book, item, btn) {
    var card = btn.closest(".quiz-q"), qid = card && card.getAttribute("data-qid");
    if (!qid || state.quiz.attempts[qid]) return;
    var q = (item.quiz || []).find(function (x) { return x.qid === qid; });
    if (!q) return;
    finishQuiz(book, item, q, card, btn.getAttribute("data-v") || "");
  }

  function submitQuizTyped(book, item, card) {
    if (!card) return;
    var qid = card.getAttribute("data-qid");
    if (!qid || state.quiz.attempts[qid]) return;
    var q = (item.quiz || []).find(function (x) { return x.qid === qid; });
    var input = $(".quiz-input", card);
    if (!q || !input) return;
    var chosen = input.value.trim().replace(/\s+/g, " ");
    if (!chosen) { input.focus(); return; }
    finishQuiz(book, item, q, card, chosen);
  }

  function finishQuiz(book, item, q, card, chosen) {
    if (state.quiz.attempts[q.qid]) return;
    var ok = chosen.toLowerCase() === q.answer.toLowerCase();
    state.quiz.attempts[q.qid] = { choice: chosen, correct: ok, at: todayStr() };
    var key = lessonKey(book, item);
    var rec = state.quiz.lessons[key] || { qids: [], score: 0, total: item.quiz.length, updated: "" };
    if (rec.qids.indexOf(q.qid) === -1) rec.qids.push(q.qid);
    rec.score = (item.quiz || []).filter(function (x) {
      var a = state.quiz.attempts[x.qid];
      return a && a.correct;
    }).length;
    rec.total = item.quiz.length;
    rec.updated = todayStr();
    state.quiz.lessons[key] = rec;
    saveQuiz();

    if (typedMode()) {
      var input = $(".quiz-input", card);
      if (input) {
        input.disabled = true;
        input.classList.add(ok ? "correct" : "wrong");
        if (!ok) input.setAttribute("aria-invalid", "true");
      }
      var check = $(".js-quiz-check", card);
      if (check) check.hidden = true;
    } else {
      $$(".quiz-opt", card).forEach(function (b) {
        b.setAttribute("aria-disabled", "true");
        var v = (b.getAttribute("data-v") || "").toLowerCase();
        if (v === q.answer.toLowerCase()) b.classList.add("correct");
        else if (v === chosen.toLowerCase()) b.classList.add("wrong");
      });
    }
    var blank = $(".quiz-blank", card);
    if (blank) blank.textContent = q.mask;
    var fb = $(".quiz-feedback", card);
    if (fb) {
      fb.className = "quiz-feedback " + (ok ? "ok" : "bad");
      fb.textContent = quizFeedback(q, chosen, ok);
    }
    var src = $(".quiz-source", card);
    if (src) { src.hidden = false; src.innerHTML = sourceLine(q.prompt, q.answer); }
    var gloss = $(".quiz-gloss", card);
    if (gloss && q.gloss) { gloss.hidden = false; gloss.textContent = q.gloss; }
    var score = $(".js-quiz-score");
    if (score) score.textContent = quizScore(book, item);
    if (!ok) queueReview(book, item, q);
  }

  function resetQuiz(book, item) {
    if (!window.confirm("重做本课会清除本课的小测记录。错题仍保留在今日复习。继续？")) return;
    var key = lessonKey(book, item), rec = state.quiz.lessons[key];
    var qids = (item.quiz || []).map(function (q) { return q.qid; });
    if (rec && rec.qids) qids = qids.concat(rec.qids);
    qids.forEach(function (qid) { delete state.quiz.attempts[qid]; });
    delete state.quiz.lessons[key];
    saveQuiz();
    renderLesson(book.id, item.n);
    var box = $(".quiz-box");
    if (box) {
      box.open = true;
      var summary = box.querySelector("summary");
      if (summary) summary.focus();
    }
    updateReviewBadges();
  }

  function bindQuiz(book, item) {
    var box = $(".quiz-box");
    if (!box) return;
    box.addEventListener("click", function (e) {
      var hideProse = e.target.closest(".quiz-hide-prose");
      if (hideProse) {
        var prose = $(".prose");
        if (prose) {
          var hidden = prose.classList.toggle("is-hidden");
          hideProse.setAttribute("aria-pressed", hidden ? "true" : "false");
          hideProse.textContent = hidden ? "显示原文" : "遮住原文";
        }
        return;
      }
      var mode = e.target.closest(".quiz-mode-btn");
      if (mode) {
        var y = window.scrollY;
        setQuizMode(mode.getAttribute("data-mode"));
        renderLesson(book.id, item.n);
        var nextBox = $(".quiz-box");
        if (nextBox) nextBox.open = true;
        window.scrollTo(0, y);
        var nextMode = $('.quiz-box .quiz-mode-btn[data-mode="' + state.quizMode + '"]');
        if (nextMode) nextMode.focus();
        return;
      }
      var check = e.target.closest(".js-quiz-check");
      if (check) { submitQuizTyped(book, item, check.closest(".quiz-q")); return; }
      var opt = e.target.closest(".quiz-opt");
      if (opt && box.contains(opt)) { answerQuiz(book, item, opt); return; }
      var reset = e.target.closest(".js-quiz-reset");
      if (reset) resetQuiz(book, item);
    });
    box.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && e.target.classList.contains("quiz-input")) {
        e.preventDefault();
        submitQuizTyped(book, item, e.target.closest(".quiz-q"));
      }
    });
  }

  function reviewCard(it) {
    var link = '#/book/' + it.book + '/lesson/' + it.n;
    var badge = it.lapses >= 4 ? '<span class="review-badge leech">易错</span>' : '';
    var meta = '第' + CN[it.book] + '册 · ' + esc(it.lesson) + (it.title ? ' · ' + esc(it.title) : '');
    var control = typedMode() ?
      '<div class="quiz-type review-type">' +
        '<input class="quiz-input review-input" type="text" lang="en" autocomplete="off" autocapitalize="off" spellcheck="false"' +
          ' placeholder="首字母 ' + esc((it.mask || it.answer).charAt(0)) + ' · 共 ' + it.length + ' 个字母"' +
          ' aria-label="复习答案">' +
        '<button class="btn js-review-check" type="button">核对</button>' +
      '</div>' :
      '<div class="review-options" role="group" aria-label="复习题选项">' +
        it.options.map(function (opt) {
          return '<button class="review-opt" type="button" data-v="' + esc(opt) + '" lang="en">' + esc(opt) + '</button>';
        }).join("") +
      '</div>';
    return '<article class="review-card" data-qid="' + esc(it.qid) + '">' +
      '<p class="review-meta"><span>' + meta + '</span>' + badge +
        '<span class="review-progress">连对 ' + (it.box || 0) + '/5</span></p>' +
      '<p class="review-prompt" lang="en">' + quizPrompt(it, false) + '</p>' +
      control +
      '<p class="review-feedback" role="status"></p>' +
      '<p class="review-source" hidden></p>' +
      '<p class="review-gloss" hidden>' + esc(it.gloss || "") + '</p>' +
      '<div class="review-actions"><a href="' + link + '">回原文核对</a>' +
        '<button class="js-review-drop" type="button">不再复习</button></div>' +
    '</article>';
  }

  function answerReview(card, chosen) {
    if (!card) return;
    var qid = card.getAttribute("data-qid");
    var it = qid && state.review.items[qid];
    var today = todayStr();
    if (!it || it.answeredOn === today) return;
    chosen = String(chosen || "").trim().replace(/\s+/g, " ");
    if (!chosen) {
      var empty = $(".review-input", card);
      if (empty) empty.focus();
      return;
    }
    var ok = chosen.toLowerCase() === it.answer.toLowerCase();
    it.answeredOn = today;
    it.updated = today;
    if (ok) {
      it.box = Math.min(5, (it.box || 0) + 1);
      it.due = addDays(today, [1, 3, 7, 16, 35][it.box - 1] || 35);
    } else {
      it.lapses = (it.lapses || 0) + 1;
      it.box = 0;
      it.due = addDays(today, 1);
      it.leech = it.lapses >= 4;
    }
    saveReview();

    if (typedMode()) {
      var input = $(".review-input", card);
      if (input) {
        input.disabled = true;
        input.classList.add(ok ? "correct" : "wrong");
        if (!ok) input.setAttribute("aria-invalid", "true");
      }
      var check = $(".js-review-check", card);
      if (check) check.hidden = true;
    } else {
      $$(".review-opt", card).forEach(function (b) {
        b.setAttribute("aria-disabled", "true");
        var v = (b.getAttribute("data-v") || "").toLowerCase();
        if (v === it.answer.toLowerCase()) b.classList.add("correct");
        else if (v === chosen.toLowerCase()) b.classList.add("wrong");
      });
    }
    var blank = $(".quiz-blank", card);
    if (blank) blank.textContent = it.mask;
    var fb = $(".review-feedback", card);
    if (fb) {
      fb.className = "review-feedback " + (ok ? "ok" : "bad");
      fb.textContent = ok
        ? "正确。" + (it.box >= 5 ? "已掌握，35 天后再见。" : "下次复习：" + formatDate(it.due) + "。")
        : "答错了。正确答案是 " + it.answer + "（首字母 " + (it.mask || it.answer).charAt(0) +
          "）。" + (it.leech ? "这题已错 4 次，先记住答案，明天再见。" : "明天再复习。");
    }
    var src = $(".review-source", card);
    if (src) { src.hidden = false; src.innerHTML = sourceLine(it.prompt, it.answer); }
    var gloss = $(".review-gloss", card);
    if (gloss && it.gloss) { gloss.hidden = false; gloss.textContent = it.gloss; }
    var progress = $(".review-progress", card);
    if (progress) progress.textContent = "连对 " + (it.box || 0) + "/5";
    if (it.lapses >= 4 && !$(".review-badge", card)) {
      var meta = $(".review-meta", card);
      if (meta) meta.insertAdjacentHTML("beforeend", '<span class="review-badge leech">易错</span>');
    }
    updateReviewBadges();
  }

  function dropReview(btn) {
    var card = btn.closest(".review-card"), qid = card && card.getAttribute("data-qid");
    if (!qid || !state.review.items[qid]) return;
    if (!window.confirm("从复习队列中移除这道题？")) return;
    delete state.review.items[qid];
    saveReview();
    renderReview();
    var title = $("#reviewTitle");
    if (title) title.focus();
    updateReviewBadges();
  }

  function renderReview() {
    setBookClass(null);
    document.title = "今日复习 · 新概念英语";
    var due = dueReview(), total = Object.keys(state.review.items).length, next = nextReviewDate();
    var shown = due.slice(0, 30);
    var head = '<header class="review-head">' +
      '<p class="review-kicker">错题回炉</p>' +
      '<h1 id="reviewTitle" tabindex="-1">今日复习</h1>' +
      '<p class="review-lead">' + (due.length ? (typedMode() ? "先凭记忆写下答案" : "先凭记忆选择") + "，再回原文核对。答对后按 1、3、7、16、35 天再出现。" : "今天没有待复习。") + '</p>' +
      '<div class="review-stats"><span><b>' + due.length + '</b> 今日待做</span><span><b>' + total + '</b> 在复习队列</span>' +
        (next ? '<span>下次 <b>' + esc(formatDate(next)) + '</b></span>' : '') + '</div>' +
      modeSwitch("review-mode") +
    '</header>';

    if (!total) {
      $("#view").innerHTML = '<div class="review-page">' + head +
        '<div class="review-empty"><p>还没有错题。做几道“读后自查”，答错的题会自动到这里。</p>' +
        '<p class="review-empty-links">' + BOOKS.map(function (b) {
          return '<a href="#/book/' + b.id + '/lesson/1">第' + CN[b.id] + '册</a>';
        }).join("") + '</p></div></div>';
      updateReviewBadges();
      return;
    }
    if (!due.length) {
      $("#view").innerHTML = '<div class="review-page">' + head +
        '<div class="review-empty"><p>今天没有待复习。' + (next ? '下次复习在 ' + esc(formatDate(next)) + '。' : '') + '</p></div></div>';
      updateReviewBadges();
      return;
    }

    $("#view").innerHTML = '<div class="review-page">' + head +
      (state.storageOk ? '' : '<p class="quiz-warn">本浏览器无法保存复习记录，关闭页面后会丢失。</p>') +
      '<div class="review-list" id="reviewList">' + shown.map(reviewCard).join("") + '</div>' +
      (due.length > shown.length ? '<button class="btn js-review-more" type="button">继续下一批（还有 ' + (due.length - shown.length) + ' 题）</button>' : '');

    var list = $("#reviewList");
    if (list) list.addEventListener("click", function (e) {
      var check = e.target.closest(".js-review-check");
      if (check) {
        var card = check.closest(".review-card");
        var input = $(".review-input", card);
        if (input) answerReview(card, input.value);
        return;
      }
      var opt = e.target.closest(".review-opt");
      if (opt) { answerReview(opt.closest(".review-card"), opt.getAttribute("data-v") || ""); return; }
      var drop = e.target.closest(".js-review-drop");
      if (drop) dropReview(drop);
    });
    if (list) list.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && e.target.classList.contains("review-input")) {
        e.preventDefault();
        answerReview(e.target.closest(".review-card"), e.target.value);
      }
    });
    $$(".review-mode .quiz-mode-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var y = window.scrollY;
        setQuizMode(btn.getAttribute("data-mode"));
        renderReview();
        window.scrollTo(0, y);
        var active = $('.review-mode .quiz-mode-btn[data-mode="' + state.quizMode + '"]');
        if (active) active.focus();
      });
    });
    var more = $(".js-review-more");
    if (more) more.addEventListener("click", function () {
      renderReview();
      var title = $("#reviewTitle");
      if (title) title.focus();
    });
    updateReviewBadges();
  }

  /* ---------- theme ---------- */

  function setTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    var btn = $("#themeBtn");
    if (btn) btn.textContent = theme === "dark" ? "日间" : "夜间";
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) {}
  }

  function initTheme() {
    var stored = null;
    try { stored = localStorage.getItem(THEME_KEY); } catch (e) {}
    if (stored !== "dark" && stored !== "light") {
      stored = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    setTheme(stored);
  }

  /* ---------- helpers ---------- */

  function bookById(id) { return BY_ID[id]; }

  function setBookClass(id) {
    ["book-1", "book-2", "book-3", "book-4"].forEach(function (cls) { document.body.classList.remove(cls); });
    if (id) document.body.classList.add("book-" + id);
  }

  function itemByN(book, n) {
    return book.items.find(function (item) { return item.n === n; });
  }

  function itemNo(book, item) {
    return book.id === 1 ? pad(item.l1) + "–" + pad(item.l2) : pad(item.n);
  }

  function lessonLabel(book, item) {
    return book.id === 1 ? "Lesson " + item.l1 + "–" + item.l2 : "Lesson " + pad(item.n);
  }

  function itemTitle(book, item) {
    if (book.id === 1) {
      var parts = String(item.title).split(" / ");
      return { en: parts[0], alt: parts.slice(1).join(" / "), zh: item.zh + (item.zh2 ? "　" + item.zh2 : "") };
    }
    return { en: item.en, alt: "", zh: item.zh };
  }

  function itemFocus(book, item) {
    return item.focus || "";
  }

  function unitFor(book, item) {
    if (book.id === 1) {
      return book.stages.find(function (s) { return s.n === item.stage; }) || book.stages[0];
    }
    if (book.id === 4) {
      return book.units.find(function (u) { return u.id === item.unit; }) || book.units[0];
    }
    return book.units.find(function (u) { return u.lessons.indexOf(item.n) !== -1; }) || book.units[0];
  }

  function groupsOf(book) {
    if (book.id === 1) {
      return book.stages.map(function (s) {
        return {
          title: "Stage " + s.roman + "　" + s.name,
          range: "Lesson " + s.from + "–" + s.to,
          desc: s.note,
          items: book.items.filter(function (item) { return item.stage === s.n; })
        };
      });
    }
    if (book.id === 4) {
      return book.units.map(function (u) {
        return {
          title: "Unit " + u.roman + "　" + u.title,
          range: "Lesson " + u.range,
          desc: u.note,
          items: book.items.filter(function (item) { return item.unit === u.id; })
        };
      });
    }
    return book.units.map(function (u) {
      return {
        title: "Unit " + (u.roman || u.id) + "　" + u.name,
        range: u.range,
        desc: u.desc,
        items: u.lessons.map(function (n) { return itemByN(book, n); }).filter(Boolean)
      };
    });
  }

  function toolLinks(book) {
    if (book.id === 1) {
      return [
        { href: "#/book/1/tool/patterns", label: "语法总表" },
        { href: "#/book/1/tool/glossary", label: "词汇表" },
        { href: "#/book/1/tool/cheatsheet", label: "速查表" }
      ];
    }
    if (book.id === 4) {
      return (book.docs || []).map(function (doc) {
        return { href: "#/book/" + book.id + "/doc/" + doc.id, label: doc.title };
      }).concat([{ href: "#/book/4/tool/sheet", label: "速查表" }]);
    }
    return (book.docs || []).map(function (doc) {
      return { href: "#/book/" + book.id + "/doc/" + doc.id, label: doc.title };
    });
  }

  function lessonHref(book, item) {
    return "#/book/" + book.id + "/lesson/" + item.n;
  }

  function rememberLast(book, item) {
    try { localStorage.setItem(LAST_KEY, JSON.stringify({ b: book.id, n: item.n })); } catch (e) {}
  }

  function lastLesson() {
    try {
      var saved = JSON.parse(localStorage.getItem(LAST_KEY) || "null");
      if (saved && BY_ID[saved.b] && itemByN(BY_ID[saved.b], saved.n)) {
        return { book: BY_ID[saved.b], item: itemByN(BY_ID[saved.b], saved.n) };
      }
    } catch (e) {}
    return null;
  }

  function progressPct(book) {
    return Math.round(doneCount(book) / book.total * 100);
  }

  /* ---------- home ---------- */

  function renderHome() {
    setBookClass(null);
    document.title = "新概念英语 · 四卷";
    var last = lastLesson();
    var continueHtml = last
      ? '<a href="' + lessonHref(last.book, last.item) + '">继续：第' + CN[last.book.id] + "册 " + lessonLabel(last.book, last.item) + "　" + itemTitle(last.book, last.item).en + "</a>"
      : '<a href="#/book/1/lesson/1">从第一册第一课开始</a>';

    var shelf = BOOKS.map(function (book, i) {
      var pct = progressPct(book);
      return '<a class="volume book-' + book.id + '" href="#/book/' + book.id + '" style="--cover:' + book.color + ';--i:' + i + '">' +
        '<span class="spine" aria-hidden="true"><b>' + book.roman + '</b><span>NCE</span></span>' +
        '<span class="vol-zh">第' + CN[book.id] + '册</span>' +
        '<span class="vol-en">' + esc(book.en) + '</span>' +
        '<span class="vol-cn">' + esc(book.zh) + '</span>' +
        '<span class="vol-count">' + esc(book.count) + '</span>' +
        '<span class="vol-note">' + esc(book.note) + '</span>' +
        '<span class="vol-specimen">“' + esc(book.specimen) + '”</span>' +
        '<span class="vol-progress"><span class="bar"><i style="--p:' + pct + '%"></i></span><span>' + doneCount(book) + ' / ' + book.total + (book.id === 1 ? ' 章' : ' 课') + '</span></span>' +
        '</a>';
    }).join("");

    var doneTotal = BOOKS.reduce(function (sum, b) { return sum + doneCount(b); }, 0);
    var stats = quizStats();
    var statHtml = '<section class="home-stats" aria-label="学习概览">' +
      '<div><b>' + doneTotal + '</b><span>已学篇目 / 276</span></div>' +
      '<div><b>' + (stats.answered ? stats.pct + '%' : '—') + '</b><span>小测正确率' +
        (stats.answered ? '（' + stats.answered + ' 题）' : '') + '</span></div>' +
      '<div><b>' + dueCount() + '</b><span>今日待复习</span></div>' +
    '</section>';

    $("#view").innerHTML = '<div class="home">' +
      '<section class="home-intro">' +
        '<h1>新概念英语<span>四卷</span></h1>' +
        '<p>第一册到第四册，276 篇精读、348 课。读原文、学句型、做默写、写输出；进度、正确率与今日复习自动记下。</p>' +
      '</section>' +
      '<section class="shelf" aria-label="四册目录">' + shelf + '</section>' +
      statHtml +
      '<div class="home-foot"><p>' + continueHtml + '<span class="home-foot-sep">·</span>' + reviewLink("home-review-link") + '</p><div class="total-bars"><i class="f1"></i><i class="f2"></i><i class="f3"></i><i class="f4"></i><span>总进度 ' + BOOKS.reduce(function (sum, b) { return sum + doneCount(b); }, 0) + ' / 276 篇</span></div></div>' +
    '</div>';
  }

  /* ---------- book contents ---------- */

  function renderBook(id) {
    var book = bookById(id);
    if (!book) return renderHome();
    setBookClass(id);
    document.title = "第" + CN[id] + "册 · " + book.en;
    var count = doneCount(book);
    var pct = progressPct(book);
    var groups = groupsOf(book).map(function (group) {
      var rows = group.items.map(function (item) {
        var title = itemTitle(book, item);
        var done = isDone(book, item.n) ? " done" : "";
        return '<a class="lesson-row' + done + '" href="' + lessonHref(book, item) + '">' +
          '<span class="no">' + itemNo(book, item) + '</span>' +
          '<span class="en">' + esc(title.en) + '</span>' +
          '<span class="zh">' + esc(title.zh) + '</span>' +
          '<span class="focus">' + esc(itemFocus(book, item)) + '</span>' +
        '</a>';
      }).join("");
      return '<section class="group"><div class="group-head"><h2>' + esc(group.title) + '</h2><span class="range">' + esc(group.range) + '</span><p class="desc">' + esc(group.desc) + '</p></div><div class="lesson-index">' + rows + '</div></section>';
    }).join("");
    var tools = toolLinks(book).map(function (tool) {
      return '<a href="' + tool.href + '">' + esc(tool.label) + '</a>';
    }).join("") + reviewLink("review-tool");

    $("#view").innerHTML = '<div class="book-page">' +
      '<header class="book-head">' +
        '<div><p class="book-kicker">第' + CN[id] + '册　' + esc(book.span) + '</p>' +
          '<h1>' + esc(book.en) + '</h1><p class="cn">' + esc(book.zh) + '</p>' +
          '<p class="note">' + esc(book.note) + '</p>' +
          '<div class="book-stat"><span>' + esc(book.count) + '</span><span class="progress"><i style="--p:' + pct + '%"></i></span><span>已学 ' + count + ' / ' + book.total + (id === 1 ? ' 章' : ' 课') + '</span></div>' +
          '<nav class="tool-links" aria-label="本册工具">' + tools + '</nav>' +
        '</div>' +
        '<div class="book-roman" aria-hidden="true">' + book.roman + '</div>' +
      '</header>' + groups +
    '</div>';
  }

  /* ---------- rail ---------- */

  function renderRail(book, activeN) {
    var groups = groupsOf(book).map(function (group) {
      var links = group.items.map(function (item) {
        var title = itemTitle(book, item);
        var active = item.n === activeN ? " active" : "";
        var aria = item.n === activeN ? ' aria-current="page"' : "";
        return '<li><a class="' + active.trim() + '" href="' + lessonHref(book, item) + '"' + aria + '><span class="no">' + itemNo(book, item) + '</span><span class="nm">' + esc(title.en) + '</span></a></li>';
      }).join("");
      return '<h3>' + esc(group.title) + '</h3><ul class="rail-list">' + links + '</ul>';
    }).join("");
    var tools = toolLinks(book).map(function (tool) {
      return '<a href="' + tool.href + '">' + esc(tool.label) + '</a>';
    }).join("") + reviewLink("");
    var count = doneCount(book);
    return '<aside class="rail" id="rail" aria-label="本册目录">' +
      '<button class="rail-close" id="railClose" type="button">收起</button>' +
      '<a class="rail-back" href="#/book/' + book.id + '">← 第' + CN[book.id] + '册目录</a>' +
      '<div class="rail-book"><b>' + book.roman + '</b><span>' + esc(book.en) + '</span></div>' +
      '<p class="rail-sub">' + esc(book.zh) + '</p>' +
      '<div class="rail-progress js-rail-bar" style="--p:' + progressPct(book) + '%"><i></i></div>' +
      '<p class="rail-count js-rail-count">已学 ' + count + ' / ' + book.total + (book.id === 1 ? ' 章' : ' 课') + '</p>' +
      groups +
      '<div class="rail-tools"><a href="#/">四卷首页</a>' + tools + '</div>' +
    '</aside>';
  }

  /* ---------- lesson ---------- */

  function studyGuide(book, item) {
    var focus = itemFocus(book, item);
    return '<details class="study-guide">' +
      '<summary>怎么学这一课<span>约 15 分钟</span></summary>' +
      '<ol>' +
        '<li><b>读</b><span>先通读原文和译文，不逐词查，抓住大意。</span><em>5 分钟</em></li>' +
        '<li><b>学</b><span>再看生词、句型与' + (book.id === 3 ? '批注' : '注释') +
          (focus ? '，把「' + esc(focus) + '」用熟' : '') + '。</span><em>5 分钟</em></li>' +
        '<li><b>测</b><span>先凭记忆用“默写”做 3 题；答错会自动进入今日复习。</span><em>5 分钟</em></li>' +
      '</ol>' +
      '<button class="btn js-start-typed" type="button">从默写开始</button>' +
    '</details>';
  }

  function renderLesson(id, n) {
    var book = bookById(id);
    var item = book && itemByN(book, n);
    if (!item) { location.hash = "#/book/" + id; return; }
    setBookClass(id);
    rememberLast(book, item);
    var title = itemTitle(book, item);
    var unit = unitFor(book, item);
    var unitName = book.id === 1 ? "Stage " + unit.roman + "　" + unit.name : "Unit " + (unit.roman || unit.id) + "　" + (unit.name || unit.title);
    document.title = "第" + CN[id] + "册 " + lessonLabel(book, item) + " · " + title.en;
    state.readText = item.readText || "";
    var done = isDone(book, item.n);

    var listen = state.readText ? '<button class="btn" id="btnListen" type="button">朗读原文</button>' : "";
    var railToggle = '<button class="btn ghost rail-toggle" id="railToggle" type="button">目录</button>';
    var header = '<header class="lesson-head">' +
      '<span class="lesson-folio" aria-hidden="true">' + itemNo(book, item) + '</span>' +
      '<p class="lesson-kicker"><span class="tag">第' + CN[id] + '册</span><span>' + lessonLabel(book, item) + '</span><span>' + esc(unitName) + '</span>' + (book.id === 4 && item.theme ? '<span class="theme">主题：' + esc(item.theme) + '</span>' : '') + '</p>' +
      '<h1>' + esc(title.en) + (title.alt ? '<span class="alt">' + esc(title.alt) + '</span>' : '') + '</h1>' +
      '<p class="zh">' + esc(title.zh) + '</p>' +
      (itemFocus(book, item) ? '<p class="lesson-focus">' + esc(itemFocus(book, item)) + '</p>' : '') +
      '<div class="actions">' +
        '<button class="btn js-mark' + (done ? " done" : "") + '" data-n="' + item.n + '" type="button">' + (done ? "已学 ✓" : "标记已学") + '</button>' +
        listen + railToggle + reviewLink("btn ghost") +
      '</div>' +
    '</header>';

    var prev = null, next = null;
    var index = book.items.indexOf(item);
    if (index > 0) prev = book.items[index - 1];
    if (index < book.items.length - 1) next = book.items[index + 1];
    var pager = '<nav class="pager" aria-label="上一课与下一课">' +
      (prev ? '<a href="' + lessonHref(book, prev) + '"><small>上一课</small><strong>' + esc(itemTitle(book, prev).en) + '</strong></a>' : '<span class="na"></span>') +
      (next ? '<a class="next" href="' + lessonHref(book, next) + '"><small>下一课</small><strong>' + esc(itemTitle(book, next).en) + '</strong></a>' : '<span class="na"></span>') +
    '</nav>';

    var notes = book.id === 3 ? notesHtml(item.n) : "";
    $("#view").innerHTML = '<div class="layout">' + renderRail(book, item.n) +
      '<article class="lesson-wrap book-' + id + '">' + header + studyGuide(book, item) +
        '<div class="prose">' + lessonBody(book, item) + '</div>' +
        quizHtml(book, item) +
        notes + (book.id === 3 ? "" : outputHtml(book, item)) + pager +
      '</article></div>';

    bindLesson(book, item);
  }

  function lessonBody(book, item) {
    if (book.id === 1) return book1Body(item);
    if (book.id === 4) return book4Body(item);
    return item.html;
  }

  function book1Body(item) {
    var out = "";
    out += '<section class="sec"><h2>核心</h2><p>' + item.coreHtml + '</p></section>';
    if (item.textHtml) out += '<section class="sec"><h2>课文原文</h2>' + item.textHtml + '</section>';
    if (item.frameworks && item.frameworks.length) {
      out += '<section class="sec"><h2>句型</h2><div class="pattern-list">' + item.frameworks.map(function (f) {
        return '<article class="pattern"><h3 class="pattern-name">' + f.nameHtml + '</h3>' +
          (f.detailHtml ? '<p class="pattern-def">' + f.detailHtml + '</p>' : '') +
          '<dl class="pattern-dl">' +
            (f.whenHtml ? '<dt>何时</dt><dd>' + f.whenHtml + '</dd>' : '') +
            (f.howHtml ? '<dt>怎么用</dt><dd>' + f.howHtml + '</dd>' : '') +
            (f.tradeHtml ? '<dt>注意</dt><dd>' + f.tradeHtml + '</dd>' : '') +
          '</dl></article>';
      }).join("") + '</div></section>';
    }
    if (item.concepts && item.concepts.length) {
      out += '<section class="sec"><h2>生词</h2><div class="word-list">' + item.concepts.map(function (w) {
        return '<div class="word">' + w.html + '</div>';
      }).join("") + '</div></section>';
    }
    if (item.mental && item.mental.length) {
      out += '<section class="sec"><h2>用法</h2><ul class="note-list">' + item.mental.map(function (m) { return '<li>' + m.html + '</li>'; }).join("") + '</ul></section>';
    }
    if (item.anti && item.anti.length) {
      out += '<section class="sec"><h2>常见错误</h2><div class="error-list">' + item.anti.map(function (a) {
        return '<div class="error">' +
          (a.left ? '<span class="wrong">' + esc(a.left) + '</span><span class="arrow">→</span>' : '') +
          '<span class="fix">' + a.fixHtml + '</span>' +
          (a.whyHtml ? '<span class="why">' + a.whyHtml + '</span>' : '') +
        '</div>';
      }).join("") + '</div></section>';
    }
    if (item.worked && item.worked.length) {
      out += '<section class="sec"><h2>课文精讲</h2><div class="worked-list">' + item.worked.map(function (b) {
        if (b.type === "lessonhead") return '<h3>' + esc(b.text) + '</h3>';
        if (b.type === "item" || b.type === "bullet") {
          return '<div class="worked-item">' +
            (b.type === "item" ? '<span class="worked-num">' + (b.num || "") + '</span>' : '<span></span>') +
            '<div>' + (b.en ? '<div class="worked-en" data-say="' + esc(b.en) + '">' + esc(b.en) + '</div>' : "") +
            (b.zhHtml ? '<div class="worked-zh">' + b.zhHtml + '</div>' : "") + '</div>' +
          '</div>';
        }
        if (b.type === "callout") return '<div class="callout"><span class="callout-label">' + esc(b.label) + '</span>' + b.html + '</div>';
        return '<p>' + b.html + '</p>';
      }).join("") + '</div></section>';
    }
    if (item.takeaways && item.takeaways.length) {
      out += '<section class="sec"><h2>本课要点</h2><ol class="takeaway-list">' + item.takeaways.map(function (t) { return '<li>' + t.html + '</li>'; }).join("") + '</ol></section>';
    }
    if (item.connects && item.connects.length) {
      out += '<section class="sec"><h2>前后衔接</h2><ul class="connect-list">' + item.connects.map(function (c) {
        var inner = (c.range ? '<b>' + esc(c.range) + '</b>　' : '') + c.textHtml;
        return '<li>' + (c.ch ? '<a href="#/book/1/lesson/' + c.ch + '">' + inner + '</a>' : inner) + '</li>';
      }).join("") + '</ul></section>';
    }
    return out;
  }

  function book4Body(item) {
    var s = item.sections || {};
    var t = item.text || {};
    var out = "";

    var trans = "";
    if (t.translation && t.translation.length) {
      trans = '<details class="translation"><summary>参考译文</summary><div class="translation-body">' +
        t.translation.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join("") + '</div></details>';
    }
    var notes = "";
    if (t.notes && t.notes.length) {
      notes = '<details class="translation"><summary>注释 ' + t.notes.length + ' 条</summary><div class="translation-body"><ol>' +
        t.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join("") + '</ol></div></details>';
    }
    out += '<section class="sec sec-text"><h2>原文</h2>' +
      (t.gap ? '<p class="reader-gap">' + esc(t.gap) + '</p>' : '') +
      (t.question ? '<p class="reader-q"><span class="q-label">Q</span>' + esc(t.question) + '</p>' : '') +
      '<div class="passage">' + (t.passage || []).map(function (p) { return '<p>' + esc(p) + '</p>'; }).join("") + '</div>' +
      ((t.source || t.words || (t.passage && t.passage.length)) ? '<p class="source-line">' + (t.source ? '— ' + esc(t.source) + '　' : '') + (t.words ? t.words + ' 词　' : '') + (t.passage && t.passage.length ? t.passage.length + ' 段' : '') + '</p>' : '') +
      trans + notes + '</section>';

    if (s.core) out += '<section class="sec"><h2>核心</h2><p>' + s.core + '</p></section>';

    if (s.frameworks && s.frameworks.length) {
      out += '<section class="sec"><h2>句型</h2><div class="pattern-list">' + s.frameworks.map(function (f) {
        return '<article class="pattern"><h3 class="pattern-name">' + f.name + '</h3>' +
          (f.def ? '<p class="pattern-def">' + f.def + '</p>' : '') +
          '<dl class="pattern-dl">' + (f.notes || []).map(function (nt) {
            return '<dt>' + esc((nt.label || "注").toLowerCase()) + '</dt><dd>' + nt.text + '</dd>';
          }).join("") + '</dl></article>';
      }).join("") + '</div></section>';
    }

    if (s.concepts && s.concepts.items && s.concepts.items.length) {
      out += '<section class="sec"><h2>生词</h2><div class="word-list">' + s.concepts.items.map(function (w) {
        if (w.note) return '<div class="word"><span class="word-def">' + w.note + '</span></div>';
        return '<div class="word"><span class="word-term">' + esc(w.word) + '</span>' +
          (w.ipa ? '<span class="word-ipa">' + esc(w.ipa) + '</span>' : '') +
          '<span class="word-def">' + esc(w.def) + '</span></div>';
      }).join("") + '</div></section>';
    }

    if ((s.models && s.models.length) || (s.anti && s.anti.length)) {
      out += '<section class="sec"><h2>用法与易错</h2>';
      if (s.models && s.models.length) out += '<ul class="note-list">' + s.models.map(function (m) { return '<li>' + fix4(m) + '</li>'; }).join("") + '</ul>';
      if (s.anti && s.anti.length) out += '<div class="error-list">' + s.anti.map(function (a) { return '<div class="error"><span class="fix">' + fix4(a) + '</span></div>'; }).join("") + '</div>';
      out += '</section>';
    }

    if (s.worked && s.worked.items && s.worked.items.length) {
      out += '<section class="sec"><h2>难句拆解</h2><div class="worked-list">' + s.worked.items.map(function (w, i) {
        return '<div class="worked-item"><span class="worked-num">' + pad(i + 1) + '</span><div><div class="worked-en">' + esc(w.sent) + '</div>' +
          (w.notes || []).map(function (n) { return '<div class="worked-zh">' + fix4(n) + '</div>'; }).join("") + '</div></div>';
      }).join("") + '</div></section>';
    }

    if (s.takeaways && s.takeaways.length) {
      out += '<section class="sec"><h2>本课要点</h2><ol class="takeaway-list">' + s.takeaways.map(function (x) { return '<li>' + fix4(x) + '</li>'; }).join("") + '</ol></section>';
    }
    if (s.connects && s.connects.length) {
      out += '<section class="sec"><h2>前后衔接</h2><ul class="connect-list">' + s.connects.map(function (x) { return '<li>' + fix4(x) + '</li>'; }).join("") + '</ul></section>';
    }
    return out;
  }

  function fix4(html) {
    return String(html).replace(/#\/lesson\//g, "#/book/4/lesson/");
  }

  /* ---------- book 3 notes ---------- */

  function outputPrompt(book, item) {
    if (book.id === 1) return "用本课学到的句型写 3 句对话或短文，至少用上 2 个本课生词。";
    if (book.id === 2) return "用本课 2 个句型复述故事，60–80 词，尽量不用中文。";
    return "用一句话概括本课主旨，再仿写一个本课难句。";
  }

  function outputHtml(book, item) {
    var key = lessonKey(book, item);
    var saved = (state.output[key] || {}).text || "";
    var focus = itemFocus(book, item);
    return '<details class="notes-box output-box"><summary>输出练习</summary>' +
      '<p class="output-task">' + esc(outputPrompt(book, item)) +
        (focus ? ' <b>本课重点：' + esc(focus) + '</b>' : '') + '</p>' +
      '<label class="note-field"><span>写在这里（只保存在本机）</span>' +
        '<textarea id="outputBox" rows="6">' + esc(saved) + '</textarea></label>' +
      '<span class="note-count" id="outputCount"></span>' +
      '<p class="output-check">自查：① 用上本课至少一个句型　② 没有中文　③ 写完后对照原文，改一处用词。</p>' +
    '</details>';
  }

  function bindOutput(book, item) {
    var box = $("#outputBox");
    if (!box) return;
    var count = $("#outputCount");
    function updateCount() {
      var words = box.value.trim() ? box.value.trim().split(/\s+/).length : 0;
      count.textContent = words + " 词";
    }
    box.addEventListener("input", function () {
      updateCount();
      clearTimeout(state.noteTimer);
      state.noteTimer = setTimeout(function () {
        state.output[lessonKey(book, item)] = { text: box.value, updated: todayStr() };
        saveOutput();
      }, 400);
    });
    updateCount();
  }

  function notesHtml(n) {
    var note = "", summary = "";
    try { note = localStorage.getItem("nce3.note." + n) || ""; } catch (e) {}
    try { summary = localStorage.getItem("nce3.summary." + n) || ""; } catch (e) {}
    return '<details class="notes-box"><summary>笔记与摘要</summary>' +
      '<label class="note-field"><span>笔记</span><textarea id="noteBox" rows="4"></textarea></label>' +
      '<label class="note-field"><span>摘要（不超过 80 词）</span><textarea id="summaryBox" rows="3"></textarea></label>' +
      '<span class="note-count" id="noteCount"></span>' +
      '<textarea hidden id="noteSeed">' + esc(note) + '</textarea>' +
      '<textarea hidden id="summarySeed">' + esc(summary) + '</textarea>' +
    '</details>';
  }

  function bindNotes(n) {
    var note = $("#noteBox"), summary = $("#summaryBox");
    if (!note || !summary) return;
    note.value = $("#noteSeed").value;
    summary.value = $("#summarySeed").value;
    var count = $("#noteCount");
    function save() {
      try { localStorage.setItem("nce3.note." + n, note.value); } catch (e) {}
      try { localStorage.setItem("nce3.summary." + n, summary.value); } catch (e) {}
    }
    function updateCount() {
      var words = summary.value.trim() ? summary.value.trim().split(/\s+/).length : 0;
      count.textContent = words + " / 80 词";
    }
    note.addEventListener("input", function () { clearTimeout(state.noteTimer); state.noteTimer = setTimeout(save, 400); });
    summary.addEventListener("input", function () { clearTimeout(state.noteTimer); state.noteTimer = setTimeout(save, 400); updateCount(); });
    updateCount();
  }

  /* ---------- binding ---------- */

  function bindLesson(book, item) {
    var mark = $(".js-mark");
    if (mark) mark.addEventListener("click", function () { toggleDone(book, item.n); });
    var listen = $("#btnListen");
    if (listen) listen.addEventListener("click", function () { speak(state.readText); });
    var toggle = $("#railToggle");
    if (toggle) toggle.addEventListener("click", function () { document.body.classList.toggle("rail-open"); });
    var close = $("#railClose");
    if (close) close.addEventListener("click", function () { document.body.classList.remove("rail-open"); });
    var startTyped = $(".js-start-typed");
    if (startTyped) startTyped.addEventListener("click", function () {
      setQuizMode("type");
      renderLesson(book.id, item.n);
      var box = $(".quiz-box");
      if (box) {
        box.open = true;
        box.scrollIntoView({ block: "start" });
        var input = $(".quiz-input", box);
        if (input) input.focus();
      }
    });
    bindQuiz(book, item);
    if (book.id === 3) bindNotes(item.n);
    else bindOutput(book, item);
  }

  function speak(text) {
    if (!text) return;
    if (!("speechSynthesis" in window)) { toast("当前浏览器不支持朗读"); return; }
    speechSynthesis.cancel();
    var utter = new SpeechSynthesisUtterance(text.replace(/\s+/g, " ").trim());
    utter.lang = "en-GB";
    utter.rate = 0.95;
    speechSynthesis.speak(utter);
  }

  /* ---------- docs & tools ---------- */

  function renderDoc(id, docId) {
    var book = bookById(id);
    var doc = book && (book.docs || []).find(function (d) { return d.id === docId; });
    if (!doc) { location.hash = "#/book/" + id; return; }
    setBookClass(id);
    document.title = doc.title + " · " + book.en;
    var siblings = book.docs.map(function (d) {
      return '<a href="#/book/' + id + '/doc/' + d.id + '"' + (d.id === doc.id ? ' aria-current="page"' : '') + '>' + esc(d.title) + '</a>';
    }).join("") + reviewLink("");
    $("#view").innerHTML = '<div class="doc-page">' +
      '<header class="doc-head">' +
        '<a class="rail-back" href="#/book/' + id + '">← 第' + CN[id] + '册目录</a>' +
        '<p class="kicker">第' + CN[id] + '册　' + esc(book.en) + '</p>' +
        '<h1>' + esc(doc.title) + '</h1><p>' + esc(doc.subtitle) + '</p>' +
        '<nav class="tool-links" aria-label="本册资料">' + siblings + '</nav>' +
      '</header>' +
      '<nav class="doc-toc" id="docToc" aria-label="本页目录"></nav>' +
      '<div class="prose" id="docBody">' + doc.html + '</div>' +
    '</div>';
    buildDocToc($("#docBody"), $("#docToc"));
  }

  function buildDocToc(body, toc) {
    if (!body || !toc) return;
    var heads = $$("h2", body);
    if (heads.length < 2) { toc.remove(); return; }
    heads.forEach(function (h, i) { if (!h.id) h.id = "doc-sec-" + (i + 1); });
    toc.innerHTML = heads.map(function (h) {
      return '<a href="#' + h.id + '">' + esc(h.textContent) + '</a>';
    }).join("");
    $$("a", toc).forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        var target = document.getElementById(a.getAttribute("href").slice(1));
        if (target) target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      });
    });
  }

  function renderTool(id, toolId) {
    var book = bookById(id);
    if (!book) return renderHome();
    setBookClass(id);
    var title = "", html = "";
    if (id === 1 && toolId === "patterns") {
      title = "语法总表";
      html = '<div class="pattern-list">' + book.patterns.map(function (p) {
        return '<article class="pattern"><h3 class="pattern-name">' + p.nameHtml + '</h3>' +
          '<dl class="pattern-dl">' +
            (p.whenHtml ? '<dt>何时</dt><dd>' + p.whenHtml + '</dd>' : '') +
            (p.howHtml ? '<dt>怎么用</dt><dd>' + p.howHtml + '</dd>' : '') +
            (p.tradeHtml ? '<dt>注意</dt><dd>' + p.tradeHtml + '</dd>' : '') +
          '</dl></article>';
      }).join("") + '</div>';
    } else if (id === 1 && toolId === "glossary") {
      title = "词汇表";
      var groups = {};
      book.glossary.forEach(function (g) {
        var letter = (g.term[0] || "#").toUpperCase();
        if (!/^[A-Z]$/.test(letter)) letter = "#";
        (groups[letter] = groups[letter] || []).push(g);
      });
      var letters = Object.keys(groups).sort();
      html = '<nav class="glossary-bar">' + letters.map(function (l) { return '<a href="#gl-' + l + '">' + l + '</a>'; }).join("") + '</nav>' +
        letters.map(function (l) {
          return '<section class="sec" id="gl-' + l + '"><h2>' + l + '</h2>' + groups[l].map(function (g) {
            return '<div class="gloss-entry"><b>' + esc(g.term) + '</b><span>' + esc(g.def) + '</span><em>' + esc(g.refs) + '</em>' +
              (g.ex ? '<span class="gloss-ex">' + esc(g.ex) + '<i>' + esc(g.exZh) + '</i></span>' : '') + '</div>';
          }).join("") + '</section>';
        }).join("");
    } else if (id === 1 && toolId === "cheatsheet") {
      title = "速查表";
      html = book.cheatsheet.html;
    } else if (id === 4 && toolId === "sheet") {
      title = "速查表";
      html = book.sheetHtml;
    } else {
      location.hash = "#/book/" + id;
      return;
    }
    document.title = title + " · " + book.en;
    $("#view").innerHTML = '<div class="doc-page">' +
      '<header class="doc-head"><a class="rail-back" href="#/book/' + id + '">← 第' + CN[id] + '册目录</a><p class="kicker">第' + CN[id] + '册　' + esc(book.en) + '</p><h1>' + esc(title) + '</h1><p>' + esc(book.zh) + '</p></header>' +
      '<div class="prose" id="toolBody">' + html + '</div>' +
    '</div>';
    if (id === 1 && toolId === "cheatsheet") {
      buildCheatToc(book.cheatsheet.toc);
    }
  }

  function buildCheatToc(items) {
    if (!items || !items.length) return;
    var body = $("#toolBody");
    var heads = $$("h2", body);
    if (!heads.length) return;
    var nav = document.createElement("nav");
    nav.className = "doc-toc";
    nav.setAttribute("aria-label", "本页目录");
    nav.innerHTML = items.map(function (item, i) {
      var head = heads[i];
      if (head && !head.id) head.id = item.id || "cheat-" + (i + 1);
      return '<a href="#' + (head ? head.id : item.id) + '">' + esc(item.title) + '</a>';
    }).join("");
    body.parentNode.insertBefore(nav, body);
    $$("a", nav).forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        var target = document.getElementById(a.getAttribute("href").slice(1));
        if (target) target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      });
    });
  }

  /* ---------- search ---------- */

  function buildSearchIndex() {
    if (state.searchIndex) return state.searchIndex;
    var idx = [];
    BOOKS.forEach(function (book) {
      book.items.forEach(function (item) {
        var title = itemTitle(book, item);
        var raw = "";
        if (book.id === 1) {
          raw = [item.title, item.zh, item.zh2, item.coreText, item.textPlain,
            (item.frameworks || []).map(function (f) { return f.plain; }).join(" "),
            (item.takeaways || []).map(function (t) { return t.plain; }).join(" "),
            (item.connects || []).map(function (c) { return c.plain; }).join(" ")].filter(Boolean).join(" ");
        } else if (book.id === 4) {
          raw = [item.en, item.zh, item.focus, item.search].filter(Boolean).join(" ");
        } else {
          raw = [item.en, item.zh, item.focus, item.text].filter(Boolean).join(" ");
        }
        idx.push({
          book: book, title: title.en, sub: title.zh, raw: raw,
          hay: raw.toLowerCase(), href: lessonHref(book, item),
          num: item.n, l1: item.l1, l2: item.l2
        });
      });
      (book.docs || []).forEach(function (doc) {
        var raw = [doc.title, doc.subtitle, doc.text].filter(Boolean).join(" ");
        idx.push({
          book: book, title: doc.title, sub: doc.subtitle, raw: raw,
          hay: raw.toLowerCase(), href: "#/book/" + book.id + "/doc/" + doc.id
        });
      });
    });
    state.searchIndex = idx;
    return idx;
  }

  function snippet(raw, query) {
    var text = String(raw || "").replace(/\s+/g, " ").trim();
    if (!text) return "";
    var at = text.toLowerCase().indexOf(query.toLowerCase());
    if (at < 0) at = 0;
    var start = Math.max(0, at - 55);
    var end = Math.min(text.length, at + query.length + 110);
    var s = (start > 0 ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "");
    var safe = esc(s);
    try {
      return safe.replace(new RegExp("(" + escapeReg(esc(query)) + ")", "gi"), "<mark>$1</mark>");
    } catch (e) {
      return safe;
    }
  }

  function renderSearch(query) {
    setBookClass(null);
    document.title = "搜索 “" + query + "” · 四卷";
    var q = query.trim();
    $("#searchInput").value = q;
    var results = [];
    if (q) {
      var lessonQuery = q.match(/^(?:lesson|l|第)\s*(\d+)\s*(?:课)?$/i);
      if (lessonQuery) {
        var wanted = parseInt(lessonQuery[1], 10);
        results = buildSearchIndex().filter(function (entry) {
          return entry.book.id === 1 ? (entry.l1 === wanted || entry.l2 === wanted) : entry.num === wanted;
        });
      } else {
        var tokens = q.toLowerCase().split(/\s+/);
        results = buildSearchIndex().filter(function (entry) {
          return tokens.every(function (t) { return entry.hay.indexOf(t) !== -1; });
        });
      }
      results.sort(function (a, b) {
        var at = a.title.toLowerCase() === q.toLowerCase() ? 1 : 0;
        var bt = b.title.toLowerCase() === q.toLowerCase() ? 1 : 0;
        return bt - at;
      });
    }
    var shown = results.slice(0, 80);
    var groups = {};
    shown.forEach(function (r) { (groups[r.book.id] = groups[r.book.id] || []).push(r); });

    var body = "";
    if (!q) {
      body = '<div class="empty">输入课文标题、单词、语法点或课号，例如“过去完成时”“handbag”“Lesson 12”。</div>';
    } else if (!results.length) {
      body = '<div class="empty">没有找到“' + esc(q) + '”。试试更短的关键词，或换一个说法。</div>';
    } else {
      body = Object.keys(groups).sort().map(function (bid) {
        var book = bookById(Number(bid));
        return '<section class="result-group"><h2>第' + CN[book.id] + '册　' + esc(book.en) + '　' + groups[bid].length + ' 条</h2>' +
          groups[bid].map(function (r) {
            return '<a class="result" href="' + r.href + '">' +
              '<div class="dir">第' + CN[book.id] + '册</div>' +
              '<div class="result-title">' + esc(r.title) + '</div>' +
              '<div class="result-sub">' + esc(r.sub) + '</div>' +
              '<div class="result-snippet">' + snippet(r.raw, q) + '</div>' +
            '</a>';
          }).join("") + '</section>';
      }).join("");
      if (results.length > shown.length) {
        body += '<div class="empty">只显示前 80 条，共 ' + results.length + ' 条。请把关键词写得更具体。</div>';
      }
    }

    $("#view").innerHTML = '<div class="search-page">' +
      '<h1>' + (q ? "搜索 “" + esc(q) + "”" : "搜索") + '</h1>' +
      '<p class="count">' + (q ? results.length + ' 条结果，来自四册课文与资料。' : '四册课文、译文、生词与速查，一起搜。') + '</p>' +
      body +
    '</div>';
  }

  /* ---------- router ---------- */

  function route() {
    document.body.classList.remove("rail-open");
    var raw = (location.hash || "#/").replace(/^#\/?/, "");
    var parts = raw.split("/").filter(Boolean);
    window.scrollTo(0, 0);
    if (!parts.length) return renderHome();
    if (parts[0] === "book") {
      var id = parseInt(parts[1], 10);
      if (parts[2] === "lesson") return renderLesson(id, parseInt(parts[3], 10));
      if (parts[2] === "doc") return renderDoc(id, parts[3]);
      if (parts[2] === "tool") return renderTool(id, parts[3]);
      return renderBook(id);
    }
    if (parts[0] === "search") {
      var q = "";
      try { q = decodeURIComponent(parts.slice(1).join("/")); } catch (e) {}
      return renderSearch(q);
    }
    if (parts[0] === "review") return renderReview();
    renderHome();
  }

  function init() {
    initTheme();
    var themeBtn = $("#themeBtn");
    if (themeBtn) themeBtn.addEventListener("click", function () {
      setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
    });
    var form = $("#searchForm");
    if (form) form.addEventListener("submit", function (e) {
      e.preventDefault();
      var q = $("#searchInput").value.trim();
      if (q) location.hash = "#/search/" + encodeURIComponent(q);
    });
    document.addEventListener("click", function (e) {
      var say = e.target.closest("[data-say]");
      if (say) { e.preventDefault(); speak(say.getAttribute("data-say")); }
    });
    window.addEventListener("hashchange", function () { route(); updateReviewBadges(); });
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) return;
      updateReviewBadges();
      if ((location.hash || "").indexOf("#/review") === 0) renderReview();
    });
    route();
    updateReviewBadges();
  }

  init();
})();
