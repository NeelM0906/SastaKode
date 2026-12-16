'use strict';
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const esc = (s) =>
  String(s ?? '').replace(
    /[<>&"']/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c],
  );
const basename = (root) => root?.split('/').filter(Boolean).pop() || '/';
const logo =
  '<svg class="logo" viewBox="90 90 844 844" aria-hidden="true"><rect x="90" y="90" width="844" height="844" rx="190" fill="#1c1c1a"/><path d="M225 498 389 265 820 265 719 411 478 411 421 498Z M799 526 635 759 204 759 305 613 546 613 603 526Z" fill="#ff712d"/></svg>';
function icon(name, size = 16) {
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    (paths[name] || '') +
    '</svg>'
  );
}
for (const el of $$('[data-icon]')) {
  el.innerHTML = icon(el.dataset.icon);
  if (el.title) el.setAttribute('aria-label', el.title);
}
function btn(act, glyph, title, value = '', cls = '') {
  return (
    '<button data-act="' +
    act +
    '" class="' +
    cls +
    '" data-value="' +
    esc(value) +
    '" title="' +
    esc(title) +
    '" aria-label="' +
    esc(title) +
    '">' +
    icon(glyph) +
    '</button>'
  );
}
function row(act, glyph, label, value = '', end = '', cls = '') {
  return (
    '<button data-act="' +
    act +
    '" class="' +
    cls +
    '" data-value="' +
    esc(value) +
    '">' +
    (glyph ? icon(glyph) : '') +
    '<span class="cut">' +
    esc(label) +
    '</span>' +
    end +
    '</button>'
  );
}
function when(ms) {
  const age = Math.max(0, (Date.now() - ms) / 1000);
  if (age < 60) return 'now';
  if (age < 3600) return Math.floor(age / 60) + 'm';
  if (age < 86400) return Math.floor(age / 3600) + 'h';
  return Math.floor(age / 86400) + 'd';
}
function money(n) {
  return '$' + Number(n || 0).toFixed(n >= 1 ? 2 : 4);
}
function diffView(s) {
  return (
    '<pre class="diff">' +
    String(s)
      .split('\n')
      .map((line, i, lines) => {
        if (/^={20,}$/.test(line) && lines[i - 1]?.startsWith('Index: ')) return '';
        if (line.startsWith('Index: '))
          return '<span class="filetitle">' + esc(line.slice(7)) + '</span>';
        if (
          (line.startsWith('--- ') && lines[i - 2]?.startsWith('Index: ')) ||
          (line.startsWith('+++ ') && lines[i - 3]?.startsWith('Index: '))
        )
          return '';
        const cls = /^(@@|---|\+\+\+|diff |index |Index:|===)/.test(line)
          ? 'range'
          : line[0] === '+'
            ? 'add'
            : line[0] === '-'
              ? 'del'
              : '';
        return '<span class="' + cls + '">' + esc(line || ' ') + '</span>';
      })
      .join('') +
    '</pre>'
  );
}
// Render a small safe Markdown subset. All model-provided markup stays literal.
function inline(s) {
  return s
    .split(/(\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))/g)
    .map((token) => {
      if (/^\x60[^\x60]+\x60$/.test(token)) return '<code>' + esc(token.slice(1, -1)) + '</code>';
      if (/^\*\*[^*]+\*\*$/.test(token)) return '<strong>' + esc(token.slice(2, -2)) + '</strong>';
      return esc(token);
    })
    .join('');
}
function markdown(text) {
  return String(text)
    .split(/\x60\x60\x60/g)
    .map((s, i) => {
      if (i % 2) {
        const nl = s.indexOf('\n'),
          lang = nl < 0 ? '' : s.slice(0, nl).trim(),
          source = (nl < 0 ? s : s.slice(nl + 1)).replace(/\n$/, '');
        return (
          '<div class="snippet"><div>' +
          esc(lang || 'code') +
          btn('copyCode', 'copy', 'Copy code') +
          '</div><pre>' +
          esc(source) +
          '</pre></div>'
        );
      }
      return s
        .trim()
        .split(/\n\n+/)
        .map(
          (p) =>
            '<div class="para">' +
            p
              .split('\n')
              .map((line) => {
                if (/^#{1,6}\s/.test(line))
                  return '<strong class="heading">' + inline(line.replace(/^#+\s+/, '')) + '</strong>';
                if (/^\s*[-*]\s/.test(line))
                  return '<span class="li">' + inline(line.replace(/^\s*[-*]\s+/, '')) + '</span>';
                return inline(line);
              })
              .join('\n') +
            '</div>',
        )
        .join('');
    })
    .join('');
}

// A tiny, deterministic landscape drawn at 2x. No network assets or animation.
function landscape() {
  const canvas = $('#scene'),
    c = canvas.getContext('2d'),
    dark = document.documentElement.dataset.theme === 'dark';
  c.clearRect(0, 0, 600, 144);
  let seed = 23;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const palette = dark
    ? ['#ffb679', '#d9724b', '#924534', '#562d29', '#2e2021']
    : ['#ffdcc0', '#f3b088', '#d87649', '#934a36', '#452e2a'];
  const box = (x, y, w, h, col) => {
    c.fillStyle = col;
    c.fillRect(2 * Math.floor(x), 2 * Math.floor(y), w * 2, h * 2);
  };
  for (let h = -21; h <= 21; h++) {
    const w = Math.floor(Math.sqrt(21 * 21 - h * h));
    box(153 - w, 26 + h, 2 * w + 1, 1, h < 6 ? '#ff6925' : '#ff8b41');
  }
  for (const [x, y, w] of [
    [92, 11, 20],
    [101, 9, 6],
    [116, 21, 24],
    [180, 16, 27],
    [189, 14, 8],
    [202, 26, 16],
    [63, 24, 13],
    [168, 29, 16],
  ]) {
    box(x, y, w, 1, palette[0]);
    box(x + w * 0.45, y - 1, Math.floor(w * 0.3), 1, palette[0]);
  }
  function ridge(points, col, rough, trees = 0) {
    for (let i = 1; i < points.length; i++) {
      const [start, a] = points[i - 1],
        [end, b] = points[i];
      for (let x = start; x < end; x++) {
        const y = Math.round(a + ((b - a) * (x - start)) / (end - start) + rough * (random() - 0.5));
        box(x, y, 1, 72 - y, col);
        if (trees && random() < 0.26) pine(x, y, Math.floor(2 + random() * trees), col);
      }
    }
  }
  function pine(x, y, h, col) {
    box(x, y - h, 1, h, col);
    for (let i = 2; i < h * 0.91; i++) {
      const w = Math.round(i * 0.19 * (0.6 + (i % 4) * 0.15));
      box(x - w, y - h + i, 2 * w + 1, 1, col);
    }
  }
  ridge(
    [
      [28, 65],
      [64, 43],
      [83, 46],
      [111, 26],
      [127, 34],
      [140, 31],
      [163, 44],
      [188, 34],
      [198, 37],
      [214, 28],
      [268, 61],
    ],
    palette[0],
    2,
  );
  ridge(
    [
      [10, 65],
      [47, 51],
      [73, 34],
      [82, 39],
      [92, 37],
      [135, 54],
      [148, 49],
      [166, 52],
      [198, 41],
      [223, 49],
      [254, 41],
      [292, 68],
    ],
    palette[1],
    2,
  );
  ridge(
    [
      [0, 70],
      [42, 51],
      [52, 54],
      [70, 47],
      [123, 61],
      [149, 60],
      [173, 55],
      [186, 57],
      [231, 44],
      [242, 48],
      [257, 45],
      [297, 69],
    ],
    palette[2],
    2,
    4,
  );
  box(102, 61, 96, 11, dark ? '#4b3530' : '#ffe5cf');
  for (let i = 0; i < 60; i++)
    box(
      97 + random() * 99,
      61 + random() * 11,
      Math.floor(2 + random() * 11),
      1,
      random() < 0.5 ? palette[1] : '#ff873c',
    );
  ridge(
    [
      [0, 68],
      [22, 61],
      [42, 55],
      [65, 57],
      [82, 55],
      [110, 64],
      [144, 71],
    ],
    palette[3],
    2,
    8,
  );
  ridge(
    [
      [161, 72],
      [192, 65],
      [205, 59],
      [238, 52],
      [267, 60],
      [296, 67],
    ],
    palette[3],
    2,
    8,
  );
  ridge(
    [
      [0, 71],
      [38, 64],
      [52, 59],
      [80, 65],
      [120, 72],
    ],
    palette[4],
    1,
    9,
  );
  ridge(
    [
      [186, 72],
      [226, 63],
      [258, 55],
      [299, 71],
    ],
    palette[4],
    1,
    9,
  );
  for (const [x, y, h] of [
    [47, 66, 24],
    [53, 64, 17],
    [60, 64, 21],
    [76, 67, 15],
    [233, 63, 19],
    [241, 62, 26],
    [249, 60, 17],
    [258, 61, 23],
  ])
    pine(x, y, h, palette[4]);
  for (const [x, y] of [
    [119, 15],
    [127, 12],
    [123, 19],
  ]) {
    const ink = dark ? '#ffc690' : palette[4];
    box(x, y, 2, 1, ink);
    box(x + 2, y + 1, 1, 1, ink);
    box(x + 3, y, 2, 1, ink);
  }
}
