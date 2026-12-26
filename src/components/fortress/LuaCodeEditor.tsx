import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  type CompletionContext,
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
} from '@codemirror/language';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import {
  gotoLine,
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
} from '@codemirror/search';
import { Compartment, EditorState } from '@codemirror/state';
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import {
  AlertTriangle,
  AlignLeft,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ListTree,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Redo2,
  Search,
  Undo2,
  Upload,
  WrapText,
  X,
} from 'lucide-react';
import { cn } from '../../lib/designSystem';
import {
  checkLuauSyntax,
  extractLuauSymbols,
  formatLuauCode,
  LUAU_COMPLETIONS,
} from '../../lib/luau-tooling';
import { Button } from '../ui/Button';

export interface LuaCodeEditorProps {
  value: string;
  onChange: (next: string) => void;
  dirty?: boolean;
  filename?: string;
  onCopySuccess?: () => void;
  onSave?: () => void;
  heightClass?: string;
  showOutlineDefault?: boolean;
  headerExtra?: React.ReactNode;
  maxBytes?: number;
}

const PREFS_KEY = 'naero_luau_ide_prefs_v1';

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

const LARGE_DOC_ANALYSIS_LIMIT = 350_000;
const LARGE_DOC_SYNTAX_LIMIT = 1_000_000;

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  const mb = bytes / (1024 * 1024);
  return Number.isInteger(mb) ? `${mb} MB` : `${mb.toFixed(2)} MB`;
}

function buildSyntaxExtensions(enabled: boolean) {
  if (!enabled) return [];
  return [
    foldGutter(),
    syntaxHighlighting(naeroHighlightStyle),
    bracketMatching(),
    highlightSelectionMatches(),
    StreamLanguage.define(lua),
  ];
}

// Strict uniform-weight monospace highlight palette so glyph widths never drift
const naeroHighlightStyle = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword, tags.definitionKeyword], color: '#A8ABB2' },
  { tag: [tags.string, tags.special(tags.string)], color: '#D8D8D5' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: '#687080' },
  { tag: [tags.number, tags.float, tags.integer, tags.bool, tags.null], color: '#92949A' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: '#D7E0EC' },
  { tag: [tags.standard(tags.variableName), tags.standard(tags.function(tags.variableName))], color: '#C8D3E3' },
  { tag: [tags.variableName], color: '#F0F2F5' },
  { tag: [tags.propertyName], color: '#CFD6E2' },
  { tag: [tags.operator, tags.punctuation, tags.separator], color: '#9AA2B1' },
  { tag: [tags.bracket, tags.squareBracket, tags.brace, tags.paren], color: '#B4BCC9' },
  { tag: [tags.invalid], color: '#B51F32' },
]);

function buildBaseTheme(fontSize: number) {
  return EditorView.theme(
    {
      '&': {
        height: '100%',
        backgroundColor: '#08090B',
        color: '#F0F2F5',
        fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        fontSize: `${fontSize}px`,
        fontVariantNumeric: 'tabular-nums',
      },
      '&.cm-focused': {
        outline: 'none',
      },
      '.cm-scroller': {
        fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        lineHeight: '1.6',
        overflow: 'auto',
        overscrollBehavior: 'contain',
      },
      '.cm-content': {
        padding: '12px 0',
        caretColor: '#F2F1ED',
      },
      '.cm-line': {
        padding: '0 14px',
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: '#F2F1ED',
        borderLeftWidth: '1.5px',
      },
      '.cm-selectionBackground, ::selection': {
        backgroundColor: 'rgba(181, 31, 50, 0.24) !important',
      },
      '&.cm-focused .cm-selectionBackground': {
        backgroundColor: 'rgba(181, 31, 50, 0.30) !important',
      },
      '.cm-selectionMatch': {
        backgroundColor: 'rgba(214, 173, 114, 0.16)',
        borderRadius: '2px',
      },
      '.cm-activeLine': {
        backgroundColor: 'rgba(163, 171, 184, 0.055)',
      },
      '.cm-gutters': {
        backgroundColor: '#08090B',
        color: '#666A73',
        borderRight: '1px solid #24262B',
        userSelect: 'none',
      },
      '.cm-lineNumbers .cm-gutterElement': {
        minWidth: '44px',
        padding: '0 8px 0 10px',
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
        backgroundColor: 'rgba(163, 171, 184, 0.09)',
        color: '#E5E7EB',
      },
      '.cm-matchingBracket': {
        backgroundColor: 'rgba(168, 171, 178, 0.18)',
        outline: '1px solid rgba(168, 171, 178, 0.45)',
        borderRadius: '2px',
      },
      '.cm-nonmatchingBracket': {
        backgroundColor: 'rgba(181, 31, 50, 0.2)',
        outline: '1px solid rgba(181, 31, 50, 0.55)',
      },
      '.cm-searchMatch': {
        backgroundColor: 'rgba(214, 173, 114, 0.25)',
        outline: '1px solid rgba(214, 173, 114, 0.4)',
      },
      '.cm-searchMatch.cm-searchMatch-selected': {
        backgroundColor: 'rgba(214, 173, 114, 0.48)',
      },
      // Styled native CodeMirror Find/Replace & Go to Line panels
      '.cm-panels': {
        backgroundColor: '#18191E',
        color: '#F2F1ED',
        borderBottom: '1px solid #24262B',
        borderTop: 'none',
        fontFamily: '"DM Sans", system-ui, sans-serif',
      },
      '.cm-panels.cm-panels-top': {
        borderBottom: '1px solid #24262B',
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
        border: '1px solid #24262B',
        borderRadius: '6px',
        padding: '4px 8px',
        fontSize: '12px',
        fontFamily: '"JetBrains Mono", monospace',
        outline: 'none',
      },
      '.cm-search input.cm-textfield:focus, .cm-panel input.cm-textfield:focus': {
        borderColor: '#666A73',
      },
      '.cm-search button.cm-button, .cm-panel button.cm-button': {
        background: '#141518',
        color: '#F2F1ED',
        border: '1px solid #24262B',
        borderRadius: '6px',
        padding: '4px 10px',
        fontSize: '11px',
        fontWeight: '500',
        cursor: 'pointer',
        backgroundImage: 'none',
      },
      '.cm-search button.cm-button:hover, .cm-panel button.cm-button:hover': {
        backgroundColor: '#24262B',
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
        color: '#666A73',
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
      // Autocomplete dropdown
      '.cm-tooltip': {
        backgroundColor: '#18191E',
        border: '1px solid #24262B',
        borderRadius: '8px',
        boxShadow: '0 12px 32px rgba(0, 0, 0, 0.5)',
        overflow: 'hidden',
      },
      '.cm-tooltip.cm-tooltip-autocomplete > ul': {
        fontFamily: '"JetBrains Mono", monospace',
        fontSize: '12px',
        maxHeight: '220px',
      },
      '.cm-tooltip-autocomplete > ul > li': {
        padding: '4px 10px',
        color: '#E5E7EB',
      },
      '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
        backgroundColor: '#24262B',
        color: '#FFFFFF',
      },
      '.cm-completionDetail': {
        color: '#666A73',
        fontSize: '11px',
        marginLeft: '8px',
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
        borderRadius: '999px',
        border: '2px solid #08090B',
      },
      '.cm-scroller::-webkit-scrollbar-thumb:hover': {
        background: '#383B42',
      },
      '.cm-scroller::-webkit-scrollbar-corner': {
        background: '#08090B',
      },
    },
    { dark: true }
  );
}

function luauAutocomplete(context: CompletionContext) {
  const word = context.matchBefore(/[A-Za-z_][A-Za-z0-9_.:]*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;

  // Also offer identifiers already present in the current document (capped for speed)
  const docText = context.state.doc.toString();
  const seen = new Set(LUAU_COMPLETIONS.map((c) => c.label));
  const localMatches: typeof LUAU_COMPLETIONS = [];
  if (docText.length <= 150_000) {
    const idRegex = /\b[A-Za-z_][A-Za-z0-9_]{2,32}\b/g;
    let m: RegExpExecArray | null;
    while ((m = idRegex.exec(docText)) !== null && localMatches.length < 40) {
      const id = m[0];
      if (!seen.has(id) && id.toLowerCase().startsWith(word.text.toLowerCase()) && id !== word.text) {
        seen.add(id);
        localMatches.push({ label: id, type: 'text', boost: -1 });
      }
    }
  }

  return {
    from: word.from,
    options: [...LUAU_COMPLETIONS, ...localMatches],
    validFor: /^[A-Za-z0-9_.:]*$/,
  };
}

export function LuaCodeEditor({
  value,
  onChange,
  dirty = false,
  filename = 'loader.luau',
  onCopySuccess,
  onSave,
  heightClass = 'h-[520px]',
  showOutlineDefault = false,
  headerExtra,
  maxBytes,
}: LuaCodeEditorProps) {
  const [prefs, setPrefs] = useState<EditorPrefs>(() => readPrefs());
  const [loadedFilename, setLoadedFilename] = useState(filename);
  const [copied, setCopied] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showOutline, setShowOutline] = useState(showOutlineDefault);
  const [showProblems, setShowProblems] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [notice, setNotice] = useState<{ type: 'error' | 'info'; message: string } | null>(null);
  const [largeFilePreview, setLargeFilePreview] = useState<{ filename: string; lines: string[] } | null>(null);
  const [cursorInfo, setCursorInfo] = useState({ line: 1, col: 1, sel: 0, lines: 1 });
  const [debouncedCode, setDebouncedCode] = useState(value);

  const editorHostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastEmittedRef = useRef<string>(value);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const prefsRef = useRef(prefs);

  // Compartments for zero-flicker live reconfiguration
  const wrapCompartment = useRef(new Compartment());
  const themeCompartment = useRef(new Compartment());
  const tabCompartment = useRef(new Compartment());
  const syntaxCompartment = useRef(new Compartment());
  const syntaxEnabledRef = useRef(value.length <= LARGE_DOC_SYNTAX_LIMIT);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  useEffect(() => {
    prefsRef.current = prefs;
    writePrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    setLoadedFilename(filename);
  }, [filename]);

  // Debounce syntax & outline analysis so typing in large files stays 60fps
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedCode(value), 220);
    return () => clearTimeout(timer);
  }, [value]);

  const diagnostics = useMemo(() => {
    if (debouncedCode.length > LARGE_DOC_ANALYSIS_LIMIT) {
      return { ok: true, issues: [], skipped: true };
    }
    const result = checkLuauSyntax(debouncedCode);
    return { ...result, skipped: false };
  }, [debouncedCode]);

  const outlineSkipped = debouncedCode.length > LARGE_DOC_ANALYSIS_LIMIT;
  const syntaxPaused = value.length > LARGE_DOC_SYNTAX_LIMIT;

  const symbols = useMemo(() => {
    if (!showOutline || outlineSkipped) return [];
    return extractLuauSymbols(debouncedCode);
  }, [debouncedCode, showOutline, outlineSkipped]);

  const byteSize = useMemo(() => new Blob([value]).size, [value]);
  const uploadLimit = maxBytes ?? 20 * 1024 * 1024;

  const jumpTo = useCallback((line: number, col = 1) => {
    const view = viewRef.current;
    if (!view) return;
    const clampedLine = Math.max(1, Math.min(line, view.state.doc.lines));
    const lineInfo = view.state.doc.line(clampedLine);
    const pos = Math.min(lineInfo.from + Math.max(0, col - 1), lineInfo.to);
    view.dispatch({
      selection: { anchor: pos },
      effects: EditorView.scrollIntoView(pos, { y: 'center' }),
    });
    view.focus();
  }, []);

  const handleFormat = useCallback(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (!current.trim()) return;
    if (current.length > 250_000) {
      setNotice({ type: 'info', message: 'Formatting skipped on files larger than 250 KB.' });
      return;
    }
    const formatted = formatLuauCode(current, prefsRef.current.tabSize);
    if (formatted !== current) {
      const prevCursor = Math.min(view.state.selection.main.head, formatted.length);
      lastEmittedRef.current = formatted;
      view.dispatch({
        changes: { from: 0, to: current.length, insert: formatted },
        selection: { anchor: prevCursor },
      });
      onChangeRef.current(formatted);
      setNotice({ type: 'info', message: `Formatted with ${prefsRef.current.tabSize}-space indentation.` });
    }
  }, []);

  // Create CodeMirror 6 instance once
  useEffect(() => {
    if (!editorHostRef.current) return;

    const initialPrefs = prefsRef.current;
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
        autocompletion({ override: [luauAutocomplete] }),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        search({ top: true }),
        syntaxCompartment.current.of(buildSyntaxExtensions(syntaxEnabledRef.current)),
        wrapCompartment.current.of(initialPrefs.wordWrap ? EditorView.lineWrapping : []),
        themeCompartment.current.of(buildBaseTheme(initialPrefs.fontSize)),
        tabCompartment.current.of([
          EditorState.tabSize.of(initialPrefs.tabSize),
          indentUnit.of(' '.repeat(initialPrefs.tabSize)),
        ]),
        keymap.of([
          {
            key: 'Mod-s',
            run: () => {
              if (onSaveRef.current) {
                onSaveRef.current();
                return true;
              }
              return false;
            },
          },
          {
            key: 'Mod-/',
            run: toggleComment,
          },
          {
            key: 'Mod-g',
            run: gotoLine,
          },
          {
            key: 'Alt-z',
            run: () => {
              setPrefs((prev) => ({ ...prev, wordWrap: !prev.wordWrap }));
              return true;
            },
          },
          {
            key: 'Alt-Shift-f',
            run: () => {
              handleFormat();
              return true;
            },
          },
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...completionKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            const nextDoc = update.state.doc.toString();
            lastEmittedRef.current = nextDoc;
            onChangeRef.current(nextDoc);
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

    const view = new EditorView({ state, parent: editorHostRef.current });
    viewRef.current = view;

    const firstLine = view.state.doc.lineAt(0);
    setCursorInfo({
      line: firstLine.number,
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

  // Reconfigure compartments smoothly when prefs change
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
      effects: themeCompartment.current.reconfigure(buildBaseTheme(prefs.fontSize)),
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

  // Sync external value changes without disrupting cursor during user typing
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const shouldEnableSyntax = value.length <= LARGE_DOC_SYNTAX_LIMIT;
    const syntaxChanged = shouldEnableSyntax !== syntaxEnabledRef.current;
    if (syntaxChanged) {
      syntaxEnabledRef.current = shouldEnableSyntax;
    }
    if (value === lastEmittedRef.current) {
      if (syntaxChanged) {
        view.dispatch({
          effects: syntaxCompartment.current.reconfigure(buildSyntaxExtensions(shouldEnableSyntax)),
        });
      }
      return;
    }
    const current = view.state.doc.toString();
    if (value === current) {
      lastEmittedRef.current = value;
      if (syntaxChanged) {
        view.dispatch({
          effects: syntaxCompartment.current.reconfigure(buildSyntaxExtensions(shouldEnableSyntax)),
        });
      }
      return;
    }
    lastEmittedRef.current = value;
    const nextAnchor = Math.min(view.state.selection.main.head, value.length);
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
      selection: { anchor: nextAnchor },
      effects: syntaxChanged
        ? syntaxCompartment.current.reconfigure(buildSyntaxExtensions(shouldEnableSyntax))
        : undefined,
    });
  }, [value]);

  // Fullscreen keyboard handling & scroll lock
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F11') {
        e.preventDefault();
        setIsFullscreen(false);
      } else if (e.key === 'Escape') {
        const panelOpen = editorHostRef.current?.querySelector('.cm-panel');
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

  // Auto-dismiss transient info notice
  useEffect(() => {
    if (!notice || notice.type !== 'info') return;
    const t = setTimeout(() => setNotice(null), 2800);
    return () => clearTimeout(t);
  }, [notice]);

  const loadFile = async (file: File) => {
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (!extension || !['lua', 'luau', 'txt'].includes(extension)) {
      setNotice({ type: 'error', message: 'Unsupported file type. Choose a .lua, .luau, or .txt file.' });
      return;
    }
    if (file.size > uploadLimit) {
      try {
        const previewText = await file.slice(0, 256 * 1024).text();
        setLargeFilePreview({ filename: file.name, lines: previewText.split(/\r?\n/).slice(0, 10) });
      } catch {
        setNotice({ type: 'error', message: 'This file is too large to upload and its preview could not be read.' });
      }
      return;
    }

    try {
      const content = await file.text();
      setLargeFilePreview(null);
      setNotice({
        type: 'info',
        message: `Loaded ${file.name} (${formatByteSize(file.size)})`,
      });
      onChange(content);
      setLoadedFilename(file.name);
    } catch {
      setNotice({ type: 'error', message: 'Could not read this file. Please try another file.' });
    }
  };

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await loadFile(file);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await loadFile(file);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      onCopySuccess?.();
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setNotice({ type: 'error', message: 'Could not access clipboard.' });
    }
  };

  const handleDownload = () => {
    const blob = new Blob([value], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = loadedFilename || 'loader.luau';
    a.click();
    URL.revokeObjectURL(url);
    setNotice({ type: 'info', message: `Downloaded ${loadedFilename || 'loader.luau'}` });
  };

  const issueCount = diagnostics.issues.length;

  return (
    <div
      onDragOver={(e) => {
        if (!Array.from(e.dataTransfer.types).includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        if (!isDraggingFile) setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDraggingFile(false);
        }
      }}
      onDrop={(e) => void handleDrop(e)}
      className={cn(
        'flex flex-col bg-[#08090B] border border-[#24262B] overflow-hidden',
        isFullscreen ? 'fixed inset-0 z-[90] rounded-none border-0' : 'rounded-2xl relative'
      )}
    >
      {/* IDE Top Toolbar */}
      <div className="px-3 py-2 border-b border-[#24262B] bg-[#18191E] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#08090B] border border-[#24262B] min-w-0">
            <Code2 className="w-3.5 h-3.5 text-[#A8ABB2] shrink-0" />
            <span className="font-mono text-xs text-[#F2F1ED] truncate max-w-[180px]">
              {loadedFilename}
            </span>
            {dirty && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#92949A] shrink-0"
                title="Unsaved changes"
                aria-label="Unsaved changes"
              />
            )}
          </div>

          <div className="hidden sm:flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => viewRef.current && undo(viewRef.current)}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              className="p-1.5 rounded-md text-[#D8D8D5] hover:text-white hover:bg-[#24262B]/60 transition-colors cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => viewRef.current && redo(viewRef.current)}
              title="Redo (Ctrl+Shift+Z)"
              aria-label="Redo"
              className="p-1.5 rounded-md text-[#D8D8D5] hover:text-white hover:bg-[#24262B]/60 transition-colors cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {headerExtra}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => {
              if (viewRef.current) {
                openSearchPanel(viewRef.current);
              }
            }}
            title="Find & Replace (Ctrl+F / Ctrl+H)"
            className="inline-flex items-center gap-1.5 h-7 px-2 rounded-md text-[11px] font-medium text-[#D8D8D5] hover:text-white hover:bg-[#24262B]/60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Find</span>
          </button>

          <button
            type="button"
            onClick={handleFormat}
            title="Format Luau (Alt+Shift+F)"
            className="inline-flex items-center gap-1.5 h-7 px-2 rounded-md text-[11px] font-medium text-[#D8D8D5] hover:text-white hover:bg-[#24262B]/60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <AlignLeft className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Format</span>
          </button>

          <button
            type="button"
            onClick={() => setPrefs((p) => ({ ...p, wordWrap: !p.wordWrap }))}
            title="Toggle Word Wrap (Alt+Z)"
            className={cn(
              'inline-flex items-center gap-1.5 h-7 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0',
              prefs.wordWrap
                ? 'bg-[#24262B] text-white'
                : 'text-[#D8D8D5] hover:text-white hover:bg-[#24262B]/60'
            )}
          >
            <WrapText className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Wrap</span>
          </button>

          <button
            type="button"
            onClick={() => setShowOutline((v) => !v)}
            title="Toggle Symbol Outline"
            className={cn(
              'inline-flex items-center gap-1.5 h-7 px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0',
              showOutline
                ? 'bg-[#24262B] text-white'
                : 'text-[#D8D8D5] hover:text-white hover:bg-[#24262B]/60'
            )}
          >
            <ListTree className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Outline</span>
          </button>

          <div className="hidden sm:flex items-center border-l border-[#24262B] pl-1 ml-1">
            <button
              type="button"
              onClick={() => setPrefs((p) => ({ ...p, fontSize: Math.max(11, p.fontSize - 1) }))}
              title="Decrease Font Size"
              aria-label="Decrease font size"
              className="p-1.5 rounded-md text-[#D8D8D5] hover:text-white hover:bg-[#24262B]/60 transition-colors cursor-pointer"
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="font-mono text-[11px] text-[#666A73] w-7 text-center tabular-nums">
              {prefs.fontSize}
            </span>
            <button
              type="button"
              onClick={() => setPrefs((p) => ({ ...p, fontSize: Math.min(18, p.fontSize + 1) }))}
              title="Increase Font Size"
              aria-label="Increase font size"
              className="p-1.5 rounded-md text-[#D8D8D5] hover:text-white hover:bg-[#24262B]/60 transition-colors cursor-pointer"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          <div className="flex items-center gap-1 border-l border-[#24262B] pl-1.5 ml-1">
            <input
              ref={fileInputRef}
              type="file"
              accept=".lua,.luau,.txt,text/plain"
              onChange={(event) => void handleFileUpload(event)}
              className="hidden"
              aria-label="Upload Lua, Luau, or text code file"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title={`Drag & drop or upload .lua / .luau / .txt (up to ${formatByteSize(uploadLimit)})`}
              aria-label="Upload file"
              className="p-1.5 rounded-md text-[#D8D8D5] hover:text-white hover:bg-[#24262B]/60 transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleDownload}
              title="Download file"
              aria-label="Download file"
              className="p-1.5 rounded-md text-[#D8D8D5] hover:text-white hover:bg-[#24262B]/60 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              title="Copy all code"
              aria-label="Copy code"
              className="p-1.5 rounded-md text-[#D8D8D5] hover:text-white hover:bg-[#24262B]/60 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#F2F1ED]" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              title={isFullscreen ? 'Exit Fullscreen (Esc)' : 'Fullscreen IDE (F11)'}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className={cn(
                'p-1.5 rounded-md transition-colors cursor-pointer',
                isFullscreen
                  ? 'bg-[#24262B] text-white'
                  : 'text-[#D8D8D5] hover:text-white hover:bg-[#24262B]/60'
              )}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Inline Notices */}
      {notice && (
        <div
          className={cn(
            'px-3.5 py-2 border-b text-xs flex items-center justify-between gap-2 shrink-0',
            notice.type === 'error'
              ? 'bg-[#B51F32]/12 border-[#B51F32]/30 text-[#B51F32]'
              : 'bg-[#A8ABB2]/10 border-[#A8ABB2]/25 text-[#C8D3E3]'
          )}
        >
          <span>{notice.message}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {largeFilePreview && (
        <div className="border-b border-[#92949A]/35 bg-[rgba(214,173,114,0.12)] px-4 py-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div>
              <p className="text-xs font-semibold text-[#92949A]">Large file preview only</p>
              <p className="text-[11px] text-[#D8D8D5]">
                {largeFilePreview.filename} is over the {formatByteSize(uploadLimit)} upload limit. Showing only the first 10 lines.
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => setLargeFilePreview(null)}>
              Dismiss
            </Button>
          </div>
          <pre className="max-h-40 overflow-auto rounded-lg border border-[#24262B] bg-[#08090B] p-3 text-[11px] leading-5 text-[#F2F1ED] whitespace-pre-wrap break-all">
            {largeFilePreview.lines
              .map((line, index) => `${String(index + 1).padStart(2, ' ')}  ${line}`)
              .join('\n')}
          </pre>
        </div>
      )}

      {/* Main IDE Workspace */}
      <div className={cn('relative flex min-h-0 flex-1', isFullscreen ? 'h-full' : heightClass)}>
        {/* Optional Symbol Outline Sidebar */}
        {showOutline && (
          <aside className="hidden sm:flex w-56 shrink-0 flex-col border-r border-[#24262B] bg-[#08090B]">
            <div className="px-3 py-2 border-b border-[#24262B] flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#D8D8D5]">Outline</span>
              <span className="font-mono text-[10px] text-[#666A73] tabular-nums">
                {symbols.length}
              </span>
            </div>
            <div className="flex-1 overflow-y-auto py-1">
              {outlineSkipped ? (
                <p className="px-3 py-4 text-[11px] text-[#666A73] leading-relaxed">
                  Symbol outline is paused on files larger than 350 KB.
                </p>
              ) : symbols.length === 0 ? (
                <p className="px-3 py-4 text-[11px] text-[#666A73] leading-relaxed">
                  No functions or section headers detected.
                </p>
              ) : (
                symbols.map((sym, idx) => (
                  <button
                    key={`${sym.line}-${sym.name}-${idx}`}
                    type="button"
                    onClick={() => jumpTo(sym.line)}
                    className="w-full px-3 py-1.5 text-left hover:bg-[#24262B]/50 transition-colors cursor-pointer flex items-center justify-between gap-2"
                  >
                    <span className="truncate text-[11px] font-mono text-[#E5E7EB]">
                      {sym.kind === 'section' ? `§ ${sym.name}` : sym.name}
                    </span>
                    <span className="font-mono text-[10px] text-[#666A73] tabular-nums shrink-0">
                      :{sym.line}
                    </span>
                  </button>
                ))
              )}
            </div>
          </aside>
        )}

        {/* CodeMirror 6 Canvas */}
        <div ref={editorHostRef} className="flex-1 min-w-0 min-h-0 overflow-hidden" />

        {/* Drag & Drop File Overlay */}
        {isDraggingFile && (
          <div className="absolute inset-0 z-30 bg-[#08090B]/90 backdrop-blur-sm border-2 border-dashed border-[#A8ABB2] flex flex-col items-center justify-center gap-2 pointer-events-none">
            <div className="w-11 h-11 rounded-xl bg-[#18191E] border border-[#A8ABB2]/40 flex items-center justify-center">
              <Upload className="w-5 h-5 text-[#A8ABB2]" />
            </div>
            <p className="text-sm font-medium text-white">Drop .lua, .luau, or .txt file to load</p>
            <p className="text-xs text-[#D8D8D5]">Up to {formatByteSize(uploadLimit)} per file</p>
          </div>
        )}
      </div>

      {/* Collapsible Problems / Syntax Diagnostics Drawer */}
      {showProblems && (
        <div className="border-t border-[#24262B] bg-[#08090B] max-h-40 overflow-y-auto shrink-0">
          <div className="px-3 py-1.5 border-b border-[#24262B]/80 flex items-center justify-between sticky top-0 bg-[#08090B]">
            <span className="text-[11px] font-medium text-[#D8D8D5]">
              Syntax Check ({issueCount} {issueCount === 1 ? 'issue' : 'issues'})
            </span>
            <button
              type="button"
              onClick={() => setShowProblems(false)}
              className="text-[#666A73] hover:text-white cursor-pointer"
              aria-label="Close syntax panel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {diagnostics.skipped ? (
            <p className="px-3 py-2.5 text-[11px] text-[#666A73]">
              Live syntax checking is paused on scripts larger than 350 KB.
            </p>
          ) : issueCount === 0 ? (
            <p className="px-3 py-2.5 text-[11px] text-[#F2F1ED]">
              All blocks, strings, comments, and brackets are balanced.
            </p>
          ) : (
            <div className="divide-y divide-[#24262B]/50">
              {diagnostics.issues.map((issue, idx) => (
                <button
                  key={`${issue.line}:${issue.col}:${idx}`}
                  type="button"
                  onClick={() => jumpTo(issue.line, issue.col)}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#24262B]/45 transition-colors flex items-center gap-2.5 text-[11px] cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-[#B51F32] shrink-0" />
                  <span className="text-[#F2F1ED] flex-1 truncate">{issue.message}</span>
                  <span className="font-mono text-[#666A73] tabular-nums shrink-0">
                    Ln {issue.line}, Col {issue.col}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* IDE Status Bar */}
      <div className="px-3 py-1.5 border-t border-[#24262B] bg-[#18191E] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#666A73] shrink-0">
        <button
          type="button"
          onClick={() => setShowProblems((v) => !v)}
          className={cn(
            'inline-flex items-center gap-1.5 hover:text-white transition-colors cursor-pointer whitespace-nowrap',
            issueCount > 0 ? 'text-[#B51F32]' : 'text-[#F2F1ED]'
          )}
        >
          {issueCount > 0 ? (
            <>
              <AlertTriangle className="w-3 h-3" />
              <span className="tabular-nums">
                {issueCount} {issueCount === 1 ? 'issue' : 'issues'}
              </span>
            </>
          ) : (
            <>
              <CheckCircle2 className="w-3 h-3" />
              <span>
                {syntaxPaused
                  ? 'Large file · raw mode'
                  : diagnostics.skipped
                    ? 'Large file'
                    : 'No syntax issues'}
              </span>
            </>
          )}
        </button>

        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
          <button
            type="button"
            onClick={() => viewRef.current && gotoLine(viewRef.current)}
            title="Go to Line (Ctrl+G)"
            className="hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            Ln {cursorInfo.line}, Col {cursorInfo.col}
            {cursorInfo.sel > 0 ? ` (${cursorInfo.sel} sel)` : ''}
          </button>
          <span className="hidden sm:inline whitespace-nowrap">{cursorInfo.lines} lines</span>
          <span
            className={cn(
              'hidden sm:inline whitespace-nowrap',
              maxBytes && byteSize > maxBytes
                ? 'text-[#B51F32]'
                : maxBytes && byteSize > maxBytes * 0.85
                  ? 'text-[#92949A]'
                  : undefined
            )}
          >
            {formatByteSize(byteSize)}
            {maxBytes ? ` / ${formatByteSize(maxBytes)}` : ''}
          </span>
          <button
            type="button"
            onClick={() => setPrefs((p) => ({ ...p, tabSize: p.tabSize === 2 ? 4 : 2 }))}
            title="Switch indent size"
            className="hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            Spaces: {prefs.tabSize}
          </button>
          <button
            type="button"
            onClick={() => setPrefs((p) => ({ ...p, wordWrap: !p.wordWrap }))}
            title="Toggle word wrap"
            className="hidden md:inline hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            {prefs.wordWrap ? 'Wrap: On' : 'Wrap: Off'}
          </button>
          <span className="hidden md:inline text-[#D8D8D5] whitespace-nowrap">Luau</span>
        </div>
      </div>
    </div>
  );
}
