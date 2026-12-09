import { join } from "node:path";

interface ModelPath { id: string; revision: string; atlasPath: string }
interface Region { box: number[] }
type XmlText = string | { "#text": string };
interface XmlGroup { "@id"?: string; title?: XmlText; desc?: XmlText; g?: XmlGroup | XmlGroup[] }

// @types/bun 1.3 predates these built-in Bun 1.4 parsers. They run only in the parent-side import.
const parser = Bun as typeof Bun & {
  XML: { parse(text: string): { svg: XmlGroup & { "@viewBox": string } } };
  markdown: { html(text: string, options: { noHtmlBlocks: boolean; noHtmlSpans: boolean }): string };
};

function xmlText(value?: XmlText) {
  return (typeof value === "string" ? value : value?.["#text"])?.trim();
}

function indexGroups(group: XmlGroup, groups: Map<string, XmlGroup>) {
  if (group["@id"]) groups.set(group["@id"], group);
  for (const child of [group.g ?? []].flat()) indexGroups(child, groups);
}

function workedSection(report: string, id: string) {
  const figure = /^!\[(.+?)\]\((?:\.\/)?architecture-flow\.svg\)\s*$/m;
  const sections = report.split(/^## /m).slice(1).filter((section) => figure.test(section));
  if (sections.length !== 1) throw new Error(`${id}: expected one figure in an H2 architecture report section`);
  const section = sections[0]!;
  const end = section.indexOf("\n");
  const title = section.slice(0, end).trim();
  const alt = figure.exec(section)![1]!;
  const text = section.slice(end).replace(figure, "").trim();
  if (!title || !text) throw new Error(`${id}: missing worked walkthrough`);
  // Accept report prose, lists, and explicit HTTPS citations. Raw HTML is disabled. A new
  // content type must be handled deliberately before it becomes part of the portable preview.
  const allowed = new Set(["p", "strong", "em", "code", "ul", "ol", "li", "h3", "h4", "br", "a"]);
  const html = parser.markdown.html(text, { noHtmlBlocks: true, noHtmlSpans: true });
  const clean = new HTMLRewriter().on("*", {
    element(el) {
      if (!allowed.has(el.tagName)) throw new Error(`${id}: unsupported walkthrough element ${el.tagName}`);
      for (const [name, value] of el.attributes) {
        if (el.tagName === "a" && name === "href" && new URL(value).protocol === "https:") continue;
        if (el.tagName === "ol" && name === "start" && /^\d+$/.test(value)) continue;
        throw new Error(`${id}: unsupported ${el.tagName} attribute ${name}`);
      }
      if (el.tagName === "a") {
        el.setAttribute("target", "_blank");
        el.setAttribute("rel", "noreferrer");
      }
    },
  }).transform(html);
  return { title, alt, html: clean };
}

/** Import only the illustrated English report section and the corresponding diagram focus boxes. */
export async function architectureReadings(atlas: string, models: ModelPath[]) {
  const entries = await Promise.all(models.map(async (model) => {
    const dir = join(atlas, model.atlasPath);
    const [report, svg, guided] = await Promise.all([
      Bun.file(join(dir, "architecture.md")).text(),
      Bun.file(join(dir, "architecture-flow.svg")).text(),
      Bun.file(join(dir, "architecture-reading.json")).json(),
    ]);
    // The Academy reads data-fr translations. Bench uses the native English SVG labels.
    const englishSvg = svg.replace(/\s+data-fr=(?:"[^"]*"|'[^']*')/g, "");
    const root = parser.XML.parse(englishSvg).svg;
    const frame = root["@viewBox"].trim().split(/[ ,]+/).map(Number);
    if (frame.length !== 4 || !frame.every(Number.isFinite) || frame[2]! <= 0 || frame[3]! <= 0) {
      throw new Error(`${model.id}: invalid SVG viewBox`);
    }
    const groups = new Map<string, XmlGroup>();
    indexGroups(root, groups);
    const regions = (guided.diagram.regions as Region[]).map(({ box }, i) => {
      const group = groups.get(`region-${i + 1}`);
      const label = xmlText(group?.title);
      const description = xmlText(group?.desc);
      if (!label || !description) throw new Error(`${model.id}: region-${i + 1} needs one English title and description`);
      if (box.length !== 4 || !box.every((v) => Number.isFinite(v) && v >= 0)
          || !box[2] || !box[3] || box[0]! + box[2] > 100 || box[1]! + box[3] > 100) {
        throw new Error(`${model.id}: invalid diagram region ${i + 1}`);
      }
      return { label, description, box };
    });
    if (regions.length < 3) throw new Error(`${model.id}: incomplete diagram regions`);
    return [model.id, {
      revision: model.revision, ...workedSection(report, model.id), frame, regions,
      image: `data:image/svg+xml;base64,${Buffer.from(englishSvg).toString("base64")}`,
    }];
  }));
  return JSON.stringify(Object.fromEntries(entries), null, 1) + "\n";
}
