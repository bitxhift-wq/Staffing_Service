import React, { useEffect, useRef, useState } from 'react'

export function RichTextEditor({
  value,
  onChange,
  placeholder = 'Write formatted article or section content...'
}: {
  value: string
  onChange: (html: string) => void
  placeholder?: string
}) {
  const editorRef = useRef<HTMLDivElement | null>(null)
  const [sourceMode, setSourceMode] = useState(false)

  useEffect(() => {
    if (!sourceMode && editorRef.current && editorRef.current.innerHTML !== value) {
      editorRef.current.innerHTML = value || ''
    }
  }, [value, sourceMode])

  const exec = (cmd: string, arg?: string) => {
    editorRef.current?.focus()
    document.execCommand(cmd, false, arg)
    if (editorRef.current) {
      onChange(editorRef.current.innerHTML)
    }
  }

  const handleLink = () => {
    const url = window.prompt('Enter link URL (https://... or /path):', 'https://')
    if (!url) return
    exec('createLink', url.trim())
  }

  return (
    <div className="cms-rte">
      <div className="cms-rte-toolbar">
        {!sourceMode && (
          <>
            <button type="button" className="cms-rte-btn" onClick={() => exec('bold')} title="Bold">
              <strong>B</strong>
            </button>
            <button type="button" className="cms-rte-btn" onClick={() => exec('italic')} title="Italic">
              <em>I</em>
            </button>
            <button type="button" className="cms-rte-btn" onClick={() => exec('underline')} title="Underline">
              <u>U</u>
            </button>
            <button type="button" className="cms-rte-btn" onClick={() => exec('formatBlock', 'h2')}>
              H2
            </button>
            <button type="button" className="cms-rte-btn" onClick={() => exec('formatBlock', 'h3')}>
              H3
            </button>
            <button type="button" className="cms-rte-btn" onClick={() => exec('formatBlock', 'p')}>
              Paragraph
            </button>
            <button type="button" className="cms-rte-btn" onClick={() => exec('insertUnorderedList')}>
              • List
            </button>
            <button type="button" className="cms-rte-btn" onClick={() => exec('insertOrderedList')}>
              1. List
            </button>
            <button type="button" className="cms-rte-btn" onClick={() => exec('formatBlock', 'blockquote')}>
              Quote
            </button>
            <button type="button" className="cms-rte-btn" onClick={handleLink}>
              Link
            </button>
            <button type="button" className="cms-rte-btn" onClick={() => exec('removeFormat')}>
              Clear
            </button>
          </>
        )}
        <button
          type="button"
          className="cms-rte-btn"
          style={{ marginLeft: 'auto' }}
          onClick={() => setSourceMode((s) => !s)}
        >
          {sourceMode ? 'Visual Editor' : 'HTML Source'}
        </button>
      </div>

      {sourceMode ? (
        <textarea
          className="cms-textarea"
          style={{ border: 'none', borderRadius: 0, minHeight: 220, fontFamily: 'monospace', fontSize: 12.5 }}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
        />
      ) : (
        <div
          ref={editorRef}
          className="cms-rte-editable"
          contentEditable
          suppressContentEditableWarning
          onInput={(e) => onChange((e.currentTarget as HTMLDivElement).innerHTML)}
          data-placeholder={placeholder}
        />
      )}
    </div>
  )
}
