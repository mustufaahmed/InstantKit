import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run as runCore, minifyHTML } from './core.js';

const run = async (op, text, options) => (await runCore({ tool: 'html', op, text, options: options || {} })).text;

/* ------------------------------ Beautify ------------------------------ */

test('HTML beautify: indentation, embedded script/style, Unicode', async () => {
  const html = '<div><p>hi <b>x</b></p><script>var a=1;</script><style>a{b:c}</style></div>';
  assert.equal(await run('beautify', html, { indent: '2' }),
    '<div>\n  <p>hi <b>x</b></p>\n  <script>\n    var a = 1;\n  </script>\n  <style>\n    a {\n      b: c\n    }\n  </style>\n</div>');
  assert.equal(await run('beautify', '<ul><li>世界 👋</li></ul>', { indent: 'tab' }), '<ul>\n\t<li>世界 👋</li>\n</ul>');
  assert.equal(await run('beautify', '<p dir="rtl">مرحبا</p>', { indent: '2' }), '<p dir="rtl">مرحبا</p>');
});

test('HTML beautify: indent <head>/<body> option and empty input', async () => {
  const page = '<html><head><title>T</title></head><body><p>x</p></body></html>';
  assert.equal(await run('beautify', page, { indent: '2' }), '<html>\n\n<head>\n  <title>T</title>\n</head>\n\n<body>\n  <p>x</p>\n</body>\n\n</html>');
  assert.ok((await run('beautify', page, { indent: '2', indentInner: true })).includes('\n  <head>'));
  assert.equal(await run('beautify', '', {}), '');
});

test('HTML: run() minify honours removeComments; unknown operations fail', async () => {
  assert.equal(await run('minify', '<p>a</p> <!-- c -->', {}), '<p>a</p>');
  assert.equal(await run('minify', '<p>a</p><!-- c -->', { removeComments: false }), '<p>a</p><!-- c -->');
  assert.deepEqual(await runCore({ op: 'load' }), { loaded: true });
  await assert.rejects(runCore({ op: 'nope', text: 'x' }), /Unknown operation html:nope/);
});

/* ------------------------------- Minify ------------------------------- */

const PAGE = [
  '<!DOCTYPE html>',
  '<html>',
  ' <head>',
  '  <title>T</title>',
  ' </head>',
  ' <body>',
  '  <p>Hello   <b>big</b>   <i>world</i> !</p>',
  '  <!-- remove -->',
  '  <!--[if IE]><p>IE</p><![endif]-->',
  '  <pre>  keep',
  '   this  </pre>',
  '  <textarea>  a',
  ' b </textarea>',
  '  <script>  if (a < b && c > d) { x("</p>") }  </script>',
  '  <style> a  >  b { x : y } </style>',
  ' </body>',
  '</html>',
  '',
].join('\n');

test('HTML: removes comments, keeps conditional comments', () => {
  const out = minifyHTML(PAGE);
  assert.ok(!out.includes('remove'));
  assert.ok(out.includes('<!--[if IE]><p>IE</p><![endif]-->'));
  assert.equal(minifyHTML('a <!-- c --> b'), 'a b');
  assert.equal(minifyHTML('<p>a</p><!-- c -->', { removeComments: false }), '<p>a</p><!-- c -->');
});

test('HTML: keeps pre, textarea, script and style contents byte for byte', () => {
  const out = minifyHTML(PAGE);
  assert.ok(out.includes('<pre>  keep\n   this  </pre>'));
  assert.ok(out.includes('<textarea>  a\n b </textarea>'));
  assert.ok(out.includes('<script>  if (a < b && c > d) { x("</p>") }  </script>'));
  assert.ok(out.includes('<style> a  >  b { x : y } </style>'));
  assert.equal(minifyHTML('<SCRIPT>a  <b> </SCRIPT >  x'), '<SCRIPT>a  <b> </SCRIPT> x');
});

test('HTML: collapses whitespace to one space but never removes it between inline content', () => {
  assert.equal(minifyHTML('<p>Hello   <b>big</b>\n\n   <i>world</i> !</p>'), '<p>Hello <b>big</b> <i>world</i> !</p>');
  assert.equal(minifyHTML('<span>a</span>   <span>b</span>'), '<span>a</span> <span>b</span>');
  // &nbsp; and U+00A0 are not HTML whitespace.
  assert.equal(minifyHTML('a&nbsp;  \u00a0  b'), 'a&nbsp; \u00a0 b');
  // Whitespace between structural tags is dropped.
  assert.equal(
    minifyHTML(PAGE).slice(0, 52),
    '<!DOCTYPE html><html><head><title>T</title></head><b',
  );
});

test('HTML: attribute values stay intact, whitespace inside tags is collapsed', () => {
  assert.equal(
    minifyHTML('<a  href = "x  y"   title=\'a > b\'  >link</a>  <img src=x />'),
    '<a href="x  y" title=\'a > b\'>link</a> <img src=x />',
  );
  assert.equal(minifyHTML('<div\n   class="a"\n   data-x="1"\n>t</div>'), '<div class="a" data-x="1">t</div>');
  assert.equal(minifyHTML('<input value="  two  spaces  " >'), '<input value="  two  spaces  ">');
});

test('HTML: literal < in text, Unicode and malformed input pass through', () => {
  assert.equal(minifyHTML('1 < 2 and <b>bold</b>'), '1 < 2 and <b>bold</b>');
  assert.equal(minifyHTML('<p>  Grüße 世界 👋  </p>'), '<p> Grüße 世界 👋 </p>');
  assert.equal(minifyHTML('<p>  مرحبا  بالعالم </p>'), '<p> مرحبا بالعالم </p>');
  assert.equal(minifyHTML('<div class="unterminated'), '<div class="unterminated');
  assert.equal(minifyHTML('<p>unclosed <!-- comment'), '<p>unclosed');
  assert.equal(minifyHTML(''), '');
});

test('HTML: large input', () => {
  const html = '<div class="row">\n  <span>cell   one</span>\n  <span>cell two</span>\n</div>\n'.repeat(20000);
  const t0 = Date.now();
  const out = minifyHTML(html);
  assert.ok(Date.now() - t0 < 5000);
  assert.equal(out, '<div class="row"> <span>cell one</span> <span>cell two</span> </div> '.repeat(20000).trim());
});
