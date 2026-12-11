import type { RichDoc, RichNode } from "./trip/types";

/** Helpers for the rich-text format (TipTap/ProseMirror JSON). No editor code is loaded here. */

export function textToDoc(text: string): RichDoc | null {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (!lines.length) return null;
  return {
    type: "doc",
    content: lines.map((line) => (line ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" })),
  };
}

export function docToText(doc: RichDoc | null | undefined): string {
  if (!doc) return "";
  const out: string[] = [];
  const walk = (n: RichNode): string => {
    if (n.type === "text") return n.text ?? "";
    if (n.type === "hardBreak") return "\n";
    return (n.content ?? []).map(walk).join(n.type === "listItem" || n.type === "bulletList" || n.type === "orderedList" ? "\n" : "");
  };
  for (const n of doc.content ?? []) out.push(walk(n));
  return out.join("\n").trim();
}

export const isEmptyDoc = (doc: RichDoc | null | undefined) => !docToText(doc);

type DeltaOp = { insert?: unknown; attributes?: Record<string, unknown> };

function marksOf(attrs: Record<string, unknown> | undefined) {
  const marks: NonNullable<RichNode["marks"]> = [];
  if (!attrs) return marks;
  if (attrs.bold) marks.push({ type: "bold" });
  if (attrs.italic) marks.push({ type: "italic" });
  if (attrs.underline) marks.push({ type: "underline" });
  if (attrs.strike) marks.push({ type: "strike" });
  if (typeof attrs.link === "string" && /^https?:\/\//i.test(attrs.link)) {
    marks.push({ type: "link", attrs: { href: attrs.link } });
  }
  return marks;
}

/** Converts a Quill "Delta" (the format Wanderlog stores notes in) to our rich-text format. */
export function deltaToDoc(input: unknown): RichDoc | null {
  let delta = input;
  if (typeof delta === "string") {
    try {
      delta = JSON.parse(delta);
    } catch {
      return textToDoc(delta as string);
    }
  }
  const ops = (delta as { ops?: DeltaOp[] } | null)?.ops;
  if (!Array.isArray(ops)) return null;

  type Line = { inline: RichNode[]; attrs: Record<string, unknown> };
  const lines: Line[] = [];
  let inline: RichNode[] = [];
  for (const op of ops) {
    if (typeof op.insert !== "string") continue; // embeds (images etc.) are dropped
    const parts = op.insert.split("\n");
    parts.forEach((part, i) => {
      if (part) {
        const marks = marksOf(op.attributes);
        inline.push({ type: "text", text: part, ...(marks.length ? { marks } : null) });
      }
      if (i < parts.length - 1) {
        lines.push({ inline, attrs: op.insert === "\n" ? (op.attributes ?? {}) : {} });
        inline = [];
      }
    });
  }
  if (inline.length) lines.push({ inline, attrs: {} });
  while (lines.length && !lines[lines.length - 1].inline.length) lines.pop();
  if (!lines.length) return null;

  const content: RichNode[] = [];
  for (const line of lines) {
    const para: RichNode = { type: "paragraph", ...(line.inline.length ? { content: line.inline } : null) };
    const list = line.attrs.list;
    if (list === "bullet" || list === "ordered" || list === "checked" || list === "unchecked") {
      const type = list === "ordered" ? "orderedList" : "bulletList";
      const last = content[content.length - 1];
      const item: RichNode = { type: "listItem", content: [para] };
      if (last?.type === type) last.content!.push(item);
      else content.push({ type, content: [item] });
    } else if (typeof line.attrs.header === "number") {
      content.push({
        type: "heading",
        attrs: { level: Math.min(3, Math.max(1, line.attrs.header)) },
        ...(line.inline.length ? { content: line.inline } : null),
      });
    } else if (line.attrs.blockquote) {
      content.push({ type: "blockquote", content: [para] });
    } else {
      content.push(para);
    }
  }
  return { type: "doc", content };
}
