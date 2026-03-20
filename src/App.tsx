import React, { useEffect, useState, useMemo, useRef } from 'react';
import { client, useConfig, useVariable } from '@sigmacomputing/plugin';
import ReactMarkdown from 'react-markdown';
import type { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import SimpleMDE from 'react-simplemde-editor';
import 'easymde/dist/easymde.min.css';
import { Button } from './components/ui/button';
import { 
  Settings as SettingsIcon, 
  Save, 
  X, 
  Columns2, 
  FileText, 
  Eye,
  PanelTopClose,
  PanelTopOpen
} from 'lucide-react';
import Settings, { DEFAULT_SETTINGS } from './Settings';
import Onboarding from './Onboarding';
import { 
  SigmaConfig, 
  PluginSettings, 
  ConfigParseError 
} from './types/sigma';
import './App.css';

// Configure the plugin editor panel
client.config.configureEditorPanel([
  { name: 'textControl', type: 'variable', label: 'Text Control (Markdown Source)' },
  { name: 'config', type: 'text', label: 'Settings Config (JSON)', defaultValue: "{}" },
  { name: 'mode', type: 'radio', label: 'Mode', values: ['preview', 'style', 'edit'], defaultValue: 'preview' }
]);

// Extract plain string from whatever useVariable returns
const extractMarkdownText = (text: any): string => {
  if (!text) return '';
  if (typeof text === 'string') return text;
  if (typeof text === 'object') {
    return String(text.defaultValue?.value ?? text.value ?? text.text ?? text.content ?? '');
  }
  return String(text);
};

const App: React.FC = (): React.JSX.Element => {
  const config: SigmaConfig = useConfig();
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [settings, setSettings] = useState<PluginSettings>(DEFAULT_SETTINGS);
  const [draftContent, setDraftContent] = useState<string>('');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [showToolbar, setShowToolbar] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<'null-type' | 'unknown' | null>(null);

  // Read variable directly — single render hop, no stale closure.
  // IMPORTANT: passing an empty string to useVariable causes Sigma to attempt
  // to bind to a null-type variable, which throws "Cannot change null-type
  // control value" the moment anything tries to write to it. We must pass a
  // valid, non-empty configId, so we fall back to a sentinel string that will
  // never match a real control and will simply return undefined safely.
  const [rawMarkdownText] = useVariable(config.textControl || '__unset__');

  // Derive markdownContent synchronously in the same render cycle
  const markdownContent = useMemo(
    () => extractMarkdownText(rawMarkdownText),
    [rawMarkdownText]
  );

  // Keep a ref for initial-load flash prevention (read-only, never used to suppress live updates)
  const initialCacheRef = useRef<string>('');
  const editorPaneRef = useRef<HTMLDivElement>(null);
  const cmRef = useRef<any>(null);
  const [editorHeight, setEditorHeight] = useState<number>(500);
  useEffect(() => {
    if (markdownContent) {
      initialCacheRef.current = markdownContent;
    }
  }, [markdownContent]);

  // Measure editor pane height and pass to CodeMirror
  useEffect(() => {
    const updateHeight = () => {
      if (editorPaneRef.current) {
        setEditorHeight(editorPaneRef.current.clientHeight);
      }
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    if (editorPaneRef.current) observer.observe(editorPaneRef.current);
    return () => observer.disconnect();
  }, [showToolbar, settings.editorViewMode]);

  // Sync draft when entering edit mode or when live content changes (and no unsaved edits)
  useEffect(() => {
    if (config.mode === 'edit' && !hasUnsavedChanges) {
      setDraftContent(markdownContent);
    }
  }, [config.mode, markdownContent, hasUnsavedChanges]);

  // Parse config JSON and load settings
  useEffect(() => {
    if (config.config?.trim()) {
      try {
        const parsedConfig = JSON.parse(config.config) as Partial<PluginSettings>;
        // editorViewMode is runtime-only — always reset to default on load
        const { editorViewMode: _, ...persistedConfig } = parsedConfig;
        const newSettings: PluginSettings = { ...DEFAULT_SETTINGS, ...persistedConfig };
        setSettings(newSettings);
      } catch (err) {
        const error: ConfigParseError = {
          message: 'Invalid config JSON',
          originalError: err
        };
        console.error('Config parse error:', error);
        setSettings(DEFAULT_SETTINGS);
      }
    } else {
      setSettings(DEFAULT_SETTINGS);
    }
  }, [config.config]);

  // Update body background based on transparency setting
  useEffect(() => {
    const body = document.body;
    const html = document.documentElement;
    
    if (settings.transparentBackground) {
      body.style.backgroundColor = 'transparent';
      html.style.backgroundColor = 'transparent';
      body.classList.add('transparent-mode');
    } else {
      body.style.backgroundColor = settings.backgroundColor;
      html.style.backgroundColor = settings.backgroundColor;
      body.classList.remove('transparent-mode');
    }

    return () => {
      body.classList.remove('transparent-mode');
    };
  }, [settings.transparentBackground, settings.backgroundColor]);

  const handleSettingsSave = (newSettings: PluginSettings): void => {
    setSettings(newSettings);
    setShowSettings(false);
  };

  const handleShowSettings = (): void => setShowSettings(true);
  const handleCloseSettings = (): void => setShowSettings(false);

  const handleToggleViewMode = (mode: 'split' | 'editor' | 'preview'): void => {
    setSettings((prev: PluginSettings) => ({ ...prev, editorViewMode: mode }));
  };

  const handleEditorChange = (value: string): void => {
    setDraftContent(value);
    setHasUnsavedChanges(true);
  };

  const handleSaveMarkdown = async (): Promise<void> => {
    if (!config.textControl) return;
    try {
      // Pass an empty string when draftContent is empty so Sigma can infer
      // the control type on first write. A null-type control has never received
      // a value and will reject setVariable until a typed value is provided.
      await client.config.setVariable(config.textControl, draftContent ?? '');
      setHasUnsavedChanges(false);
      setSaveError(null);
    } catch (error: any) {
      const isNullTypeError =
        typeof error?.message === 'string' &&
        error.message.includes('null-type');
      if (isNullTypeError) {
        setSaveError('null-type');
        console.warn(
          'Text control has no type yet. ' +
          'Set an initial value in the Sigma control directly, then try again.',
          error
        );
      } else {
        setSaveError('unknown');
        console.error('Error saving markdown:', error);
      }
    }
  };

  const handleCancelEdit = (): void => {
    setDraftContent(markdownContent);
    setHasUnsavedChanges(false);
  };

  // Capture CodeMirror instance from SimpleMDE
  const handleGetMDEInstance = (instance: any) => {
    cmRef.current = instance.codemirror;
  };

  // Formatting helpers that operate on the CM instance
  const insertFormatting = (wrap: string) => {
    const cm = cmRef.current;
    if (!cm) return;
    const selection = cm.getSelection();
    cm.replaceSelection(`${wrap}${selection}${wrap}`);
    cm.focus();
  };

  const insertLine = (prefix: string) => {
    const cm = cmRef.current;
    if (!cm) return;
    const selection = cm.getSelection();
    cm.replaceSelection(`${prefix}${selection}`);
    cm.focus();
  };

  const insertBlock = (text: string) => {
    const cm = cmRef.current;
    if (!cm) return;
    cm.replaceSelection(text);
    cm.focus();
  };

  const handleToggleToolbar = async (): Promise<void> => {
    const next = !showToolbar;
    if (!next && hasUnsavedChanges) {
      await handleSaveMarkdown();
    }
    if (!next) setSettings((s: PluginSettings) => ({ ...s, editorViewMode: 'preview' }));
    if (next) setSettings((s: PluginSettings) => ({ ...s, editorViewMode: 'split' }));
    setShowToolbar(next);
  };

  // SimpleMDE configuration
  const editorOptions = useMemo(() => ({
    autofocus: true,
    spellChecker: false,
    minHeight: '0px',
    maxHeight: `${editorHeight}px`,
    toolbar: false as any,
    status: false,
    sideBySideFullscreen: false,
    previewRender: () => '',
  }), [editorHeight]);

  // Get container classes based on content width setting
  const getContainerClasses = (): string => {
    let classes = '';
    
    switch (settings.contentWidth) {
      case 'full':   classes += 'w-full'; break;
      case 'wide':   classes += 'max-w-7xl'; break;
      case 'medium': classes += 'max-w-4xl'; break;
      case 'narrow': classes += 'max-w-2xl'; break;
      default:       classes += 'w-full';
    }
    
    switch (settings.contentAlignment) {
      case 'center': classes += ' mx-auto'; break;
      case 'right':  classes += ' ml-auto'; break;
      default: break;
    }
    
    return classes;
  };

  // Shared ReactMarkdown components config
  const markdownComponents = useMemo((): Components => ({
    ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li'].reduce((acc, tag) => {
      acc[tag] = ({ children, ...props }: { children?: React.ReactNode; [key: string]: any }) =>
        React.createElement(tag, {
          ...props,
          style: { color: settings.textColor, textAlign: settings.blockAlignment }
        }, children);
      return acc;
    }, {} as Record<string, React.ComponentType<any>>),
    blockquote: ({ children, ...props }: { children?: React.ReactNode; [key: string]: any }) => (
      <blockquote
        {...props}
        style={{
          color: settings.textColor,
          borderLeftColor: settings.textColor,
          textAlign: settings.blockAlignment
        }}
      >
        {children}
      </blockquote>
    ),
  }), [settings.textColor, settings.blockAlignment]);

  // Early return for missing text control - show onboarding
  if (!config.textControl) {
    return (
      <Onboarding 
        hasTextControl={false}
        onOpenSettings={handleShowSettings}
      />
    );
  }

  return (
    <div 
      className="min-h-screen relative overflow-hidden"
      style={{ 
        backgroundColor: settings.transparentBackground ? 'transparent' : (String(settings.backgroundColor) || 'white'),
        color: String(settings.textColor) || 'black'
      }}
    >
      {config.mode === 'style' && (
        <Button 
          className="absolute top-5 right-5 z-10 gap-2"
          onClick={handleShowSettings}
          size="sm"
        >
          <SettingsIcon className="h-4 w-4" />
          Settings
        </Button>
      )}
      
      {config.mode === 'edit' ? (
        /* Edit Mode - Split View */
        <div className="w-full h-screen flex flex-col">
          {/* Floating toggle button - always visible */}
          <div className="absolute top-1.5 right-2 z-20">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleToggleToolbar}
              className="h-6 w-6 p-0"
              title={showToolbar ? "Hide Toolbar" : "Show Toolbar"}
            >
              {showToolbar ? <PanelTopClose className="h-3 w-3" /> : <PanelTopOpen className="h-3 w-3" />}
            </Button>
          </div>

          {/* Action Bar */}
          {showToolbar && (
          <div className="flex flex-col border-b bg-background">
            {saveError && (
              <div className={`flex items-start gap-2 px-3 py-2 text-xs ${saveError === 'null-type' ? 'bg-amber-50 text-amber-800 border-b border-amber-200' : 'bg-red-50 text-red-800 border-b border-red-200'}`}>
                <span className="mt-0.5 shrink-0">{saveError === 'null-type' ? '⚠️' : '✕'}</span>
                <span>
                  {saveError === 'null-type' ? (
                    <>
                      <span className="font-semibold">Control not initialised.</span> The connected text control has no value yet and cannot be written to via the plugin. To fix this, type any value directly into the text control in Sigma first, then save again.
                    </>
                  ) : (
                    <>
                      <span className="font-semibold">Save failed.</span> An unexpected error occurred. Check the browser console for details.
                    </>
                  )}
                </span>
                <button
                  className="ml-auto shrink-0 opacity-60 hover:opacity-100"
                  onClick={() => setSaveError(null)}
                  title="Dismiss"
                >✕</button>
              </div>
            )}
            <div className="flex items-center justify-between pl-3 pr-10 py-1.5">
            {hasUnsavedChanges && (
              <span className="text-xs text-yellow-600">Unsaved changes</span>
            )}
            {!hasUnsavedChanges && <div></div>}
            <div className="flex items-center gap-2">
              {/* Formatting Buttons */}
              <div className="flex gap-0.5">
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0 font-bold text-xs" title="Bold" onClick={() => insertFormatting('**')}>B</Button>
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0 italic text-xs" title="Italic" onClick={() => insertFormatting('*')}>I</Button>
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-xs" title="Heading" onClick={() => insertLine('## ')}>H</Button>
              </div>
              <div className="h-4 w-px bg-border"></div>
              <div className="flex gap-0.5">
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-xs" title="Quote" onClick={() => insertLine('> ')}>&ldquo;</Button>
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-xs" title="Unordered List" onClick={() => insertLine('- ')}>•</Button>
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-xs" title="Ordered List" onClick={() => insertLine('1. ')}>1.</Button>
              </div>
              <div className="h-4 w-px bg-border"></div>
              <div className="flex gap-0.5">
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-xs" title="Link" onClick={() => insertBlock('[text](url)')}>🔗</Button>
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-xs" title="Code" onClick={() => insertBlock('```\n\n```')}>&lt;/&gt;</Button>
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-xs" title="Table" onClick={() => insertBlock('| Col 1 | Col 2 |\n| --- | --- |\n| | |')}>⊞</Button>
              </div>
              <div className="h-4 w-px bg-border"></div>
              {/* View Mode Toggle */}
              <div className="flex gap-0.5 border rounded p-0.5">
                <Button
                  variant={settings.editorViewMode === 'editor' ? 'default' : 'ghost'}
                  size="sm"
                  onClick={() => handleToggleViewMode('editor')}
                  className="h-6 w-6 p-0"
                  title="Editor Only"
                >
                  <FileText className="h-3 w-3" />
                </Button>
                <Button
                  variant={settings.editorViewMode === 'split' ? 'default' : 'ghost'}
                  size="sm"
                  onClick={() => handleToggleViewMode('split')}
                  className="h-6 w-6 p-0"
                  title="Split View"
                >
                  <Columns2 className="h-3 w-3" />
                </Button>
                <Button
                  variant={settings.editorViewMode === 'preview' ? 'default' : 'ghost'}
                  size="sm"
                  onClick={() => handleToggleViewMode('preview')}
                  className="h-6 w-6 p-0"
                  title="Preview Only"
                >
                  <Eye className="h-3 w-3" />
                </Button>
              </div>
              <div className="h-4 w-px bg-border"></div>
              <Button 
                variant="outline" 
                size="sm"
                onClick={handleCancelEdit}
                disabled={!hasUnsavedChanges}
                className="h-6 px-2 text-xs"
              >
                <X className="h-3 w-3 mr-1" />
                Cancel
              </Button>
              <Button 
                size="sm" 
                onClick={handleSaveMarkdown}
                disabled={!hasUnsavedChanges}
                className="h-6 px-2 text-xs"
              >
                <Save className="h-3 w-3 mr-1" />
                Save
              </Button>
            </div>
          </div>
          </div>
          )}

          {/* Split View */}
          <div className="flex-1 flex min-h-0 overflow-hidden">
            {/* Editor Pane */}
            {(settings.editorViewMode === 'editor' || settings.editorViewMode === 'split') && (
              <div ref={editorPaneRef} className={`${settings.editorViewMode === 'split' ? 'w-1/2 border-r' : 'w-full'} flex flex-col overflow-hidden${showToolbar ? '' : ' hide-toolbar'}`} style={{ paddingTop: '10px' }}>
                <SimpleMDE
                  value={draftContent}
                  onChange={handleEditorChange}
                  options={editorOptions}
                  getMdeInstance={handleGetMDEInstance}
                />
              </div>
            )}

            {/* Preview Pane */}
            {(settings.editorViewMode === 'preview' || settings.editorViewMode === 'split') && (
              <div className={`${settings.editorViewMode === 'split' ? 'w-1/2' : 'w-full'} overflow-auto p-5`}>
                <div className={getContainerClasses()}>
                  {draftContent ? (
                    <div 
                      className="prose prose-lg max-w-none markdown-content"
                      style={{ 
                        textAlign: settings.textAlignment,
                        fontFamily: settings.fontFamily,
                        fontSize: settings.fontSize ? `${settings.fontSize}px` : undefined
                      }}
                    >
                      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                        {draftContent}
                      </ReactMarkdown>
                    </div>
                  ) : (
                    <div className="text-center py-20">
                      <p className="text-muted-foreground">Start typing markdown to see preview...</p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* View Mode - Normal Preview */
        <div className="w-full h-screen p-5 box-border overflow-auto">
          <div className={getContainerClasses()}>
            {markdownContent ? (
              <div 
                className="prose prose-lg max-w-none markdown-content"
                style={{ 
                  textAlign: settings.textAlignment,
                  fontFamily: settings.fontFamily,
                  fontSize: settings.fontSize ? `${settings.fontSize}px` : undefined
                }}
              >
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                  {markdownContent}
                </ReactMarkdown>
              </div>
            ) : (
              <div className="text-center py-20">
                <h3 className="text-lg font-semibold mb-4">Markdown Display Plugin</h3>
                <p className="text-muted-foreground">
                  {config.textControl ? 
                    'The selected text control is empty or contains no markdown content.' :
                    'Please select a text control to display markdown content.'
                  }
                </p>
                <p className="text-sm text-muted-foreground mt-2">
                  {config.textControl ?
                    'Enter some markdown text in the connected control to see it rendered here.' :
                    'Use the configuration panel to connect a text control with markdown content.'
                  }
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      <Settings
        isOpen={showSettings}
        onClose={handleCloseSettings}
        currentSettings={settings}
        onSave={handleSettingsSave}
        client={client}
      />
    </div>
  );
};

export default App;