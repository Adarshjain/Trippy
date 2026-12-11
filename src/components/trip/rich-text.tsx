"use client";

import { Fragment, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { cn } from "cn";
import { isEmptyDoc } from "@/lib/rich";
import type { RichDoc, RichNode } from "@/lib/trip/types";

const Editor = dynamic(() => import("./rich-editor"), { ssr: false });

const PROSE =
  "text-sm leading-relaxed break-words [&_p]:min-h-[1.25em] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.85em]";

function renderNode(node: RichNode, key: number): ReactNode {
  const kids = () => (node.content ?? []).map(renderNode);
  switch (node.type) {
    case "text": {
      let el: ReactNode = node.text ?? "";
      for (const mark of node.marks ?? []) {
        if (mark.type === "bold") el = <strong>{el}</strong>;
        else if (mark.type === "italic") el = <em>{el}</em>;
        else if (mark.type === "strike") el = <s>{el}</s>;
        else if (mark.type === "underline") el = <u>{el}</u>;
        else if (mark.type === "code") el = <code>{el}</code>;
        else if (mark.type === "link") {
          const href = typeof mark.attrs?.href === "string" && /^(https?:|mailto:)/i.test(mark.attrs.href) ? mark.attrs.href : undefined;
          el = href ? (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow" onClick={(e) => e.stopPropagation()}>
              {el}
            </a>
          ) : (
            el
          );
        }
      }
      return <Fragment key={key}>{el}</Fragment>;
    }
    case "paragraph":
      return <p key={key}>{kids()}</p>;
    case "heading": {
      const level = Number(node.attrs?.level) || 2;
      const Tag = level === 1 ? "h1" : level === 2 ? "h2" : "h3";
      return <Tag key={key}>{kids()}</Tag>;
    }
    case "bulletList":
      return <ul key={key}>{kids()}</ul>;
    case "orderedList":
      return <ol key={key}>{kids()}</ol>;
    case "listItem":
      return <li key={key}>{kids()}</li>;
    case "blockquote":
      return <blockquote key={key}>{kids()}</blockquote>;
    case "codeBlock":
      return (
        <pre key={key} className="overflow-x-auto rounded-md bg-muted p-2 font-mono text-xs">
          {kids()}
        </pre>
      );
    case "hardBreak":
      return <br key={key} />;
    case "horizontalRule":
      return <hr key={key} className="my-2" />;
    default:
      return <Fragment key={key}>{kids()}</Fragment>;
  }
}

export function RichView({ doc, className }: { doc: RichDoc | null | undefined; className?: string }) {
  if (isEmptyDoc(doc)) return null;
  return <div className={cn(PROSE, className)}>{(doc!.content ?? []).map(renderNode)}</div>;
}

/**
 * A note that reads as plain formatted text until you tap it, then becomes an editor.
 * (One live editor at a time keeps long itineraries fast on phones.)
 */
export function RichText({
  doc,
  onChange,
  editable,
  placeholder,
  className,
}: {
  doc: RichDoc | null | undefined;
  onChange: (doc: RichDoc | null) => void;
  editable: boolean;
  placeholder: string;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const empty = isEmptyDoc(doc);
  if (!editable) return <RichView doc={doc} className={className} />;
  if (editing) {
    return <Editor doc={doc ?? null} onChange={onChange} onDone={() => setEditing(false)} placeholder={placeholder} className={cn(PROSE, className)} />;
  }
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={empty ? placeholder : "Edit note"}
      onClick={() => setEditing(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setEditing(true);
        }
      }}
      className={cn(
        "-mx-1.5 cursor-text rounded-md px-1.5 py-1 outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50",
        className,
      )}
    >
      {empty ? <p className="text-sm text-muted-foreground">{placeholder}</p> : <RichView doc={doc} />}
    </div>
  );
}
