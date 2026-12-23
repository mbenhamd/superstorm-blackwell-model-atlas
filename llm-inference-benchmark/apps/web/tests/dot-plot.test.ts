import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DotPlot } from "../src/client/components/ui/dot-plot.js";

describe("DotPlot accessibility", () => {
  test("keeps role=img on the graphic and exposes a labelled value list", () => {
    const html = renderToStaticMarkup(React.createElement(DotPlot, { data: [2, 5], labels: ["Mon", "Tue"] }));
    expect(html).toMatch(/^<div data-slot="dot-plot"[^>]*><div role="img" aria-label="Distribution across 2 points, peaking at Tue"/);
    const list = html.indexOf('<ul class="sr-only">');
    expect(list).toBeGreaterThan(html.indexOf('role="img"'));
    expect(html.slice(list)).toContain("<li>Mon: 2</li>");
    expect(html.slice(list)).toContain("<li>Tue: 5</li>");
  });

  test("names unlabelled points by position", () => {
    const html = renderToStaticMarkup(React.createElement(DotPlot, { data: [1] }));
    expect(html).toContain("<li>Point 1: 1</li>");
  });
});
