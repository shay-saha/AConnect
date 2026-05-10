"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { ArrowLeft, Book, ChevronRight, Menu, X, Search } from "lucide-react";

const EMOJI_AND_SYMBOL_REGEX = /[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;
const ZERO_WIDTH_CHAR_REGEX = /[\u200B-\u200D\uFE0E\uFE0F]/g;
const REPLACEMENT_CHAR_REGEX = /\uFFFD/g;

/**
 * Remove unsupported symbols and invisible characters before rendering
 * markdown-derived text in the docs UI.
 */
function sanitizeDisplayText(text) {
  return text
    .replace(REPLACEMENT_CHAR_REGEX, "")
    .replace(ZERO_WIDTH_CHAR_REGEX, "")
    .replace(EMOJI_AND_SYMBOL_REGEX, "");
}

/**
 * Parse a limited subset of markdown into structured render data for
 * headings, paragraphs, code blocks, lists, tables, and blockquotes.
 */
function parseMarkdown(markdown) {
  const lines = markdown.split('\n');
  const result = [];
  let inCodeBlock = false;
  let codeContent = '';
  let codeLanguage = '';
  let inTable = false;
  let tableRows = [];
  let currentList = [];
  let listType = null;

  /**
   * Apply inline markdown styling for emphasis, code, and links.
   */
  const processInlineStyles = (text) => {
    text = sanitizeDisplayText(text);
    text = text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/\*(.+?)\*/g, '<em>$1</em>');
    text = text.replace(/`([^`]+)`/g, '<code class="bg-slate-800 text-emerald-400 px-1.5 py-0.5 rounded text-sm font-mono">$1</code>');
    text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" class="text-[#5eb3f8] hover:underline">$1</a>');
    return text;
  };

  /**
   * Flush the current list buffer into the parsed output.
   */
  const flushList = () => {
    if (currentList.length > 0) {
      const Tag = listType === 'ol' ? 'ol' : 'ul';
      const className = listType === 'ol' 
        ? 'list-decimal list-inside space-y-1 text-slate-300 ml-4'
        : 'list-disc list-inside space-y-1 text-slate-300 ml-4';
      result.push({
        type: 'list',
        tag: Tag,
        className,
        items: [...currentList]
      });
      currentList = [];
      listType = null;
    }
  };

  /**
   * Flush any buffered markdown table rows into the parsed output.
   */
  const flushTable = () => {
    if (tableRows.length > 0) {
      result.push({ type: 'table', rows: [...tableRows] });
      tableRows = [];
      inTable = false;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith('```')) {
      if (!inCodeBlock) {
        flushList();
        flushTable();
        inCodeBlock = true;
        codeLanguage = line.slice(3).trim();
        codeContent = '';
      } else {
        result.push({ type: 'code', language: codeLanguage, content: codeContent.trim() });
        inCodeBlock = false;
        codeContent = '';
        codeLanguage = '';
      }
      continue;
    }

    if (inCodeBlock) {
      codeContent += line + '\n';
      continue;
    }

    if (line.trim() === '') {
      flushList();
      flushTable();
      continue;
    }

    if (line.match(/^---+$/)) {
      flushList();
      flushTable();
      result.push({ type: 'hr' });
      continue;
    }

    const headerMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headerMatch) {
      flushList();
      flushTable();
      const level = headerMatch[1].length;
      const text = sanitizeDisplayText(headerMatch[2])
        .replace(/\*\*\s+/g, '**')
        .replace(/\s+\*\*/g, '**')
        .replace(/\s{2,}/g, ' ')
        .trim();
      const id = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      result.push({ type: 'header', level, text: processInlineStyles(text), id });
      continue;
    }

    if (line.includes('|') && line.trim().startsWith('|')) {
      const cells = line.split('|').filter(c => c.trim() !== '').map(c => c.trim());

      if (cells.every(c => c.match(/^[-:]+$/))) {
        continue;
      }
      
      if (!inTable) {
        inTable = true;
        tableRows = [];
      }
      tableRows.push({ cells: cells.map(c => processInlineStyles(c)), isHeader: tableRows.length === 0 });
      continue;
    } else if (inTable) {
      flushTable();
    }

    if (line.startsWith('>')) {
      flushList();
      flushTable();
      const text = line.slice(1).trim();
      result.push({ type: 'blockquote', content: processInlineStyles(text) });
      continue;
    }

    const ulMatch = line.match(/^(\s*)[-*]\s+(.+)$/);
    if (ulMatch) {
      flushTable();
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      currentList.push(processInlineStyles(ulMatch[2]));
      continue;
    }

    const olMatch = line.match(/^(\s*)\d+\.\s+(.+)$/);
    if (olMatch) {
      flushTable();
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
      }
      currentList.push(processInlineStyles(olMatch[2]));
      continue;
    }

    flushList();
    flushTable();
    result.push({ type: 'paragraph', content: processInlineStyles(line) });
  }

  flushList();
  flushTable();

  return result;
}

/**
 * Build a table of contents from the parsed markdown headers.
 */
function extractTOC(parsed) {
  return parsed
    .filter(item => item.type === 'header' && item.level <= 3)
    .map(item => ({
      level: item.level,
      text: item.text.replace(/<[^>]+>/g, ''),
      id: item.id
    }));
}

/**
 * Render the documentation page, including markdown fetching, table of
 * contents state, section tracking, and responsive navigation.
 */
export default function DocsPage() {
  const [markdown, setMarkdown] = useState('');
  const [loading, setLoading] = useState(true);
  const [parsed, setParsed] = useState([]);
  const [toc, setToc] = useState([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSection, setActiveSection] = useState('');
  const [topOffset, setTopOffset] = useState(84);
  const headerRef = useRef(null);

  useEffect(() => {
    /**
     * Fetch the docs source, parse it into renderable blocks, and
     * derive the table of contents.
     */
    async function fetchReadme() {
      try {
        const response = await fetch('/api/docs');
        const text = await response.text();
        setMarkdown(text);
        const parsedContent = parseMarkdown(text);
        setParsed(parsedContent);
        setToc(extractTOC(parsedContent));
      } catch (err) {
        console.error('Failed to fetch README:', err);
      } finally {
        setLoading(false);
      }
    }
    fetchReadme();
  }, []);

  useEffect(() => {
    /**
     * Keep scroll offsets aligned with the fixed docs header height.
     */
    const updateTopOffset = () => {
      const headerHeight = headerRef.current?.getBoundingClientRect().height || 64;
      setTopOffset(Math.ceil(headerHeight + 20));
    };

    updateTopOffset();
    window.addEventListener('resize', updateTopOffset);
    return () => window.removeEventListener('resize', updateTopOffset);
  }, []);

  /**
   * Scroll to a documentation section while compensating for the fixed header.
   */
  const scrollToSection = useCallback((sectionId, behavior = 'smooth') => {
    const section = document.getElementById(sectionId);
    if (!section) return;

    const absoluteTop = section.getBoundingClientRect().top + window.scrollY;
    const adjustedTop = Math.max(absoluteTop - topOffset, 0);
    window.scrollTo({ top: adjustedTop, behavior });
    setActiveSection(sectionId);

    if (window.location.hash !== `#${sectionId}`) {
      window.history.replaceState(null, '', `#${sectionId}`);
    }
  }, [topOffset]);

  useEffect(() => {
    /**
     * Track the section currently nearest the header so the table of
     * contents can highlight the active heading.
     */
    const handleScroll = () => {
      const headers = document.querySelectorAll('[data-section-id]');
      if (!headers.length) return;

      const activationLine = topOffset + 8;
      let current = headers[0].getAttribute('data-section-id') || '';
      headers.forEach(header => {
        const rect = header.getBoundingClientRect();
        if (rect.top <= activationLine) {
          current = header.getAttribute('data-section-id') || current;
        }
      });
      setActiveSection(current);
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [topOffset, parsed.length]);

  useEffect(() => {
    if (!parsed.length || !window.location.hash) return;

    const sectionId = decodeURIComponent(window.location.hash.slice(1));
    if (!sectionId) return;

    requestAnimationFrame(() => {
      scrollToSection(sectionId, 'auto');
    });
  }, [parsed.length, scrollToSection]);

  const filteredTOC = toc.filter(item => 
    item.text.toLowerCase().includes(searchQuery.toLowerCase())
  );

  /**
   * Render a parsed markdown block into the corresponding JSX element.
   */
  const renderContent = (item, index) => {
    switch (item.type) {
      case 'header':
        const HeaderTag = `h${item.level}`;
        const headerClasses = {
          1: 'text-3xl font-bold text-white mt-8 mb-4 pb-3 border-b border-white/10',
          2: 'text-2xl font-bold text-white mt-8 mb-4',
          3: 'text-xl font-semibold text-white mt-6 mb-3',
          4: 'text-lg font-semibold text-slate-200 mt-4 mb-2',
          5: 'text-base font-semibold text-slate-300 mt-3 mb-2',
          6: 'text-sm font-semibold text-slate-400 mt-2 mb-1',
        };
        return (
          <HeaderTag 
            key={index} 
            id={item.id} 
            data-section-id={item.id}
            className={headerClasses[item.level]}
            style={{ scrollMarginTop: `${topOffset}px` }}
            dangerouslySetInnerHTML={{ __html: item.text }}
          />
        );
      
      case 'paragraph':
        return (
          <p 
            key={index} 
            className="text-slate-300 leading-relaxed mb-4"
            dangerouslySetInnerHTML={{ __html: item.content }}
          />
        );
      
      case 'code':
        return (
          <div key={index} className="my-4 rounded-lg overflow-hidden">
            {item.language && (
              <div className="bg-slate-900 px-4 py-2 text-xs text-slate-400 font-mono border-b border-slate-700">
                {item.language}
              </div>
            )}
            <pre className="bg-slate-900 p-4 overflow-x-auto">
              <code className="text-sm text-emerald-400 font-mono whitespace-pre">
                {item.content}
              </code>
            </pre>
          </div>
        );
      
      case 'list':
        const ListTag = item.tag;
        return (
          <ListTag key={index} className={item.className + ' mb-4'}>
            {item.items.map((li, i) => (
              <li key={i} dangerouslySetInnerHTML={{ __html: li }} />
            ))}
          </ListTag>
        );
      
      case 'table':
        return (
          <div key={index} className="my-4 overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                {item.rows.filter(r => r.isHeader).map((row, ri) => (
                  <tr key={ri} className="border-b border-slate-700">
                    {row.cells.map((cell, ci) => (
                      <th 
                        key={ci} 
                        className="text-left px-4 py-3 text-slate-200 font-semibold bg-slate-800/50"
                        dangerouslySetInnerHTML={{ __html: cell }}
                      />
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {item.rows.filter(r => !r.isHeader).map((row, ri) => (
                  <tr key={ri} className="border-b border-slate-800 hover:bg-slate-800/30">
                    {row.cells.map((cell, ci) => (
                      <td 
                        key={ci} 
                        className="px-4 py-3 text-slate-300"
                        dangerouslySetInnerHTML={{ __html: cell }}
                      />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      
      case 'blockquote':
        return (
          <blockquote 
            key={index} 
            className="border-l-4 border-[#5eb3f8] bg-[#5eb3f8]/10 pl-4 py-3 my-4 text-slate-300 italic"
            dangerouslySetInnerHTML={{ __html: item.content }}
          />
        );
      
      case 'hr':
        return <hr key={index} className="my-8 border-slate-700" />;
      
      default:
        return null;
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#000814] flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-[#5eb3f8] border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-slate-400">Loading documentation...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#000814]">
      <header ref={headerRef} data-docs-header className="fixed top-0 left-0 right-0 z-50 bg-[#000814]/95 backdrop-blur-md border-b border-white/10">
        <div className="flex items-center justify-between px-6 h-16">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="p-2 hover:bg-white/10 rounded-lg transition-colors lg:hidden"
            >
              {sidebarOpen ? <X className="w-5 h-5 text-white" /> : <Menu className="w-5 h-5 text-white" />}
            </button>
            <Link href="/" className="flex items-center gap-3">
              <ArrowLeft className="w-5 h-5 text-slate-400" />
              <Book className="w-6 h-6 text-[#5eb3f8]" />
              <span className="text-xl font-bold text-white">Documentation</span>
            </Link>
          </div>
          <div className="flex items-center gap-4">
            <Link 
              href="/login"
              className="text-slate-400 hover:text-white transition-colors text-sm"
            >
              Admin Login
            </Link>
          </div>
        </div>
      </header>

      <div className="flex pt-16">
        <aside className={`fixed lg:sticky top-16 left-0 h-[calc(100vh-4rem)] w-72 bg-[#050C19] border-r border-white/10 overflow-hidden transition-transform duration-300 z-40 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}>
          <div className="flex flex-col h-full">
            <div className="p-4 border-b border-white/10">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
                <input
                  type="text"
                  placeholder="Search docs..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-[#0f1d32] border border-white/10 rounded-lg pl-10 pr-4 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8]"
                />
              </div>
            </div>

            <nav className="flex-1 overflow-y-auto p-4">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">On this page</p>
              <ul className="space-y-1">
                {filteredTOC.map((item, index) => (
                  <li key={index}>
                    <a
                      href={`#${item.id}`}
                      onClick={(event) => {
                        event.preventDefault();
                        scrollToSection(item.id);
                        setSidebarOpen(false);
                      }}
                      className={`block py-1.5 px-3 rounded-lg text-sm transition-colors ${
                        item.level === 1 ? 'font-semibold' : ''
                      } ${
                        item.level === 3 ? 'pl-6 text-slate-500' : ''
                      } ${
                        activeSection === item.id 
                          ? 'bg-[#5eb3f8]/10 text-[#5eb3f8]' 
                          : 'text-slate-400 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      {item.level > 1 && <ChevronRight className="inline w-3 h-3 mr-1 opacity-50" />}
                      {item.text}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </aside>

        <main className="flex-1 min-w-0">
          <div className="max-w-4xl mx-auto px-6 py-12 lg:px-12">
            {parsed.map((item, index) => renderContent(item, index))}

            <div className="mt-16 pt-8 border-t border-white/10 text-center">
              <p className="text-slate-500 text-sm">
                AlumniConnect Admin Portal Documentation
              </p>
            </div>
          </div>
        </main>
      </div>

      {sidebarOpen && (
        <div 
          className="fixed inset-0 bg-black/50 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
    </div>
  );
}
