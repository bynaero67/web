import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  closeBrackets,
  closeBracketsKeymap,
} from '@codemirror/autocomplete';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo,
  toggleComment,
  undo,
} from '@codemirror/commands';
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  StreamLanguage,
  syntaxHighlighting,
  type StreamParser,
} from '@codemirror/language';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import { javascript, json, typescript } from '@codemirror/legacy-modes/mode/javascript';
import { html } from '@codemirror/legacy-modes/mode/xml';
import { css } from '@codemirror/legacy-modes/mode/css';
import { python } from '@codemirror/legacy-modes/mode/python';
import { clike, cpp, csharp, java } from '@codemirror/legacy-modes/mode/clike';
import { standardSQL } from '@codemirror/legacy-modes/mode/sql';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import {
  gotoLine,
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
} from '@codemirror/search';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import {
  Check,
  Code2,
  Copy,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Redo2,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  WrapText,
} from 'lucide-react';
import { cn } from '../../lib/designSystem';
import {
  PASTE_LANGUAGE_MAP,
  PASTE_MAX_BYTES,
  formatPasteBytes,
  type PasteLanguageId,
} from '../../lib/pastebin';

export interface PasteCodeEditorProps {
  mode: 'edit' | 'view';
  value: string;
  onChange?: (next: string) => void;
  language: PasteLanguageId;
  detectedLanguage?: PasteLanguageId | null;
  onUseDetectedLanguage?: (lang: PasteLanguageId) => void;
  onSave?: () => void;
  onCopy?: () => void;
  onClear?: () => void;
  placeholder?: string;
  heightClass?: string;
  maxBytes?: number;
  filename?: string;
  showClear?: boolean;
  compactToolbar?: boolean;
}

const PREFS_KEY = 'naero_pastebin_editor_prefs_v1';

interface EditorPrefs {
  fontSize: number;
  wordWrap: boolean;
  tabSize: 2 | 4;
}

function readPrefs(): EditorPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { fontSize: 13, wordWrap: false, tabSize: 2 };
    const parsed = JSON.parse(raw) as Partial<EditorPrefs>;
    return {
      fontSize:
        typeof parsed.fontSize === 'number' && parsed.fontSize >= 11 && parsed.fontSize <= 18
          ? parsed.fontSize
          : 13,
      wordWrap: Boolean(parsed.wordWrap),
      tabSize: parsed.tabSize === 4 ? 4 : 2,
    };
  } catch {
    return { fontSize: 13, wordWrap: false, tabSize: 2 };
  }
}

function writePrefs(prefs: EditorPrefs) {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

function makeWordSet(list: string): Record<string, true> {
  const out: Record<string, true> = {};
  for (const w of list.split(' ')) {
    if (w) out[w] = true;
  }
  return out;
}

const phpMode = clike({
  name: 'php',
  keywords: makeWordSet(
    'abstract and array as break callable case catch class clone const continue declare default die do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile eval exit extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use var while xor yield'
  ),
  builtin: makeWordSet('true false null TRUE FALSE NULL self parent'),
  blockKeywords: makeWordSet('catch class do else elseif finally for foreach function if interface match namespace switch trait try while'),
  atoms: makeWordSet('true false null'),
  multiLineStrings: true,
  hooks: {
    $: (stream: { eatWhile: (pattern: RegExp) => unknown }) => {
      stream.eatWhile(/[\w_]/);
      return 'variableName';
    },
  },
});

function getStreamParser(lang: PasteLanguageId): StreamParser<unknown> | null {
  switch (lang) {
    case 'lua':
    case 'luau':
      return lua as StreamParser<unknown>;
    case 'javascript':
      return javascript as StreamParser<unknown>;
    case 'typescript':
      return typescript as StreamParser<unknown>;
    case 'json':
      return json as StreamParser<unknown>;
    case 'html':
      return html as StreamParser<unknown>;
    case 'css':
      return css as StreamParser<unknown>;
    case 'python':
      return python as StreamParser<unknown>;
    case 'java':
      return java as StreamParser<unknown>;
    case 'cpp':
      return cpp as StreamParser<unknown>;
    case 'csharp':
      return csharp as StreamParser<unknown>;
    case 'php':
      return phpMode as StreamParser<unknown>;
    case 'sql':
      return standardSQL as StreamParser<unknown>;
    case 'bash':
      return shell as StreamParser<unknown>;
    case 'plaintext':
    default:
      return null;
  }
}

const naeroPasteHighlightStyle = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword, tags.definitionKeyword], color: '#E06C75' },
  { tag: [tags.string, tags.special(tags.string)], color: '#D8D8D5' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: '#687080', fontStyle: 'italic' },
  { tag: [tags.number, tags.float, tags.integer, tags.bool, tags.null, tags.atom], color: '#C6A67D' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: '#E6E9EF' },
  { tag: [tags.typeName, tags.className, tags.namespace], color: '#B8C0CC' },
  { tag: [tags.tagName], color: '#D86C79' },
  { tag: [tags.attributeName], color: '#A8ABB2' },
  { tag: [tags.variableName], color: '#F2F1ED' },
  { tag: [tags.propertyName], color: '#CFD6E2' },
  { tag: [tags.operator, tags.punctuation, tags.separator], color: '#92949A' },
  { tag: [tags.bracket, tags.squareBracket, tags.brace, tags.paren], color: '#B4BCC9' },
  { tag: [tags.invalid], color: '#B51F32' },
]);

function buildLanguageExtensions(language: PasteLanguageId, enabled: boolean): Extension[] {
  if (!enabled) return [];
  const parser = getStreamParser(language);
  if (!parser) {
    return [highlightSelectionMatches()];
  }
  return [
    foldGutter(),
    syntaxHighlighting(naeroPasteHighlightStyle),
    bracketMatching(),
    highlightSelectionMatches(),
    StreamLanguage.define(parser),
  ];
}

function buildTheme(fontSize: number) {
  return EditorView.theme(
    {
      '&': {
        height: '100%',
        backgroundColor: '#08090B',
        color: '#F2F1ED',
        fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        fontSize: `${fontSize}px`,
        fontVariantNumeric: 'tabular-nums',
      },
      '&.cm-focused': {
        outline: 'none',
      },
      '.cm-scroller': {
        fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        lineHeight: '1.65',
        overflow: 'auto',
        overscrollBehavior: 'contain',
      },
      '.cm-content': {
        padding: '14px 0',
        caretColor: '#F2F1ED',
      },
      '.cm-line': {
        padding: '0 16px',
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: '#F2F1ED',
        borderLeftWidth: '1.5px',
      },
      '.cm-selectionBackground, ::selection': {
        backgroundColor: 'rgba(181, 31, 50, 0.28) !important',
      },
      '&.cm-focused .cm-selectionBackground': {
        backgroundColor: 'rgba(181, 31, 50, 0.34) !important',
      },
      '.cm-selectionMatch': {
        backgroundColor: 'rgba(242, 241, 237, 0.1)',
      },
      '.cm-activeLine': {
        backgroundColor: 'rgba(242, 241, 237, 0.035)',
      },
      '.cm-gutters': {
        backgroundColor: '#0B0C0E',
        color: '#666A73',
        borderRight: '1px solid #24262B',
        userSelect: 'none',
      },
      '.cm-lineNumbers .cm-gutterElement': {
        minWidth: '48px',
        padding: '0 10px 0 12px',
        textAlign: 'right',
      },
      '.cm-foldGutter .cm-gutterElement': {
        width: '14px',
        padding: '0 2px',
        cursor: 'pointer',
        color: '#666A73',
      },
      '.cm-foldGutter .cm-gutterElement:hover': {
        color: '#F2F1ED',
      },
      '.cm-activeLineGutter': {
        backgroundColor: 'rgba(242, 241, 237, 0.06)',
        color: '#D8D8D5',
      },
      '.cm-placeholder': {
        color: '#666A73',
        fontStyle: 'normal',
      },
      '.cm-matchingBracket': {
        backgroundColor: 'rgba(242, 241, 237, 0.14)',
        outline: '1px solid rgba(242, 241, 237, 0.35)',
      },
      '.cm-searchMatch': {
        backgroundColor: 'rgba(181, 31, 50, 0.28)',
        outline: '1px solid rgba(181, 31, 50, 0.6)',
      },
      '.cm-searchMatch.cm-searchMatch-selected': {
        backgroundColor: 'rgba(181, 31, 50, 0.52)',
      },
      '.cm-panels': {
        backgroundColor: '#141518',
        color: '#F2F1ED',
        borderBottom: '1px solid #24262B',
        fontFamily: '"DM Sans", system-ui, sans-serif',
      },
      '.cm-search': {
        padding: '8px 12px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '6px',
        fontSize: '12px',
      },
      '.cm-search input.cm-textfield, .cm-panel input.cm-textfield': {
        backgroundColor: '#08090B',
        color: '#F2F1ED',
        border: '1px solid #383B42',
        borderRadius: '0px',
        padding: '4px 8px',
        fontSize: '12px',
        fontFamily: '"JetBrains Mono", monospace',
        outline: 'none',
      },
      '.cm-search input.cm-textfield:focus, .cm-panel input.cm-textfield:focus': {
        borderColor: '#B51F32',
      },
      '.cm-search button.cm-button, .cm-panel button.cm-button': {
        background: '#1B1D21',
        color: '#F2F1ED',
        border: '1px solid #383B42',
        borderRadius: '0px',
        padding: '4px 10px',
        fontSize: '11px',
        fontWeight: '500',
        cursor: 'pointer',
        backgroundImage: 'none',
      },
      '.cm-search button.cm-button:hover, .cm-panel button.cm-button:hover': {
        backgroundColor: '#24262B',
        borderColor: '#F2F1ED',
      },
      '.cm-search label': {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        fontSize: '11px',
        color: '#D8D8D5',
        cursor: 'pointer',
      },
      '.cm-search button[name="close"]': {
        position: 'static',
        color: '#92949A',
        fontSize: '16px',
        lineHeight: '1',
        padding: '2px 6px',
        marginLeft: 'auto',
      },
      '.cm-search button[name="close"]:hover': {
        color: '#F2F1ED',
      },
      '.cm-panel.cm-gotoLine': {
        padding: '8px 12px',
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        fontSize: '12px',
      },
      '.cm-scroller::-webkit-scrollbar': {
        width: '10px',
        height: '10px',
      },
      '.cm-scroller::-webkit-scrollbar-track': {
        background: '#08090B',
      },
      '.cm-scroller::-webkit-scrollbar-thumb': {
        background: '#24262B',
        border: '2px solid #08090B',
      },
      '.cm-scroller::-webkit-scrollbar-thumb:hover': {
        background: '#383B42',
      },
    },
    { dark: true }
  );
}

const HIGHLIGHT_SIZE_LIMIT = 900_000;

export function PasteCodeEditor({
  mode,
  value,
  onChange,
  language,
  detectedLanguage,
  onUseDetectedLanguage,
  onSave,
  onCopy,
  onClear,
  placeholder = 'Paste or write your code here...',
  heightClass = 'h-[480px]',
  maxBytes = PASTE_MAX_BYTES,
  filename,
  showClear = true,
  compactToolbar = false,
}: PasteCodeEditorProps) {
  const isReadOnly = mode === 'view';
  const [prefs, setPrefs] = useState<EditorPrefs>(() => readPrefs());
  const [copied, setCopied] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cursorInfo, setCursorInfo] = useState({ line: 1, col: 1, sel: 0, lines: 1 });

  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const lastEmittedRef = useRef<string>(value);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);

  const langCompartment = useRef(new Compartment());
  const wrapCompartment = useRef(new Compartment());
  const themeCompartment = useRef(new Compartment());
  const tabCompartment = useRef(new Compartment());
  const readOnlyCompartment = useRef(new Compartment());

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  useEffect(() => {
    writePrefs(prefs);
  }, [prefs]);

  const byteSize = useMemo(() => new Blob([value]).size, [value]);
  const langSpec = PASTE_LANGUAGE_MAP[language] ?? PASTE_LANGUAGE_MAP.plaintext;
  const overLimit = byteSize > maxBytes;
  const syntaxEnabled = byteSize <= HIGHLIGHT_SIZE_LIMIT;

  // Create editor once
  useEffect(() => {
    if (!hostRef.current) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        closeBrackets(),
        highlightActiveLine(),
        search({ top: true }),
        cmPlaceholder(placeholder),
        readOnlyCompartment.current.of([
          EditorState.readOnly.of(isReadOnly),
          EditorView.editable.of(!isReadOnly),
        ]),
        langCompartment.current.of(buildLanguageExtensions(language, syntaxEnabled)),
        wrapCompartment.current.of(prefs.wordWrap ? EditorView.lineWrapping : []),
        themeCompartment.current.of(buildTheme(prefs.fontSize)),
        tabCompartment.current.of([
          EditorState.tabSize.of(prefs.tabSize),
          indentUnit.of(' '.repeat(prefs.tabSize)),
        ]),
        keymap.of([
          {
            key: 'Mod-s',
            run: () => {
              if (!isReadOnly && onSaveRef.current) {
                onSaveRef.current();
                return true;
              }
              return false;
            },
          },
          {
            key: 'Mod-/',
            run: (v) => (isReadOnly ? false : toggleComment(v)),
          },
          {
            key: 'Mod-g',
            run: gotoLine,
          },
          {
            key: 'Alt-z',
            run: () => {
              setPrefs((p) => ({ ...p, wordWrap: !p.wordWrap }));
              return true;
            },
          },
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...(!isReadOnly ? [indentWithTab] : []),
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            const nextDoc = update.state.doc.toString();
            lastEmittedRef.current = nextDoc;
            onChangeRef.current?.(nextDoc);
          }
          if (update.selectionSet || update.docChanged) {
            const main = update.state.selection.main;
            const lineObj = update.state.doc.lineAt(main.head);
            setCursorInfo({
              line: lineObj.number,
              col: main.head - lineObj.from + 1,
              sel: Math.abs(main.to - main.from),
              lines: update.state.doc.lines,
            });
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    setCursorInfo({
      line: 1,
      col: 1,
      sel: 0,
      lines: view.state.doc.lines,
    });

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: langCompartment.current.reconfigure(buildLanguageExtensions(language, syntaxEnabled)),
    });
  }, [language, syntaxEnabled]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: wrapCompartment.current.reconfigure(prefs.wordWrap ? EditorView.lineWrapping : []),
    });
  }, [prefs.wordWrap]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartment.current.reconfigure(buildTheme(prefs.fontSize)),
    });
  }, [prefs.fontSize]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: tabCompartment.current.reconfigure([
        EditorState.tabSize.of(prefs.tabSize),
        indentUnit.of(' '.repeat(prefs.tabSize)),
      ]),
    });
  }, [prefs.tabSize]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompartment.current.reconfigure([
        EditorState.readOnly.of(isReadOnly),
        EditorView.editable.of(!isReadOnly),
      ]),
    });
  }, [isReadOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (value === lastEmittedRef.current) return;
    const current = view.state.doc.toString();
    if (value === current) {
      lastEmittedRef.current = value;
      return;
    }
    lastEmittedRef.current = value;
    const anchor = Math.min(view.state.selection.main.head, value.length);
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
      selection: { anchor },
    });
  }, [value]);

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F11') {
        e.preventDefault();
        setIsFullscreen(false);
      } else if (e.key === 'Escape') {
        const panelOpen = hostRef.current?.querySelector('.cm-panel');
        if (!panelOpen) {
          setIsFullscreen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      onCopy?.();
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // silent fallback
    }
  }, [value, onCopy]);

  const handleClear = useCallback(() => {
    if (isReadOnly) return;
    lastEmittedRef.current = '';
    const view = viewRef.current;
    if (view) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: '' },
        selection: { anchor: 0 },
      });
      view.focus();
    }
    onChange?.('');
    onClear?.();
  }, [isReadOnly, onChange, onClear]);

  const toolbarIconBtn =
    'inline-flex items-center justify-center h-7 w-7 rounded-none border border-transparent text-[#92949A] hover:text-[#F2F1ED] hover:bg-[#1B1D21] hover:border-[#383B42] transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32] disabled:opacity-40';

  const toolbarTextBtn =
    'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-none border border-transparent font-mono text-[10px] uppercase tracking-[0.12em] text-[#92949A] hover:text-[#F2F1ED] hover:bg-[#1B1D21] hover:border-[#383B42] transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B51F32]';

  return (
    <div
      className={cn(
        'flex flex-col bg-[#08090B] border border-[#24262B] overflow-hidden',
        isFullscreen ? 'fixed inset-0 z-[95] rounded-none border-0' : 'rounded-xl relative'
      )}
    >
      {/* Top Toolbar */}
      <div className="px-3 py-2 border-b border-[#24262B] bg-[#141518] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="inline-flex items-center gap-2 px-2.5 h-7 bg-[#0D0E10] border border-[#24262B] min-w-0">
            <Code2 className="w-3.5 h-3.5 text-[#B51F32] shrink-0" aria-hidden="true" />
            <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#F2F1ED] truncate max-w-[160px] sm:max-w-[240px]">
              {filename || `snippet.${langSpec.extension}`}
            </span>
          </div>
          <span className="inline-flex items-center h-7 px-2 bg-[#1B1D21] border border-[#24262B] font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#D8D8D5]">
            {langSpec.shortLabel}
          </span>
          {!isReadOnly &&
            detectedLanguage &&
            detectedLanguage !== language &&
            detectedLanguage !== 'plaintext' &&
            onUseDetectedLanguage && (
              <button
                type="button"
                onClick={() => onUseDetectedLanguage(detectedLanguage)}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-none border border-[#801C2B] bg-[#801C2B]/20 text-[#F2F1ED] hover:bg-[#B51F32] font-mono text-[9.5px] uppercase tracking-[0.12em] transition-colors cursor-pointer"
                title="Switch syntax highlighting to detected language"
              >
                <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Detected:</span>
                <span>{PASTE_LANGUAGE_MAP[detectedLanguage].label}</span>
              </button>
            )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {!isReadOnly && !compactToolbar && (
            <div className="hidden sm:flex items-center gap-0.5 pr-1 mr-1 border-r border-[#24262B]">
              <button
                type="button"
                onClick={() => viewRef.current && undo(viewRef.current)}
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
                className={toolbarIconBtn}
              >
                <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => viewRef.current && redo(viewRef.current)}
                title="Redo (Ctrl+Shift+Z)"
                aria-label="Redo"
                className={toolbarIconBtn}
              >
                <Redo2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => viewRef.current && openSearchPanel(viewRef.current)}
            title={isReadOnly ? 'Search code (Ctrl+F)' : 'Find & Replace (Ctrl+F)'}
            className={toolbarTextBtn}
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden md:inline">{isReadOnly ? 'Find' : 'Find & Replace'}</span>
          </button>

          <button
            type="button"
            onClick={() => setPrefs((p) => ({ ...p, wordWrap: !p.wordWrap }))}
            title="Toggle Word Wrap (Alt+Z)"
            className={cn(
              toolbarTextBtn,
              prefs.wordWrap && 'bg-[#1B1D21] border-[#383B42] text-[#F2F1ED]'
            )}
          >
            <WrapText className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">Wrap</span>
          </button>

          {!compactToolbar && (
            <div className="hidden sm:flex items-center border-l border-[#24262B] pl-1 ml-1">
              <button
                type="button"
                onClick={() => setPrefs((p) => ({ ...p, fontSize: Math.max(11, p.fontSize - 1) }))}
                title="Decrease font size"
                aria-label="Decrease font size"
                className={toolbarIconBtn}
              >
                <Minus className="w-3 h-3" aria-hidden="true" />
              </button>
              <span className="font-mono text-[10.5px] text-[#92949A] w-7 text-center tabular-nums">
                {prefs.fontSize}
              </span>
              <button
                type="button"
                onClick={() => setPrefs((p) => ({ ...p, fontSize: Math.min(18, p.fontSize + 1) }))}
                title="Increase font size"
                aria-label="Increase font size"
                className={toolbarIconBtn}
              >
                <Plus className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-0.5 border-l border-[#24262B] pl-1 ml-1">
            <button
              type="button"
              onClick={() => void handleCopy()}
              title="Copy entire code"
              aria-label="Copy entire code"
              className={toolbarIconBtn}
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[#F2F1ED]" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
            {!isReadOnly && showClear && (
              <button
                type="button"
                onClick={handleClear}
                disabled={!value.length}
                title="Clear editor"
                aria-label="Clear editor"
                className={cn(toolbarIconBtn, 'hover:border-[#801C2B] hover:text-[#F2F1ED]')}
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              title={isFullscreen ? 'Exit Fullscreen (Esc)' : 'Fullscreen (F11)'}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className={cn(
                toolbarIconBtn,
                isFullscreen && 'bg-[#1B1D21] border-[#383B42] text-[#F2F1ED]'
              )}
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* CodeMirror Surface */}
      <div className={cn('relative flex min-h-0 flex-1', isFullscreen ? 'h-full' : heightClass)}>
        <div ref={hostRef} className="flex-1 min-w-0 min-h-0 overflow-hidden" />
      </div>

      {/* Status Footer */}
      <div className="px-3 py-1.5 border-t border-[#24262B] bg-[#141518] flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[#92949A] tabular-nums shrink-0">
        <div className="flex items-center gap-3">
          <span className="uppercase tracking-[0.12em] text-[#D8D8D5]">
            {isReadOnly ? 'Read-Only' : 'Editor'}
          </span>
          {!syntaxEnabled && (
            <span className="text-[#92949A]">Large file · highlighting paused</span>
          )}
          <button
            type="button"
            onClick={() => viewRef.current && gotoLine(viewRef.current)}
            title="Go to Line (Ctrl+G)"
            className="hover:text-[#F2F1ED] transition-colors cursor-pointer"
          >
            Ln {cursorInfo.line}, Col {cursorInfo.col}
            {cursorInfo.sel > 0 ? ` (${cursorInfo.sel} sel)` : ''}
          </button>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline">{cursorInfo.lines} lines</span>
          <span className={cn(overLimit && 'text-[#B51F32] font-medium')}>
            {formatPasteBytes(byteSize)}
            {!isReadOnly ? ` / ${formatPasteBytes(maxBytes)}` : ''}
          </span>
          {!isReadOnly && (
            <button
              type="button"
              onClick={() => setPrefs((p) => ({ ...p, tabSize: p.tabSize === 2 ? 4 : 2 }))}
              title="Toggle tab indentation spaces"
              className="hover:text-[#F2F1ED] transition-colors cursor-pointer"
            >
              Tab: {prefs.tabSize}
            </button>
          )}
          <span className="hidden md:inline text-[#D8D8D5]">{langSpec.label}</span>
        </div>
      </div>
    </div>
  );
}
