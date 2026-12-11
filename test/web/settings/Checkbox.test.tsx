// The drawn checkbox (Checkbox.tsx), rendered to plain markup: the real input is still there for the keyboard and
// screen readers, hidden right before the box it drives, and the box has a check mark only when the input is on.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Checkbox } from "../../../web/src/settings/Checkbox";

const render = (checked: boolean) => renderToStaticMarkup(
  <Checkbox checked={checked} onChange={() => {}}>
    Open the Debug panel
  </Checkbox>,
);

test("the label wraps a hidden checkbox and, right after it, the drawn box", () => {
  for (const on of [true, false]) {
    const html = render(on);
    expect(html.startsWith("<label ")).toBe(true);
    expect(html.endsWith("Open the Debug panel</label>")).toBe(true);
    // the box is the input's next sibling, which is what the peer focus ring needs
    expect(html).toMatch(/<input [^>]*type="checkbox"[^>]*\/><span aria-hidden="true" class="/);
    expect(html).toMatch(/<input [^>]*class="peer sr-only"/);
    expect(html).not.toMatch(/<input [^>]*accent-/);
  }
});

test("on: the look's fill, its ink for the check mark, the focus ring", () => {
  const html = render(true);
  expect(html).toMatch(/<input[^>]*checked=""/);
  expect(html).toMatch(/<span aria-hidden="true" class="[^"]*border-ginger-fill bg-ginger-fill text-ginger-ink"/);
  expect(html).toMatch(/<span [^>]*><svg[^>]*lucide-check/);
  expect(html).toContain("peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ginger-fill");
});

test("off: a quiet border, no fill, no check mark", () => {
  const html = render(false);
  expect(html).not.toMatch(/<input[^>]*checked=""/);
  expect(html).toMatch(/<span aria-hidden="true" class="[^"]*border-faint"/);
  expect(html).not.toMatch(/bg-ginger-fill/);
  expect(html).not.toContain("<svg");
});
