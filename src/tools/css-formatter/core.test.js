import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run as runCore, minifyCSS, tokenizeCSS } from './core.js';

const run = async (op, text, options) => (await runCore({ tool: 'css', op, text, options: options || {} })).text;

/* ------------------------------ Beautify ------------------------------ */

test('CSS beautify and minify round trip', async () => {
  const css = '.a>b,.c{color:red;margin:0 auto}@media (max-width:600px){.a{padding:8px}}';
  const pretty = await run('beautify', css, { indent: '2' });
  assert.equal(pretty, '.a>b,\n.c {\n  color: red;\n  margin: 0 auto\n}\n\n@media (max-width:600px) {\n  .a {\n    padding: 8px\n  }\n}');
  assert.equal(await run('minify', pretty), '.a>b,.c{color:red;margin:0 auto}@media (max-width:600px){.a{padding:8px}}');
});

test('CSS beautify: tabs, Unicode and empty input', async () => {
  assert.equal(await run('beautify', '.a{content:"→ 世界 👋 مرحبا"}', { indent: 'tab' }), '.a {\n\tcontent: "→ 世界 👋 مرحبا"\n}');
  assert.equal(await run('beautify', '', {}), '');
});

test('CSS: run() minify honours keepLicense; unknown operations fail', async () => {
  assert.equal(await run('minify', '/*! keep */ a{b:c}', {}), '/*! keep */a{b:c}');
  assert.equal(await run('minify', '/*! keep */ a{b:c}', { keepLicense: false }), 'a{b:c}');
  assert.deepEqual(await runCore({ op: 'load' }), { loaded: true });
  await assert.rejects(runCore({ op: 'nope', text: 'x' }), /Unknown operation css:nope/);
});

/* ------------------------------- Minify ------------------------------- */

test('CSS: collapses whitespace and drops it around { } : ; , > ~ + in selectors', () => {
  assert.equal(minifyCSS('a  >  b , c ~ d + e { color : red ; margin : 0 auto ; }'), 'a>b,c~d+e{color:red;margin:0 auto}');
  assert.equal(minifyCSS('\n\n  body {\n\tmargin: 0;\n\tpadding: 0;\n}\n\n'), 'body{margin:0;padding:0}');
});

test('CSS: keeps descendant combinators and `a :hover` distinct from `a:hover`', () => {
  assert.equal(minifyCSS('a :hover{x:y} a:hover{x:y}'), 'a :hover{x:y}a:hover{x:y}');
  assert.equal(minifyCSS('.nav   ul   li { x : y }'), '.nav ul li{x:y}');
  assert.equal(minifyCSS('.p{&:hover{x:y} & .q{z:w}}'), '.p{&:hover{x:y}& .q{z:w}}');
});

test('CSS: whitespace around + and - inside calc() is preserved', () => {
  assert.equal(minifyCSS('.w{width:calc( 100% - 2 * 10px );height:calc(1px + 2px)}'), '.w{width:calc(100% - 2 * 10px);height:calc(1px + 2px)}');
  assert.equal(minifyCSS('li:nth-child( 2n + 1 ) > a{x:y}'), 'li:nth-child(2n + 1)>a{x:y}');
  assert.equal(minifyCSS('a{margin:-1px +2px}'), 'a{margin:-1px +2px}');
  // Space before '(' after an ident is significant: `and (` must not become the function `and(`.
  assert.equal(minifyCSS('@media screen and (min-width:100px) { a { b : c ; } }'), '@media screen and (min-width:100px){a{b:c}}');
});

test('CSS: strings, url(...) and escapes are kept verbatim', () => {
  assert.equal(
    minifyCSS('a{background:url( "a b.png" ) no-repeat, url( x.png );content:"a  ;}  b"}'),
    'a{background:url("a b.png") no-repeat,url(x.png);content:"a  ;}  b"}',
  );
  assert.equal(minifyCSS("a{content:'/* not a comment */'}"), "a{content:'/* not a comment */'}");
  assert.equal(minifyCSS('a{background:url(data:image/png;base64,iVBOR//8=)}'), 'a{background:url(data:image/png;base64,iVBOR//8=)}');
  assert.equal(minifyCSS('.a\\ b { x : y }'), '.a\\ b{x:y}');
  assert.equal(minifyCSS('.a\\:hover { x : y }'), '.a\\:hover{x:y}');
});

test('CSS: comments removed, /*! licence comments kept (optionally removed)', () => {
  assert.equal(minifyCSS('/*! keep */ /* drop */ a{b:c}'), '/*! keep */a{b:c}');
  assert.equal(minifyCSS('a /*! keep */ b{c:d}'), 'a /*! keep */b{c:d}');
  assert.equal(minifyCSS('/*! keep */ a{b:c}', { keepLicense: false }), 'a{b:c}');
  // A removed comment must not glue tokens together.
  assert.equal(minifyCSS('a/**/b{x:1/**/.5}'), 'a b{x:1 .5}');
  assert.equal(minifyCSS('.a/**/.b{c:d}'), '.a.b{c:d}');
  assert.equal(minifyCSS('/* only a comment */'), '');
});

test('CSS: !important, last semicolon and empty declarations', () => {
  assert.equal(minifyCSS('.a{c:d !important ;}'), '.a{c:d!important}');
  assert.equal(minifyCSS('a{color:red;;}'), 'a{color:red}');
  assert.equal(minifyCSS('@import url(foo.css) screen;'), '@import url(foo.css) screen;');
  assert.equal(minifyCSS('.x{--foo:  bar  baz ;}'), '.x{--foo:bar baz}');
});

test('CSS: Unicode is preserved', () => {
  assert.equal(minifyCSS('.ü::before { content : "→ 世界 👋" ; }'), '.ü::before{content:"→ 世界 👋"}');
  assert.equal(minifyCSS('.ar::after { content : "مرحبا" }'), '.ar::after{content:"مرحبا"}');
});

test('CSS: empty input and tokenizer', () => {
  assert.equal(minifyCSS(''), '');
  assert.equal(minifyCSS('   \n '), '');
  assert.deepEqual(tokenizeCSS('a{b:"c d"}').map((t) => t.t), ['word', 'punct', 'word', 'punct', 'str', 'punct']);
});

test('CSS: large input is minified quickly and idempotently', () => {
  const rule = '.card > .title , .card ~ .x {\n  margin : 0 auto ;\n  width : calc( 100% - 10px ) ;\n  /* note */\n}\n';
  const css = rule.repeat(15000); // ~1.3 MB
  const t0 = Date.now();
  const min = minifyCSS(css);
  assert.ok(Date.now() - t0 < 5000);
  assert.equal(min, '.card>.title,.card~.x{margin:0 auto;width:calc(100% - 10px)}'.repeat(15000));
  assert.equal(minifyCSS(min), min);
});
