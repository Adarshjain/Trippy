"use client";

import { useEffect, useRef } from "react";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Italic, List, ListOrdered } from "lucide-react";
import { cn } from "cn";
import { Toggle } from "@/components/ui/toggle";
import { useLatest } from "@/lib/client/hooks";
import { isEmptyDoc } from "@/lib/rich";
import type { RichDoc } from "@/lib/trip/types";

export default function RichEditor({
  doc,
  onChange,
  onDone,
  placeholder,
  className,
}: {
  doc: RichDoc | null;
  onChange: (doc: RichDoc | null) => void;
  onDone: () => void;
  placeholder: string;
  className?: string;
}) {
  const wrapper = useRef<HTMLDivElement>(null);
  const changeRef = useLatest(onChange);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dirty = useRef(false);

  const editor = useEditor({
    immediatelyRender: false,
    autofocus: "end",
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: "noopener noreferrer nofollow" } } }),
      Placeholder.configure({ placeholder }),
    ],
    content: doc ?? undefined,
    editorProps: {
      attributes: { class: "outline-none min-h-[1.5rem]", "aria-label": placeholder },
    },
    onUpdate: ({ editor: e }) => {
      dirty.current = true;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => save(e.getJSON() as RichDoc), 600);
    },
  });

  function save(json: RichDoc) {
    if (!dirty.current) return;
    dirty.current = false;
    changeRef.current(isEmptyDoc(json) ? null : json);
  }

  // Save anything pending when the editor goes away.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (editor && dirty.current) save(editor.getJSON() as RichDoc);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor],
  );

  const finish = () => {
    clearTimeout(timer.current);
    if (editor) save(editor.getJSON() as RichDoc);
    onDone();
  };

  const tools = editor
    ? ([
        { label: "Bold", icon: Bold, on: editor.isActive("bold"), run: () => editor.chain().focus().toggleBold().run() },
        { label: "Italic", icon: Italic, on: editor.isActive("italic"), run: () => editor.chain().focus().toggleItalic().run() },
        { label: "Bulleted list", icon: List, on: editor.isActive("bulletList"), run: () => editor.chain().focus().toggleBulletList().run() },
        { label: "Numbered list", icon: ListOrdered, on: editor.isActive("orderedList"), run: () => editor.chain().focus().toggleOrderedList().run() },
      ] as const)
    : [];

  return (
    <div
      ref={wrapper}
      className="-mx-1.5 rounded-md bg-muted/40 px-1.5 py-1 ring-1 ring-border focus-within:ring-2 focus-within:ring-ring/50"
      onBlur={(e) => {
        // Leave edit mode only when focus moves outside the editor and its toolbar.
        if (!wrapper.current?.contains(e.relatedTarget as Node | null)) finish();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          finish();
        }
        // Undo/redo inside a note belongs to the note, not the whole trip.
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") e.stopPropagation();
      }}
    >
      <EditorContent editor={editor} className={cn("[&_.is-editor-empty:first-child::before]:pointer-events-none [&_.is-editor-empty:first-child::before]:float-left [&_.is-editor-empty:first-child::before]:h-0 [&_.is-editor-empty:first-child::before]:text-muted-foreground [&_.is-editor-empty:first-child::before]:content-[attr(data-placeholder)]", className)} />
      <div className="mt-1 flex items-center gap-0.5 border-t pt-1" role="toolbar" aria-label="Formatting">
        {tools.map((t) => (
          <Toggle
            key={t.label}
            size="sm"
            pressed={t.on}
            aria-label={t.label}
            // Keep the text selection when a toolbar button is pressed.
            onMouseDown={(e) => e.preventDefault()}
            onPressedChange={t.run}
          >
            <t.icon />
          </Toggle>
        ))}
      </div>
    </div>
  );
}
