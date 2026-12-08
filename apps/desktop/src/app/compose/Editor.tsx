import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor, type Editor as TipTap } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect } from "react";

/**
 * Rich text basics: bold, italic, underline, strike, links, lists and quotes, with the usual
 * shortcuts (⌘B, ⌘I, ⌘U, ⌘⇧7/8). The plain-text alternative is the editor's text.
 */
export function Editor({
  initialHtml,
  placeholder,
  autofocus = true,
  onChange,
  onReady,
  className,
}: {
  initialHtml: string;
  placeholder?: string;
  autofocus?: boolean;
  onChange: (html: string, text: string) => void;
  onReady?: (editor: TipTap) => void;
  className?: string;
}) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        codeBlock: false,
        horizontalRule: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
      }),
      Placeholder.configure({ placeholder: placeholder ?? "" }),
    ],
    content: initialHtml,
    autofocus: autofocus ? "end" : false,
    editorProps: {
      attributes: {
        "aria-label": "Message",
        class:
          "min-h-full text-body tracking-[-0.011em] text-ink-2 outline-none select-text [&_p]:mb-3 [&_p:last-child]:mb-0 [&_a]:text-accent [&_a]:underline [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:mb-3 [&_ol]:list-decimal [&_ol]:pl-5 [&_blockquote]:border-l-2 [&_blockquote]:border-line-strong [&_blockquote]:pl-3 [&_blockquote]:text-ink-soft",
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getHTML(), editor.getText({ blockSeparator: "\n\n" })),
  });
  useEffect(() => {
    if (editor) onReady?.(editor);
  }, [editor, onReady]);
  return <EditorContent editor={editor} className={className} />;
}
