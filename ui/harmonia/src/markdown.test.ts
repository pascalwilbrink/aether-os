import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Markdown } from "./markdown.js";

const render = (text: string) =>
  renderToStaticMarkup(createElement(Markdown, null, text));

describe("Markdown", () => {
  it("renders headings under the page's own, lists and tables", () => {
    const html = render("# Title\n\n- one\n\n| a | b |\n|---|---|\n| 1 | 2 |");
    expect(html).toMatch(/<h2[^>]*>Title<\/h2>/);
    expect(html).toMatch(/<li>one<\/li>/);
    expect(html).toMatch(/<td[^>]*>2<\/td>/);
  });

  it("never renders HTML, scripts in links, or remote images", () => {
    const html = render(
      '<script>x()</script> <img src="https://e.test/a.png">\n\n[go](javascript:x()) ![logo](https://e.test/b.png)',
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("logo");
  });
});
