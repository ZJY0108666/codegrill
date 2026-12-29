'use client';

import { useEffect, useMemo, useRef } from 'react';
import type { SupportedLanguage } from '@codegrill/shared';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  HighlightStyle,
  bracketMatching,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language';
import { Compartment, EditorState, Prec } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { loadCodeMirrorLanguage, resolveEditorLanguage } from '../lib/code-editor-lang';

export interface CodeEditorProps {
  value: string;
  onChange: (next: string) => void;
  language?: SupportedLanguage;
  filePath?: string;
  placeholder?: string;
  resetKey?: string;
  minHeight?: string;
  maxHeight?: string;
  readOnly?: boolean;
  ariaLabel?: string;
  onSubmitShortcut?: () => void;
}

const quietHighlightStyle = HighlightStyle.define([
  {
    tag: [
      tags.keyword,
      tags.controlKeyword,
      tags.operatorKeyword,
      tags.definitionKeyword,
      tags.moduleKeyword,
    ],
    color: '#ff7b72',
  },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: '#a5d6ff' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: '#79c0ff' },
  { tag: [tags.typeName, tags.className, tags.namespace], color: '#ffa657' },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: '#d2a8ff',
  },
  { tag: [tags.propertyName], color: '#79c0ff' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: '#8b949e', fontStyle: 'italic' },
  { tag: [tags.variableName, tags.operator, tags.punctuation], color: '#f0f6fc' },
]);

function buildEditorTheme(minHeight: string, maxHeight: string) {
  return EditorView.theme(
    {
      '&': {
        backgroundColor: 'var(--bg-elevated)',
        color: '#f0f6fc',
        fontFamily: 'var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: '12px',
        lineHeight: '1.6',
      },
      '&.cm-focused': {
        outline: 'none',
      },
      '.cm-scroller': {
        overflow: 'auto',
        minHeight,
        maxHeight,
        fontFamily: 'inherit',
        lineHeight: 'inherit',
      },
      '.cm-content': {
        padding: '10px 0',
        caretColor: '#f4f4f5',
        minHeight,
      },
      '.cm-line': {
        padding: '0 12px',
      },
      '.cm-gutters': {
        backgroundColor: 'var(--bg-elevated)',
        color: '#52525b',
        borderRight: '1px solid rgba(255, 255, 255, 0.06)',
        userSelect: 'none',
      },
      '.cm-lineNumbers .cm-gutterElement': {
        minWidth: '34px',
        padding: '0 8px 0 6px',
        fontVariantNumeric: 'tabular-nums',
      },
      '.cm-activeLine': {
        backgroundColor: 'rgba(255, 255, 255, 0.03)',
      },
      '.cm-activeLineGutter': {
        backgroundColor: 'rgba(255, 255, 255, 0.03)',
        color: '#a1a1aa',
      },
      '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': {
        backgroundColor: 'rgba(96, 165, 250, 0.22)',
      },
      '&.cm-focused .cm-matchingBracket': {
        backgroundColor: 'rgba(96, 165, 250, 0.22)',
        outline: '1px solid rgba(96, 165, 250, 0.45)',
        borderRadius: '2px',
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: '#f4f4f5',
      },
      '.cm-placeholder': {
        color: '#71717a',
      },
    },
    { dark: true },
  );
}

export default function CodeEditorInner({
  value,
  onChange,
  language,
  filePath,
  placeholder = '',
  resetKey = 'default',
  minHeight = '160px',
  maxHeight = '320px',
  readOnly = false,
  ariaLabel = '代码编辑器',
  onSubmitShortcut,
}: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSubmitShortcutRef = useRef(onSubmitShortcut);
  const latestValueRef = useRef(value);
  const langCompartmentRef = useRef(new Compartment());
  const placeholderCompartmentRef = useRef(new Compartment());
  const readOnlyCompartmentRef = useRef(new Compartment());

  onChangeRef.current = onChange;
  onSubmitShortcutRef.current = onSubmitShortcut;
  latestValueRef.current = value;

  const resolvedLang = useMemo(
    () => resolveEditorLanguage(language, filePath),
    [language, filePath],
  );

  const themeExtension = useMemo(
    () => buildEditorTheme(minHeight, maxHeight),
    [minHeight, maxHeight],
  );

  useEffect(() => {
    const parent = hostRef.current;
    if (!parent) return;

    const langCompartment = langCompartmentRef.current;
    const placeholderCompartment = placeholderCompartmentRef.current;
    const readOnlyCompartment = readOnlyCompartmentRef.current;

    const state = EditorState.create({
      doc: latestValueRef.current,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        drawSelection(),
        dropCursor(),
        history(),
        indentUnit.of('  '),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        syntaxHighlighting(quietHighlightStyle),
        themeExtension,
        EditorView.contentAttributes.of({
          'aria-label': ariaLabel,
          spellcheck: 'false',
          autocapitalize: 'off',
          autocomplete: 'off',
          autocorrect: 'off',
        }),
        Prec.highest(
          keymap.of([
            {
              key: 'Mod-Enter',
              run: () => {
                if (onSubmitShortcutRef.current) {
                  onSubmitShortcutRef.current();
                  return true;
                }
                return false;
              },
            },
          ]),
        ),
        keymap.of([...closeBracketsKeymap, ...historyKeymap, ...defaultKeymap, indentWithTab]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
        langCompartment.of([]),
        placeholderCompartment.of(placeholder ? cmPlaceholder(placeholder) : []),
        readOnlyCompartment.of([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ]),
      ],
    });

    const view = new EditorView({ state, parent });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [resetKey, themeExtension, ariaLabel]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  useEffect(() => {
    let cancelled = false;
    void loadCodeMirrorLanguage(resolvedLang).then((ext) => {
      if (cancelled) return;
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: langCompartmentRef.current.reconfigure(ext ? [ext] : []),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [resolvedLang, resetKey]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: placeholderCompartmentRef.current.reconfigure(
        placeholder ? cmPlaceholder(placeholder) : [],
      ),
    });
  }, [placeholder]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompartmentRef.current.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  }, [readOnly]);

  return (
    <div
      ref={hostRef}
      className="w-full overflow-hidden rounded-b-lg bg-[var(--bg-elevated)] transition-colors duration-150"
    />
  );
}
