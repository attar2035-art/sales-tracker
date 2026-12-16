import React, { useState, useRef, useEffect } from 'react';
import { supabase } from '../lib/supabase';

// Management AI assistant UI. Talks to the `assistant` Edge Function, which is the
// only place with the Anthropic key and which restricts itself to read-only
// report_* RPCs. Admin/manager only (gated again server-side).

const QUICK = [
  { label: '💵 مبيعات أمس', q: 'اعرض مبيعات أمس: الإجمالي وتفصيل كل مندوب/منطقة مرتّب من الأعلى.' },
  { label: '📈 مبيعات الأسبوع', q: 'اعرض مبيعات آخر أسبوع يوم بيوم (التاريخ واليوم والإجمالي) مع إجمالي الأسبوع.' },
  { label: '📝 إدخالات أمس', q: 'مين عمل الإدخال أمس ومين ناقص؟ واعرض تغطية آخر الأيام.' },
  { label: '🎯 الأهداف المحققة', q: 'اعرض الأهداف المحققة (مبيعات وتحصيل) للشهر الحالي لكل منطقة والإجمالي.' },
  { label: '🏦 مديونيات المناطق', q: 'اعرض مديونيات كل المناطق بالإجمالي والمتأخر فوق ٩٠ يوم.' },
  { label: '📊 باريتو جده', q: 'اعمل تحليل باريتو لمديونيات جده (العملاء فوق ٥٠٠ ريال) ووضّح الحيتان.' },
];

// --- tiny markdown-ish renderer: bold, headings, and pipe tables ---
function renderInline(text) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    /^\*\*[^*]+\*\*$/.test(p) ? <strong key={i}>{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>);
}
function Rendered({ text }) {
  const lines = String(text).split('\n');
  const out = [];
  let i = 0;
  const isRow = (l) => l.trim().startsWith('|') && l.includes('|');
  const isSep = (l) => /^\s*\|?[\s:|-]+\|?\s*$/.test(l) && l.includes('-');
  while (i < lines.length) {
    const line = lines[i];
    if (isRow(line)) {
      const rows = [];
      while (i < lines.length && isRow(lines[i])) {
        if (!isSep(lines[i])) {
          rows.push(lines[i].trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()));
        }
        i++;
      }
      out.push(
        <div key={out.length} style={{ overflowX: 'auto', margin: '6px 0' }}>
          <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: '.85rem' }}>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} style={{ background: ri === 0 ? '#f1f5f9' : 'transparent' }}>
                  {r.map((c, ci) => (
                    <td key={ci} style={{ border: '1px solid #e2e8f0', padding: '5px 8px', fontWeight: ri === 0 ? 700 : 400, whiteSpace: 'nowrap' }}>
                      {renderInline(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^#{1,3}\s/.test(line)) {
      out.push(<div key={out.length} style={{ fontWeight: 700, margin: '8px 0 2px', fontSize: '1rem' }}>{renderInline(line.replace(/^#{1,3}\s/, ''))}</div>);
    } else if (line.trim() === '') {
      out.push(<div key={out.length} style={{ height: 6 }} />);
    } else {
      out.push(<div key={out.length} style={{ lineHeight: 1.7 }}>{renderInline(line)}</div>);
    }
    i++;
  }
  return <div>{out}</div>;
}

export default function Assistant() {
  const [messages, setMessages] = useState([]); // {role, content}
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const scrollRef = useRef(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, loading]);

  const send = async (text) => {
    const q = (text ?? input).trim();
    if (!q || loading) return;
    setError('');
    setInput('');
    const next = [...messages, { role: 'user', content: q }];
    setMessages(next);
    setLoading(true);
    try {
      const { data: s } = await supabase.auth.getSession();
      const token = s?.session?.access_token;
      const url = process.env.REACT_APP_SUPABASE_URL;
      if (!token || !url) throw new Error('الجلسة غير جاهزة، سجّل الدخول من جديد.');
      const res = await fetch(`${url.replace(/\/$/, '')}/functions/v1/assistant`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: next.slice(-12) }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || `خطأ ${res.status}`);
      setMessages((m) => [...m, { role: 'assistant', content: payload.reply || '—' }]);
    } catch (e) {
      setError(e.message || 'تعذّر الاتصال بالمساعد.');
      setMessages((m) => m.slice(0, -1)); // drop the unanswered question
      setInput(q);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: 820, margin: '0 auto', padding: '0 4px' }}>
      <h2 style={{ margin: '0 0 2px' }}>🤖 مساعد الإدارة</h2>
      <div style={{ color: '#64748b', fontSize: '.88rem', marginBottom: 12 }}>
        اسأل عن المبيعات، الإدخالات، الأهداف، المديونيات أو تحليل باريتو — الأرقام حيّة من النظام.
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        {QUICK.map((b) => (
          <button key={b.label} onClick={() => send(b.q)} disabled={loading}
            style={{ border: '1px solid #cbd5e1', background: '#fff', borderRadius: 999, padding: '7px 13px', fontSize: '.85rem', cursor: 'pointer', fontFamily: 'inherit' }}>
            {b.label}
          </button>
        ))}
      </div>

      <div ref={scrollRef}
        style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 14, minHeight: 300, maxHeight: '58vh', overflowY: 'auto' }}>
        {messages.length === 0 && !loading && (
          <div style={{ color: '#94a3b8', textAlign: 'center', padding: '40px 10px' }}>
            ابدأ بسؤال أو اختر زر سريع من فوق 👆
          </div>
        )}
        {messages.map((m, idx) => (
          <div key={idx} style={{ display: 'flex', justifyContent: m.role === 'user' ? 'flex-start' : 'flex-end', margin: '8px 0' }}>
            <div style={{
              maxWidth: '90%', padding: '9px 13px', borderRadius: 12,
              background: m.role === 'user' ? '#0f766e' : '#f1f5f9',
              color: m.role === 'user' ? '#fff' : '#0f172a',
              fontSize: '.9rem', whiteSpace: m.role === 'user' ? 'pre-wrap' : 'normal',
            }}>
              {m.role === 'user' ? m.content : <Rendered text={m.content} />}
            </div>
          </div>
        ))}
        {loading && <div style={{ textAlign: 'center', color: '#64748b', padding: 10 }}>⏳ جاري تجهيز التقرير…</div>}
      </div>

      {error && <div style={{ color: '#dc2626', fontSize: '.85rem', marginTop: 8 }}>{error}</div>}

      <form onSubmit={(e) => { e.preventDefault(); send(); }} style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} disabled={loading}
          placeholder="اكتب سؤالك… مثلاً: أعلى ٥ عملاء دَينًا في حائل"
          style={{ flex: 1, padding: '11px 13px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: '.9rem', fontFamily: 'inherit' }} />
        <button type="submit" disabled={loading || !input.trim()}
          style={{ background: '#0f766e', color: '#fff', border: 'none', borderRadius: 10, padding: '0 18px', fontSize: '.9rem', cursor: 'pointer', fontFamily: 'inherit' }}>
          إرسال
        </button>
      </form>
    </div>
  );
}
