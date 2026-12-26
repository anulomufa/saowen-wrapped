/* Saowen Wrapped · 作者 anulomufa (https://github.com/anulomufa) · CC BY-NC 4.0：可以分享和修改，须署名，不得用于商业目的 https://creativecommons.org/licenses/by-nc/4.0/
 *
 * 「扫文导出」书签的完整源代码，给想先看一眼再安装的人。书签里的代码就是这份文件去掉注释和缩进后的样子，电脑版和手机版完全相同。
 * 这份文件只供阅读，不需要安装或运行。 */
(function(){
/* Saowen Wrapped – shared code for the exporter and the dashboard.
 * Runs in the browser (window.SaowenCore) and in Node (module.exports) for tests. No network here. */
(function (root) {
  "use strict";

  const STATUSES = { want: "想看", ing: "在看", have: "看过", keep: "搁置", drop: "抛弃" };
  const STATUS_ORDER = ["想看", "在看", "看过", "搁置", "抛弃"];
  const FIELDS = ["status", "title", "author", "rating", "rating_stars", "tags", "comment",
    "comment_cut_off", "date", "date_raw", "novel_id"];
  const WEEKDAYS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };

  // ---------- dates: same rules as site_dates.py; `now` is a Date holding Shanghai wall-clock time ----------
  const pad = (n) => String(n).padStart(2, "0");
  const fmt = (d, hm) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const validDate = (y, m, d) => {
    const x = new Date(y, m - 1, d);
    return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d ? x : null;
  };

  /** Current time in Asia/Shanghai as a Date whose local fields are Shanghai's wall clock. */
  function shanghaiNow() {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date()).map((x) => [x.type, x.value]));
    return new Date(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  }

  function parseDate(raw, now) {
    raw = (raw || "").trim();
    const nowHm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    if (raw.startsWith("刚刚")) return fmt(now, nowHm);
    let m = raw.match(/^(\d+)\s*(秒|分钟|小时)前/);
    if (m) {
      const ms = { 秒: 1e3, 分钟: 6e4, 小时: 36e5 }[m[2]] * +m[1];
      const t = new Date(now.getTime() - ms);
      return fmt(t, `${pad(t.getHours())}:${pad(t.getMinutes())}`);
    }
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    m = raw.match(/(\d{1,2}):(\d{2})/);
    const hm = m ? `${pad(+m[1])}:${m[2]}` : "00:00";
    let day = null;
    if (raw.startsWith("今天")) day = today;
    else if (raw.startsWith("昨天")) day = addDays(today, -1);
    else if (raw.startsWith("前天")) day = addDays(today, -2);
    else if ((m = raw.match(/^(?:星期|周)([一二三四五六日天])/))) {
      // within the past week; today's own weekday would show as 今天, so it means 7 days ago
      const back = ((today.getDay() - WEEKDAYS[m[1]]) % 7 + 7) % 7 || 7;
      day = addDays(today, -back);
    } else if ((m = raw.match(/^(\d{4})(?:年|-)(\d{1,2})(?:月|-)(\d{1,2})/))) day = validDate(+m[1], +m[2], +m[3]);
    else if ((m = raw.match(/^(\d{1,2})月(\d{1,2})日/))) {
      // no year: the current year unless that is in the future or doesn't exist (2月29日)
      for (let y = today.getFullYear(); y > today.getFullYear() - 9 && !day; y--) {
        const d = validDate(y, +m[1], +m[2]);
        if (d && d <= today) day = d;
      }
    }
    return day ? fmt(day, hm) : "";
  }

  // ---------- shelf pages ----------
  function parseRating(stars) {
    if (!stars) return "";
    return (stars.match(/★/g) || []).length + 0.5 * (stars.match(/☆/g) || []).length;
  }

  const text = (el) => (el ? el.textContent.trim() : "");
  const CUT_OFF = /…*\s*（查看全文[^）]*）$/;

  // A long comment is cut short on list pages and links to its own page, which holds the whole text.
  const REVIEW = /^\/readstatuses\/view\/[0-9a-f-]+$/i;

  /** Parse one shelf list page (a Document). Returns { rows, next } where next is a path or null.
   *  A row whose comment was cut short also carries `review`, the path of the whole comment; it is not written to the CSV. */
  function parseShelfPage(doc, statusKey, now) {
    const rows = [];
    for (const item of doc.querySelectorAll("li.item")) {
      const link = item.querySelector("a.novellink");
      if (!link) throw new Error("页面结构和预期不同：有条目没有作品链接");
      const stars = text(item.querySelector(".ratestar"));
      const raw = text(item.querySelector(".timestamp"));
      const comment = [...item.querySelectorAll("p")].map((p) => p.textContent.trim()).join("\n").trim();
      rows.push({
        status: STATUSES[statusKey], title: text(link).replace(/^《|》$/g, ""),
        author: text(item.querySelector("a.authorlink")), rating: parseRating(stars), rating_stars: stars,
        tags: [...item.querySelectorAll(".tags .tag")].map(text).join("|"), comment,
        comment_cut_off: CUT_OFF.test(comment) ? 1 : 0, date: parseDate(raw, now), date_raw: raw,
        novel_id: link.getAttribute("novel_id") || "",
      });
      const row = rows[rows.length - 1];
      if (row.comment_cut_off) row.review = [...item.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")).find((h) => REVIEW.test(h)) || "";
    }
    const nxt = doc.querySelector(".next a[href]"), href = nxt && nxt.getAttribute("href").trim();
    return { rows, next: href && href[0] !== "#" ? href : null };   // a bare "#" goes nowhere: the last page's switched-off button
  }

  /** The whole text of a comment from its own page (a Document), or "" if the page holds none.
   *  Later additions are headed "===== 2022-04-11 13:00 =====" there and "2022-04-11 更新评论" on list pages; keep the list form. */
  function parseReview(doc) {
    const box = doc.querySelector("#review-content");
    if (!box) return "";
    for (const br of box.querySelectorAll("br")) br.replaceWith("\n");
    return [...box.querySelectorAll("p")].map((p) => p.textContent.trim()).filter(Boolean).join("\n")
      .replace(/^[ \t]*=====\s*(\d{4}-\d{2}-\d{2})\s+\d{1,2}:\d{2}\s*=====[ \t]*$/gm, "$1 更新评论");
  }

  /** The logged-in user's own id, from their home page (/users/), which links to /users/<id>/want. */
  function ownUserId(doc) {
    for (const a of doc.querySelectorAll("a[href]")) {
      const m = a.getAttribute("href").match(/^\/users\/(\d+)\/want$/);
      if (m) return m[1];
    }
    return null;
  }

  // ---------- CSV ----------
  function toCSV(rows, fields = FIELDS) {
    const cell = (v) => {
      const s = v === undefined || v === null ? "" : String(v);
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return "\ufeff" + [fields.join(","), ...rows.map((r) => fields.map((f) => cell(r[f])).join(","))].join("\r\n") + "\r\n";
  }

  /** A copy for reading in a spreadsheet. toCSV() keeps every word as it was, so a title like =1+1 would run there as a formula;
   *  here such a cell starts with an apostrophe, which makes it text. Spaces and invisible characters in front do not hide it,
   *  and full-width ＝＋－＠ count too. Plain numbers stay numbers. Not a backup: the apostrophes are extra characters. */
  const FORMULA = /^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]|^[\t\r\n]/u, NUMBER = /^[+-]?\d+(\.\d+)?$/;
  function toSheetCSV(rows, fields = FIELDS) {
    const cell = (v) => {
      const s = v === undefined || v === null ? "" : String(v);
      return `"${(FORMULA.test(s) && !NUMBER.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;
    };
    return "\ufeff" + [fields, ...rows.map((r) => fields.map((f) => r[f]))].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
  }

  /** Read a CSV. `header` is its column names in this tool's terms, `torn` how many rows have more cells than columns
   *  (they are left out: their values sit under the wrong names), `open` whether the file ends inside a quoted cell, as a cut-off file does. */
  function readCSV(textIn) {
    const s = textIn.replace(/^\ufeff/, "");
    const out = [];
    let row = [], cell = "", quoted = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quoted) {
        if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && s[i + 1] === "\n") i++;
        row.push(cell); out.push(row); row = []; cell = "";
      } else cell += ch;
    }
    if (cell || row.length) { row.push(cell); out.push(row); }
    const all = out.filter((r) => r.some((c) => c.trim()));
    if (!all.length) return { header: [], rows: [], torn: 0, open: quoted };
    const header = all[0].map((h) => HEADER_ALIASES.get(h.trim()) || h.trim());
    const whole = all.slice(1).filter((r) => !r.slice(header.length).some((c) => c.trim()));
    return { header, rows: whole.map((r) => Object.fromEntries(header.map((h, k) => [h, (r[k] || "").trim()]))), torn: all.length - 1 - whole.length, open: quoted };
  }
  const parseCSV = (textIn) => readCSV(textIn).rows;

  // Columns of this tool's export, plus guesses for the site's old export (not confirmed: no sample).
  const HEADER_ALIASES = new Map(Object.entries({ 状态: "status", 标题: "title", 作品: "title", 书名: "title", 作者: "author", 评分: "rating_stars",
    标签: "tags", 评论: "comment", 时间: "date_raw", 日期: "date_raw" }));

  // What the charts will draw. A file can hold anything, so a value outside these is treated as not given; the file itself is never changed.
  const FIRST_YEAR = 2000, MAX_TAGS = 60;
  /** "2026-12-17 07:44", or the same after a spreadsheet has saved it as 2026/12/17 7:44. "" if it is no real day from 2000 to this year. */
  function cleanDate(raw, now) {
    const m = String(raw).match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T]+(\d{1,2}):(\d{2})(?::\d{2})?)?$/);
    const day = m && validDate(+m[1], +m[2], +m[3]);
    if (!day || +m[1] < FIRST_YEAR || +m[1] > now.getFullYear()) return "";
    return fmt(day, m[4] && +m[4] < 24 && +m[5] < 60 ? `${pad(+m[4])}:${m[5]}` : "00:00");
  }
  /** Text fit to draw: no control characters or broken emoji, which an SVG picture cannot hold, and no endless line. */
  const clean = (s, max) => {
    const t = (s || "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\p{Cs}]/gu, "");
    return t.length > max ? [...t.slice(0, max)].slice(0, -1).join("") + "…" : t;
  };

  /** Normalise rows from any supported CSV: numeric rating, parsed date, known status.
   *  `report`, if given, is filled with how many rows were left out and how many values could not be used. */
  function normalise(rows, now, report = {}) {
    Object.assign(report, { status: 0, title: 0, date: 0, rating: 0 });
    return rows.filter((r) => {
      const why = !STATUS_ORDER.includes(r.status) ? "status" : !r.title ? "title" : "";
      if (why) report[why]++;
      return !why;
    }).map((r) => {
      const given = r.rating !== undefined && r.rating !== "" ? +r.rating : parseRating(r.rating_stars || "");
      const rating = given !== "" && given > 0 && given <= 5 ? given : null;     // 0 is a book with no stars, not a bad one
      if (rating === null && given !== "" && given !== 0) report.rating++;
      const date = cleanDate(r.date || "", now) || cleanDate(parseDate(r.date_raw || "", now), now);
      if (!date && (r.date || r.date_raw)) report.date++;
      return { ...r, title: clean(r.title, 200), author: clean(r.author, 100), comment: clean(r.comment, 50000), rating, date, year: date ? +date.slice(0, 4) : null,
        tagList: (r.tags || "").split(/[|,，]/, MAX_TAGS).map((t) => clean(t.trim(), 60)).filter(Boolean) };
    });
  }

  // ---------- statistics ----------
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const countBy = (items, key) => {
    const m = new Map();
    for (const it of items) for (const k of [].concat(key(it))) if (k) m.set(k, (m.get(k) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  };
  // the cut-off mark is only ever at the very end, and looking for it there alone keeps a long comment quick
  const commentLength = (c = "") => (c.slice(0, -200) + c.slice(-200).replace(CUT_OFF, "")).replace(/\s/g, "").length;

  /** Everything the dashboard shows. 想看 is intent: it never counts towards ratings or verdicts. */
  function stats(rows, now, minYearEntries = 30) {
    const byStatus = Object.fromEntries(STATUS_ORDER.map((s) => [s, rows.filter((r) => r.status === s).length]));
    const read = rows.filter((r) => r.status !== "想看");
    const rated = read.filter((r) => r.rating !== null);
    const ratings = rated.map((r) => r.rating);
    const avg = mean(ratings);
    const sd = ratings.length > 1 ? Math.sqrt(mean(ratings.map((x) => (x - avg) ** 2))) : null;
    const finishedOrDropped = byStatus["看过"] + byStatus["抛弃"];
    const histogram = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((v) => [v, ratings.filter((x) => x === v).length]);

    const authors = countBy(read, (r) => r.author).slice(0, 10).map(([name, n]) => {
      const rs = rated.filter((r) => r.author === name).map((r) => r.rating);
      return { name, books: n, avg: mean(rs) };
    });
    const tags = countBy(rows, (r) => r.tagList).slice(0, 20);

    const dated = rows.filter((r) => r.year);
    const years = countBy(dated, (r) => String(r.year)).sort((a, b) => a[0] - b[0]);
    const busyDays = countBy(dated, (r) => r.date.slice(0, 10)).filter(([, n]) => n >= 20);
    const bulkShare = dated.length ? busyDays.reduce((s, [, n]) => s + n, 0) / dated.length : 0;

    // early vs recent tags: oldest third vs newest third of dated, tagged entries
    const tagged = dated.filter((r) => r.tagList.length).sort((a, b) => a.date.localeCompare(b.date));
    const third = Math.floor(tagged.length / 3);
    const shift = third >= 10 ? {
      early: countBy(tagged.slice(0, third), (r) => r.tagList).slice(0, 5),
      recent: countBy(tagged.slice(-third), (r) => r.tagList).slice(0, 5),
      from: tagged[0].date.slice(0, 4), to: tagged[tagged.length - 1].date.slice(0, 4),
    } : null;

    const thisYear = now.getFullYear();
    const yearRows = rows.filter((r) => r.year === thisYear);
    const year = yearRows.length >= minYearEntries ? {
      year: thisYear, entries: yearRows.length,
      byStatus: Object.fromEntries(STATUS_ORDER.map((s) => [s, yearRows.filter((r) => r.status === s).length])),
      avg: mean(yearRows.filter((r) => r.status !== "想看" && r.rating !== null).map((r) => r.rating)),
      tags: countBy(yearRows, (r) => r.tagList).slice(0, 5),
      best: yearRows.filter((r) => r.status !== "想看" && r.rating !== null).sort((a, b) => b.rating - a.rating)[0] || null,
    } : { year: thisYear, entries: yearRows.length, tooFew: true };

    const commented = read.filter((r) => commentLength(r.comment) > 0);
    const longest = commented.slice().sort((a, b) => commentLength(b.comment) - commentLength(a.comment))[0] || null;
    // equal ratings: the longest comment first, then the most recent
    const top = rated.slice().sort((a, b) => b.rating - a.rating || commentLength(b.comment) - commentLength(a.comment) || (b.date || "").localeCompare(a.date || "")).slice(0, 10);

    return {
      total: rows.length, byStatus, read: read.length, rated: rated.length,
      ratedShare: read.length ? rated.length / read.length : null, avg, sd, histogram,
      mostGiven: histogram.slice().sort((a, b) => b[1] - a[1])[0],
      dropRate: finishedOrDropped ? byStatus["抛弃"] / finishedOrDropped : null,
      authors, tags, years, bulkShare, shift, year, top,
      commented: commented.length, longest: longest && { title: longest.title, chars: commentLength(longest.comment) },
      first: dated.length ? dated.reduce((a, r) => (r.date < a ? r.date : a), dated[0].date) : null,
      undated: rows.length - dated.length,
    };
  }

  /** A friendly description of rating habits. */
  function raterType(s) {
    if (s.avg === null) return "不太打分的人";
    if (s.avg >= 4) return "温柔的夸夸型读者";
    if (s.avg <= 2.75) return "严格的挑剔型读者";
    return s.sd !== null && s.sd >= 1 ? "爱憎分明的读者" : "公允的中庸型读者";
  }

  const api = { STATUSES, STATUS_ORDER, FIELDS, REVIEW, shanghaiNow, parseDate, parseRating, parseShelfPage, parseReview, ownUserId,
    toCSV, toSheetCSV, readCSV, parseCSV, normalise, stats, raterType, commentLength };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SaowenCore = api;
})(typeof window !== "undefined" ? window : globalThis);

/* 导出书签的弹窗文字，按出现的顺序排列。All text in the export pop-up, in the order it appears.
 *
 * 怎么改：只改引号里面的字，存盘后运行  node tools/build.mjs
 *   · {花括号} 会换成数字或名字，可以挪位置或删掉，但不要改里面的英文。写错了，生成时会提示。
 *   · 想换行就写 \n。引号请用「」，不要用英文双引号 "。
 *   · 改完以后要重新安装书签才会生效。
 *   · 说明文字请单独写一行，不要跟在句子后面：那样会一起装进书签里。
 */
(function (root) {
  "use strict";
  const TEXT = {

    // ───────── 点书签后，浏览器自己弹出的提示 ─────────
    ask: {
      // 不在扫文小院的页面上
      wrongSite: "请先打开扫文小院（saowen.net）并登录，再点这个书签。",
      // 正在导出时又点了一次书签
      running: "导出还在进行中，请等它完成。",
      // 导出停在一半时又点了一次书签
      paused: "上次的导出中途暂停了。请点下面的「继续」；想重新开始，请先点「关闭」。",
      // 开始之前的确认
      start: "将导出你自己的书架。\n\n为了不给网站添负担，每页之间会等 2–3 秒，如果记录多，耗时可能较长；长评论要逐条分别读取全文，完全导出需要更长时间。\n\n导出期间请不要关闭或刷新这个页面，也先不要增加新记录。电脑上可以切到别的标签页后台运行，手机上请一直停在这个页面。\n\n开始导出？",
    },

    // ───────── 按钮 ─────────
    // 别的句子里提到「继续」「关闭」时，要和这里的按钮一致
    buttons: { cancel: "取消", skip: "跳过长评论，直接保存", goOn: "继续", savePart: "保存目前已读取的记录", close: "关闭" },

    // ───────── 正在读取 ─────────
    progress: {
      account: "正在确认你的账号……",
      page: "正在读取「{list}」第 {page} 页，已导出 {n} 条……",
      retry: "网络不稳定，{seconds} 秒后重试……",
      comments: "书架已读完，正在读取长评论的全文（第 {i} 条，共 {n} 条），还要大约 {minutes} 分钟……",
    },

    // ───────── 各书架的条数：「想看 12，在看 3（没读完），看过 没有读到」 ─────────
    // 填进下面的 {counts}
    counts: { missing: "没有读取", part: "（没读完）" },

    // ───────── 顺利读完，从上到下 ─────────
    done: {
      title: "完成！",
      // 有书架一条都没读到，又没法确认它是空的，就用这句代替「完成！」
      unsure: "读取结束，但{lists}没有读到记录，也无法确认数据是否不存在。请到网站上核对。",
      total: "共导出 {n} 条，文件名 {file}。",
      counts: "{counts}。可以和网站上的数目对一下。",
      // 下面四句，有这种情况才出现
      twice: "导出时有 {n} 条记录重复出现（完全相同的只保留一条）。如果刚才更新过记录，请重新导出一次。",
      resumed: "中途停止后恢复读取，现在导出完成。如果停下的时候添加了新的记录，可能有遗漏，建议重新导出一次。",
      cutWant: "「想看」里有 {n} 条长评论只保存了开头部分。",
      cutOther: "有 {n} 条长评论没能取到全文，只保存了开头部分。",
      noFile: "如果没有自动下载，请换用电脑上的 Chrome / Edge / Firefox 再试。",
      next: "用「Saowen Wrapped」网页打开这个文件即可查看年度回顾。这个文件是原样备份，想用 Excel 看，请在回顾页面最后另存表格版。",
      // 五个书架都是空的，没有文件
      nothing: "五个书架里都没有读到记录，所以没有生成文件。如果你的书架不是空的，可能是网站改版了，这个工具需要更新。",
    },

    // ───────── 停下来的原因（左边的大写英文不要改） ─────────
    stopped: {
      // 点了「取消」
      CANCEL: "已取消，不会再读取任何页面。",
      // 一开始就没有登录
      LOGIN: "你还没有登录，或者登录已过期。请登录扫文小院后再点书签。",
      // 网站要求暂停
      LIMIT: "网站拒绝了请求，或者要求暂停访问，所以暂停。建议过几个小时再试一次，不要连续重试。",
      // 断网，或者网站没有回应
      RETRY: "网络不稳定，或者网站暂时没有回应，试了几次都没有成功。请过一会儿再试。",
      // 看不懂下一页的链接
      LINK: "翻页的链接和预期不同，没法确认后面还有没有内容。",
      // 下一页又回到了前面
      LOOP: "翻页时又回到了读过的内容。",
      // 页数太多
      MANY: "已经读了 {max} 页，超过了这个工具的上限。",
      // 看不懂页面，也用于其他情况
      PAGE: "页面和预期不同，可能是网站改版了。",
      // 点「继续」时，登录的已经是另一个账号
      ACCOUNT: "现在登录的是另一个账号，不能接着读。请换回原来的账号再点「继续」，或者关闭后重新导出。",
    },

    // ───────── 停下来以后，接在原因后面 ─────────
    unfinished: {
      // 读到一半登录过期时，代替上面的 LOGIN
      relogin: "登录已过期。请在新标签页里打开 {host} 重新登录，再回到这里点「继续」。",
      sofar: "导出没有全部完成。已经读到 {n} 条：{counts}。",
      // 有「继续」按钮时才出现
      goOn: "点「继续」会从停下的地方接着读取。关闭或刷新这个页面以后，只能重新开始了。",
      save: "可以先保存这一部分，但它不是完整的备份。",
      // 点了「保存不完整的记录」以后。最后一句：能继续时用 savedGoOn，不能继续时用 savedEnd
      saved: "已保存已读取的记录，文件名 {file}。",
      savedCounts: "{counts}。",
      savedGoOn: "它不是完整的备份，请继续读取，或者以后重新导出一次。",
      savedEnd: "它不是完整的备份，请以后重新导出一次。",
    },
  };

  /** Look up "group.key" and fill its {placeholders}. */
  function t(path, vars = {}) {
    const v = path.split(".").reduce((o, k) => (o === undefined ? o : o[k]), TEXT);
    if (v === undefined) throw new Error(`popup-text.js 里没有 ${path}`);
    return v.replace(/\{(\w+)\}/g, (all, k) => (k in vars ? String(vars[k]) : all));
  }

  const api = { TEXT, t };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SaowenPopup = api;
})(typeof window !== "undefined" ? window : globalThis);

/* Saowen Wrapped – exporter. Its words are in popup-text.js. Bundled with that and core.js into a bookmarklet by tools/build.mjs.
 * Runs inside the user's own logged-in saowen.net page and uses the session the browser already has there. It never reads the cookie,
 * writes nothing to the console or to browser storage, and sends nothing anywhere: it only asks saowen.net for pages.
 * It reads the logged-in user's own five lists and the full text of their own long comments,
 * one page at a time, 2–3 s apart, and downloads a CSV.
 * It never requests edit, delete, vote or follow links. */
(async function () {
  "use strict";
  const C = window.SaowenCore, { TEXT, t: say } = window.SaowenPopup;
  const ORDER = ["want", "ing", "have", "keep", "drop"];
  const TIMEOUT = 60000;       // one page may take this long
  const MAX_PAGES = 3000;      // far beyond any real shelf; reaching it stops the export with a warning, never quietly
  // The site answers on both addresses and does not redirect one to the other. It uses http; https is accepted in case that changes.
  if (!["saowen.net", "www.saowen.net"].includes(location.hostname) || !["http:", "https:"].includes(location.protocol)) {
    alert(say("ask.wrongSite"));
    return;
  }
  if (window.__saowenExportRunning) { alert(say("ask.running")); return; }
  const site = location.origin;

  // ---------- the panel ----------
  const old = document.getElementById("saowen-export");
  if (old && old.dataset.paused) { alert(say("ask.paused")); return; }
  if (old) old.remove();
  const box = document.createElement("div"), words = document.createElement("div"), bar = document.createElement("div");
  box.id = "saowen-export";
  box.style.cssText = "position:fixed;z-index:99999;left:12px;right:12px;bottom:12px;max-width:420px;margin:auto;" +
    "background:#fff;color:#222;border:1px solid #ccc;border-radius:10px;padding:14px 16px;font:15px/1.6 sans-serif;" +
    "box-shadow:0 4px 20px rgba(0,0,0,.2)";
  words.style.cssText = "white-space:pre-line";
  box.append(words, bar);
  document.body.appendChild(box);
  const show = (msg) => { words.textContent = msg; };
  const buttons = (...list) => bar.replaceChildren(...list.map(([label, act]) => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = label;
    b.style.cssText = "margin:10px 8px 0 0;padding:6px 14px;border:1px solid #04477c;border-radius:8px;background:#fff;color:#04477c;font:inherit;cursor:pointer";
    b.addEventListener("click", (e) => { if (!e || e.detail < 2) act(); });    // the second half of a double click must not press the button that takes its place
    return b;
  }));

  // ---------- stopping ----------
  // Every way of stopping is an Error with one of these codes; its words are what the user sees.
  const WHY = TEXT.stopped;
  // Worth going on from. The rest would only stop at the same place again, and a site that said no is not to be pressed.
  const PASSING = ["CANCEL", "LOGIN", "RETRY", "ACCOUNT"];
  const stop = (code) => Object.assign(new Error(code), { code });
  let halted = false, interrupt = () => {};       // `interrupt` ends whatever is being waited for: a pause, a retry or a request
  const halt = () => { halted = true; interrupt(); };
  const sleep = (ms) => new Promise((done, fail) => {
    const t = setTimeout(done, ms);
    interrupt = () => { clearTimeout(t); fail(stop("CANCEL")); };
  });

  // ---------- requests ----------
  let requests = 0;
  /** One GET of a page on this very origin. `ours` says which paths are allowed, both for the request and for where a redirect ends. */
  async function getOnce(url, ours) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), TIMEOUT);
    interrupt = () => ctl.abort();
    try {
      // same-origin: the browser itself refuses to follow a redirect to any other address
      const resp = await fetch(url, { method: "GET", mode: "same-origin", credentials: "same-origin", redirect: "follow", signal: ctl.signal });
      const end = new URL(resp.url);
      if (end.origin !== site) throw stop("LINK");
      if (resp.status === 401 || /^\/users\/login/i.test(end.pathname)) throw stop("LOGIN");
      if (resp.status === 403 || resp.status === 429 || (resp.status === 503 && resp.headers.get("Retry-After"))) throw stop("LIMIT");
      if (resp.status === 404 || resp.status === 410) throw stop("GONE");
      if (!resp.ok) throw stop(resp.status >= 500 || resp.status === 408 ? "RETRY" : "PAGE");
      if (!ours.test(end.pathname)) throw stop("LINK");
      return new DOMParser().parseFromString(await resp.text(), "text/html");   // an inert document: no scripts run, no images load
    } finally { clearTimeout(t); }
  }
  async function getPage(path, ours, waits = [30000, 60000, null]) {
    const url = new URL(path, site);
    if (url.href !== site + url.pathname || !ours.test(url.pathname)) throw stop("LINK");   // another origin, a query or an unknown path
    if (requests++) await sleep(2000 + Math.random() * 1000);   // be gentle with a small hobby site
    for (const wait of waits) {
      if (halted) throw stop("CANCEL");
      try { return await getOnce(url.href, ours); }
      catch (e) {
        if (halted) throw stop("CANCEL");
        const code = e.code in WHY || e.code === "GONE" ? e.code : "RETRY";       // fetch's own errors: no connection, or too slow
        if (wait === null || code !== "RETRY") throw stop(code);
        show(say("progress.retry", { seconds: wait / 1000 }));
        await sleep(wait);
      }
    }
  }

  // ---------- the five lists ----------
  // Kept in this page's memory only, so an export that stopped can go on from the page it stopped at until the tab is closed.
  const rows = [], read = {}, seen = new Map();   // read: list -> { n, done, sure, path, page }, the last two being what to read next; seen: novel_id -> its rows
  let me = null, doubled = 0, pages = 0, resumed = false;
  const alike = (a, b) => ["status", "title", "author", "rating_stars", "tags", "comment"].every((k) => a[k] === b[k]);

  /** The page after `page` of this list, or null at its end. A link that is there but is not that page stops the export. */
  function following(doc, next, list, page) {
    const number = (href) => {
      let u; try { u = new URL(href, site); } catch { return 0; }
      return u.href === site + u.pathname && list.test(u.pathname) ? +(u.pathname.match(/\/page:(\d+)/) || [0, 0])[1] : 0;
    };
    if (next === null) {
      // no next button, yet links to later pages: the button has changed and this is not the end
      if ([...doc.querySelectorAll("a[href]")].some((a) => number(a.getAttribute("href")) > page)) throw stop("LINK");
      return null;
    }
    const n = number(next);
    if (n !== page + 1) throw stop(n && n <= page ? "LOOP" : "LINK");
    return new URL(next, site).pathname;
  }

  async function readList(key) {
    const list = new RegExp(`^/users/(view/)?${me}/${key}(/page:\\d+)?/?$`, "i"), mine = new RegExp(`^/users/(view/)?${me}(/|$)`, "i");
    const state = read[key] = read[key] || { n: 0, done: false, sure: true, path: `/users/${me}/${key}`, page: 1 };
    while (state.path) {
      const { path, page } = state;
      if (++pages > MAX_PAGES) throw stop("MANY");
      show(say("progress.page", { list: C.STATUSES[key], page, n: rows.length }));
      const doc = await getPage(path, list), parsed = C.parseShelfPage(doc, key, C.shanghaiNow());
      if (!parsed.rows.length && doc.querySelector("input[type=password]")) throw stop("LOGIN");
      let fresh = 0;
      for (const r of parsed.rows) {
        const same = r.novel_id ? seen.get(r.novel_id) || [] : [];
        // the shelf moved while it was being read, so an entry already saved came round again; anything that differs is kept
        if (same.some((q) => alike(q, r))) { doubled++; continue; }
        if (r.novel_id) seen.set(r.novel_id, [...same, r]);
        rows.push(r); state.n++; fresh++;
      }
      if (page > 1 && !fresh) throw stop(parsed.rows.length ? "LOOP" : "PAGE");
      if (!parsed.rows.length) {
        if (parsed.next !== null) throw stop("PAGE");
        // Empty, or a page this tool no longer understands? Believe it only on the user's own page, with no trace of an entry.
        state.sure = !doc.querySelector("a.novellink, .ratestar, .timestamp") &&
          [...doc.querySelectorAll("a[href]")].some((a) => mine.test(a.getAttribute("href")));
      }
      state.path = following(doc, parsed.next, list, page); state.page++;
    }
    state.done = true;
  }

  /** Replace comments the lists cut short with their whole text. Whatever goes wrong here, the shortened text stays
   *  and the export still finishes: the lists are already in hand. */
  async function fillComments() {
    const long = rows.filter((r) => r.review), bare = (t) => t.replace(/（查看全文[^）]*）$/, "").replace(/[\s…]/g, "").length;
    let failed = 0;
    for (const [i, r] of long.entries()) {
      if (r.asked) continue;                                                    // before the export stopped and went on
      const minutes = Math.ceil(((long.length - i) * 3) / 60);
      show(say("progress.comments", { i: i + 1, n: long.length, minutes }));
      try {
        const full = C.parseReview(await getPage(r.review, C.REVIEW, [30000, null]));
        if (full && bare(full) >= bare(r.comment)) { r.comment = full; r.comment_cut_off = 0; }
        failed = 0; r.asked = true;
      } catch (e) {
        if (e.code !== "CANCEL") r.asked = true;
        if (e.code === "GONE") continue;                                        // this comment is gone; the others may be fine
        if (["CANCEL", "LOGIN", "LIMIT"].includes(e.code) || ++failed === 3) return;   // told to stop, or the site is struggling: leave it alone
      }
    }
  }

  // ---------- saving ----------
  function save(mark = "") {
    const now = C.shanghaiNow(), two = (n) => String(n).padStart(2, "0");
    const name = `saowen_${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}${mark}.csv`;
    const url = URL.createObjectURL(new Blob([C.toCSV(rows)], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return name;
  }
  const counts = () => ORDER.map((k) => `${C.STATUSES[k]} ${!read[k] ? say("counts.missing") : read[k].n + (read[k].done ? "" : say("counts.part"))}`).join("，");
  const CLOSE = [say("buttons.close"), () => box.remove()];
  const lines = (...list) => list.filter(Boolean).join("\n");

  function finish() {
    // The site answers 评论不存在 for the full text of a 想看 comment, so say that instead of leaving the reader to wonder.
    const cut = rows.filter((r) => r.comment_cut_off), want = cut.filter((r) => r.status === C.STATUSES.want).length, other = cut.length - want;
    const unsure = ORDER.filter((k) => !read[k].sure).map((k) => `「${C.STATUSES[k]}」`).join("");
    const twice = doubled + [...seen.values()].filter((q) => q.length > 1).length;
    if (!rows.length) { show(say("done.nothing")); return; }
    const file = save(unsure ? "_待核对" : "");
    show(lines((unsure ? say("done.unsure", { lists: unsure }) : say("done.title")) + say("done.total", { n: rows.length, file }), say("done.counts", { counts: counts() }),
      twice && say("done.twice", { n: twice }), resumed && say("done.resumed"), want && say("done.cutWant", { n: want }), other && say("done.cutOther", { n: other }),
      say("done.noFile"), say("done.next")));
  }
  function unfinished(code) {
    const on = me && PASSING.includes(code) ? [[say("buttons.goOn"), run]] : [];
    const why = on.length && code === "LOGIN" ? say("unfinished.relogin", { host: location.host }) : say(`stopped.${code in WHY ? code : "PAGE"}`, { max: MAX_PAGES });
    const how = on.length && say("unfinished.goOn");
    if (on.length) box.dataset.paused = "1";        // so that clicking the bookmark again does not throw this away
    buttons(...on, CLOSE);
    if (!rows.length) { show(lines(why, how)); return; }
    show(`${why}\n\n${lines(say("unfinished.sofar", { n: rows.length, counts: counts() }), how, say("unfinished.save"))}`);
    buttons(...on, [say("buttons.savePart"), () => {
      // the dashboard knows a partial file by this mark in its name
      show(lines(say("unfinished.saved", { file: save("_不完整") }), say("unfinished.savedCounts", { counts: counts() }), say(on.length ? "unfinished.savedGoOn" : "unfinished.savedEnd"), how, say("done.noFile")));
      buttons(...on, CLOSE);
    }], CLOSE);
  }

  /** Start the export, or go on with it: whatever has been read already is not asked for again. */
  async function run() {
    const again = me !== null;
    let skipped = false;
    window.__saowenExportRunning = true; halted = false; delete box.dataset.paused;
    try {
      buttons([say("buttons.cancel"), halt]);
      show(say("progress.account"));
      const user = C.ownUserId(await getPage("/users/", /^\//));   // whatever page this lands on, only the user's own link on it is used
      if (!user) throw stop("LOGIN");
      if (again && user !== me) throw stop("ACCOUNT");             // someone else logged in meanwhile: never mix two shelves
      if (!again && !confirm(say("ask.start"))) {
        box.remove(); return;
      }
      me = user;
      for (const key of ORDER) if (!read[key] || !read[key].done) { resumed = resumed || again; await readList(key); }
      if (rows.some((r) => r.review && !r.asked)) buttons([say("buttons.skip"), () => { skipped = true; halt(); }], [say("buttons.cancel"), halt]);
      await fillComments();
      if (halted && !skipped) throw stop("CANCEL");
      buttons(CLOSE);
      finish();
    } catch (e) {
      unfinished(e.code);
    } finally {
      window.__saowenExportRunning = false;
    }
  }
  await run();
})();

})();
