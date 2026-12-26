import { useState, useRef, useEffect } from 'react';

const AGENTS = [
  { id: 'coordinator', name: 'منسق (CEO)', emoji: '🎯', desc: 'يدير فريق الوكلاء ويوجه المهام' },
  { id: 'operations', name: 'عمليات', emoji: '⚙️', desc: 'يدير المهام اليومية والبلاغات' },
  { id: 'quality', name: 'جودة', emoji: '✅', desc: 'يراجع المخرجات ويتحقق من Standards' },
  { id: 'technical', name: 'تقني', emoji: '🔧', desc: 'يحل المشاكل التقنية ويدير الأنظمة' },
  { id: 'data', name: 'بيانات/تقارير', emoji: '📊', desc: 'يحلل البيانات وينتج تقارير' },
  { id: 'content', name: 'محتوى/تصميم', emoji: '🎨', desc: 'ينتج المحتوى والتصاميم' },
];

interface Message {
  role: 'user' | 'agent';
  text: string;
  agentId?: string;
  fallback?: boolean;
}

export default function AiHqPanel() {
  const [activeAgent, setActiveAgent] = useState('coordinator');
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'chat' | 'knowledge' | 'prompts' | 'tasks'>('chat');
  const [knowledgeFiles, setKnowledgeFiles] = useState<string[]>([]);
  const [prompts, setPrompts] = useState<{ id: string; name: string; template: string }[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendMessage = async () => {
    if (!input.trim() || loading) return;
    const userMsg: Message = { role: 'user', text: input };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setLoading(true);
    try {
      const res = await fetch('/api/ai/agent-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ agentId: activeAgent, message: input }),
      });
      const data = await res.json();
      if (data.ok) {
        setMessages(prev => [...prev, { role: 'agent', text: data.reply, agentId: data.agentId, fallback: data.fallback }]);
      } else {
        setMessages(prev => [...prev, { role: 'agent', text: data.error || 'خطأ غير معروف', agentId: activeAgent, fallback: true }]);
      }
    } catch {
      setMessages(prev => [...prev, { role: 'agent', text: 'تعذر الاتصال بالخادم', agentId: activeAgent, fallback: true }]);
    } finally {
      setLoading(false);
    }
  };

  const uploadKnowledge = async (file: File) => {
    const res = await fetch('/api/ai/knowledge/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ fileName: file.name, agentId: activeAgent }),
    });
    const data = await res.json();
    if (data.ok) setKnowledgeFiles(prev => [...prev, file.name]);
  };

  const deleteKnowledge = async (fileName: string) => {
    const res = await fetch(`/api/ai/knowledge/${encodeURIComponent(fileName)}`, { method: 'DELETE', credentials: 'include' });
    const data = await res.json();
    if (data.ok) setKnowledgeFiles(prev => prev.filter(f => f !== fileName));
  };

  return (
    <div className="ai-hq-panel" dir="rtl">
      <div className="ai-hq-tabs">
        <button className={tab === 'chat' ? 'active' : ''} onClick={() => setTab('chat')}>💬 محادثة</button>
        <button className={tab === 'knowledge' ? 'active' : ''} onClick={() => setTab('knowledge')}>📁 خزانة المعرفة</button>
        <button className={tab === 'prompts' ? 'active' : ''} onClick={() => setTab('prompts')}>📝 Prompts</button>
        <button className={tab === 'tasks' ? 'active' : ''} onClick={() => setTab('tasks')}>📋 مهام</button>
      </div>

      {tab === 'chat' && (
        <div className="ai-hq-chat">
          <div className="agent-selector">
            {AGENTS.map(a => (
              <button
                key={a.id}
                className={`agent-card ${activeAgent === a.id ? 'active' : ''}`}
                onClick={() => setActiveAgent(a.id)}
                title={a.desc}
              >
                <span className="agent-emoji">{a.emoji}</span>
                <span className="agent-name">{a.name}</span>
              </button>
            ))}
          </div>
          <div className="chat-messages">
            {messages.map((m, i) => (
              <div key={i} className={`chat-msg ${m.role} ${m.fallback ? 'fallback' : ''}`}>
                <div className="msg-text">{m.text}</div>
              </div>
            ))}
            {loading && <div className="chat-msg agent loading">⏳ جاري المعالجة...</div>}
            <div ref={messagesEndRef} />
          </div>
          <div className="chat-input">
            <input
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && sendMessage()}
              placeholder="اكتب رسالتك..."
              disabled={loading}
            />
            <button onClick={sendMessage} disabled={loading || !input.trim()}>إرسال</button>
          </div>
        </div>
      )}

      {tab === 'knowledge' && (
        <div className="ai-hq-knowledge">
          <div className="upload-area">
            <input type="file" onChange={e => e.target.files?.[0] && uploadKnowledge(e.target.files[0])} />
            <p>رفع ملف إلى خزانة المعرفة</p>
          </div>
          <div className="file-list">
            {knowledgeFiles.length === 0 ? (
              <p>لا توجد ملفات. ارفع ملفاً للبدء.</p>
            ) : (
              knowledgeFiles.map(f => (
                <div key={f} className="file-item">
                  <span>{f}</span>
                  <button onClick={() => deleteKnowledge(f)}>🗑️ حذف</button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'prompts' && (
        <div className="ai-hq-prompts">
          <p>مكتبة Prompts — قيد التطوير</p>
        </div>
      )}

      {tab === 'tasks' && (
        <div className="ai-hq-tasks">
          <p>سجل المهام — قيد التطوير</p>
        </div>
      )}
    </div>
  );
}