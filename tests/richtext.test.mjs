import test from "node:test";
import assert from "node:assert/strict";
import {
  ALLOWED_STYLES,
  ALLOWED_TAGS,
  DROPPED_TAGS,
  fontCss,
  isAllowedAttr,
  isBlankHtml,
  isSafeUrl,
  noteDir,
  NOTE_FONTS,
  NOTE_SIZES,
  sanitizeStyle,
  sizeCss,
} from "../src/lib/richtext.js";

test("attribute whitelist rejects every event handler and stray attribute", () => {
  assert.equal(isAllowedAttr("span", "style"), true);
  assert.equal(isAllowedAttr("span", "dir"), true);
  assert.equal(isAllowedAttr("a", "href"), true);
  assert.equal(isAllowedAttr("font", "face"), true);

  for (const attr of ["onerror", "onclick", "onload", "onmouseover", "ONERROR"]) {
    assert.equal(isAllowedAttr("span", attr), false, `${attr} must not pass`);
  }
  // A tag with no entry of its own only gets the globals.
  assert.equal(isAllowedAttr("span", "href"), false);
  assert.equal(isAllowedAttr("div", "class"), false);
  assert.equal(isAllowedAttr("div", "id"), false);
  assert.equal(isAllowedAttr("a", "ping"), false);
  assert.equal(isAllowedAttr("span", "srcdoc"), false);
});

test("style filter keeps formatting and drops anything that can fetch or evaluate", () => {
  assert.equal(
    sanitizeStyle("font-weight: bold; text-align: right"),
    "font-weight: bold; text-align: right",
  );
  assert.equal(sanitizeStyle("background-color: rgba(52, 211, 153, 0.3)"), "background-color: rgba(52, 211, 153, 0.3)");

  // Not on the property whitelist.
  assert.equal(sanitizeStyle("position: fixed; inset: 0"), "");
  assert.equal(sanitizeStyle("behavior: url(x.htc)"), "");
  assert.equal(sanitizeStyle("content: 'x'"), "");

  // On the whitelist, but with a value that reaches outside the document.
  assert.equal(sanitizeStyle("background-color: url(http://x/y.png)"), "");
  assert.equal(sanitizeStyle("color: expression(alert(1))"), "");
  assert.equal(sanitizeStyle("font-family: javascript:alert(1)"), "");
  assert.equal(sanitizeStyle("color: \\72 ed"), "");

  // `!important` would outrank the app's own styles.
  assert.equal(sanitizeStyle("color: red !important"), "color: red");

  // Mixed input keeps only the safe half.
  assert.equal(
    sanitizeStyle("font-style: italic; position: absolute; color: #34d399"),
    "font-style: italic; color: #34d399",
  );

  assert.equal(sanitizeStyle(""), "");
  assert.equal(sanitizeStyle(null), "");
  assert.equal(sanitizeStyle("nonsense"), "");
});

test("link filter rejects executable and local schemes", () => {
  assert.equal(isSafeUrl("https://react.dev"), true);
  assert.equal(isSafeUrl("http://localhost:3000"), true);
  assert.equal(isSafeUrl("mailto:someone@example.com"), true);
  assert.equal(isSafeUrl("#anchor"), true);
  assert.equal(isSafeUrl("/relative/path"), true);
  assert.equal(isSafeUrl("example.com/page"), true);

  assert.equal(isSafeUrl("javascript:alert(1)"), false);
  assert.equal(isSafeUrl("JavaScript:alert(1)"), false);
  // Browsers tolerate control characters inside the scheme; the filter must not.
  assert.equal(isSafeUrl("java\tscript:alert(1)"), false);
  assert.equal(isSafeUrl("java\nscript:alert(1)"), false);
  assert.equal(isSafeUrl(" javascript:alert(1)"), false);
  assert.equal(isSafeUrl("vbscript:msgbox(1)"), false);
  assert.equal(isSafeUrl("data:text/html;base64,PHNjcmlwdD4="), false);
  assert.equal(isSafeUrl("file:///etc/passwd"), false);
  assert.equal(isSafeUrl("blob:https://x/y"), false);
  assert.equal(isSafeUrl(""), false);
  assert.equal(isSafeUrl(null), false);
});

test("the tag policy covers the tags that carry a payload", () => {
  for (const tag of ["script", "iframe", "object", "embed", "style", "link", "svg", "img"]) {
    assert.equal(DROPPED_TAGS.has(tag), true, `${tag} must be dropped`);
    assert.equal(ALLOWED_TAGS.has(tag), false, `${tag} must not be allowed`);
  }
  for (const tag of ["b", "i", "u", "s", "ul", "ol", "li", "span", "p", "a", "blockquote"]) {
    assert.equal(ALLOWED_TAGS.has(tag), true, `${tag} is formatting and should survive`);
  }
  // No tag may be in both sets.
  for (const tag of DROPPED_TAGS) assert.equal(ALLOWED_TAGS.has(tag), false);
});

test("the styles the toolbar emits are all on the whitelist", () => {
  // Each entry is what execCommand writes with styleWithCSS enabled.
  for (const prop of [
    "font-weight",
    "font-style",
    "text-decoration",
    "text-decoration-line",
    "text-align",
    "background-color",
    "font-family",
    "font-size",
  ]) {
    assert.equal(ALLOWED_STYLES.has(prop), true, `${prop} is produced by the toolbar`);
  }
});

test("font and size keys fall back instead of throwing", () => {
  assert.equal(fontCss("mono"), NOTE_FONTS.find((f) => f.key === "mono").css);
  assert.equal(fontCss("nope"), NOTE_FONTS[0].css);
  assert.equal(fontCss(undefined), NOTE_FONTS[0].css);
  assert.equal(sizeCss("lg"), NOTE_SIZES.find((s) => s.key === "lg").css);
  assert.equal(sizeCss("nope"), NOTE_SIZES[1].css);
  assert.equal(noteDir("ltr"), "ltr");
  assert.equal(noteDir("rtl"), "rtl");
  assert.equal(noteDir(undefined), "rtl");
});

test("blank detection sees through empty markup", () => {
  assert.equal(isBlankHtml(""), true);
  assert.equal(isBlankHtml(undefined), true);
  assert.equal(isBlankHtml("<div><br></div>"), true);
  assert.equal(isBlankHtml("<p>&nbsp;</p>"), true);
  assert.equal(isBlankHtml("<p>‌</p>"), true);
  assert.equal(isBlankHtml("<div><span style='color: red'>  </span></div>"), true);
  assert.equal(isBlankHtml("<p>سلام</p>"), false);
  assert.equal(isBlankHtml("<ul><li>یک</li></ul>"), false);
});
