import { useState } from 'preact/hooks';
import { conversationToMarkdown } from '../shared/exportChat';
import { clearConversation } from '../shared/storage';
import { Composer } from './components/Composer';
import { ContextBar } from './components/ContextBar';
import { Header } from './components/Header';
import { HintBar } from './components/HintBar';
import { MessageList } from './components/MessageList';
import {
  ContestNotice,
  NotOnProblemNotice,
  OllamaSetupNotice,
  OtherProblemNotice,
} from './components/Notices';
import { useActiveTab } from './hooks/useActiveTab';
import { useChat } from './hooks/useChat';
import { useHealth } from './hooks/useHealth';
import { useProblem } from './hooks/useProblem';
import { SettingsView } from './SettingsView';

export function App() {
  const tab = useActiveTab();
  const { health, skill, checkHealth, changeSkill } = useHealth();
  const { conv, plan, ctx, loadCtx, reloadConv, exitBuild } = useProblem(tab.id, tab.slug);
  const chat = useChat({ tabId: tab.id, slug: tab.slug, onSend: loadCtx, onFinish: reloadConv });

  const [view, setView] = useState<'chat' | 'settings'>('chat');
  const [showCtx, setShowCtx] = useState(false);

  if (view === 'settings') return <SettingsView health={health} onClose={() => setView('chat')} />;

  const question = ctx.status === 'ok' ? ctx.ctx.question : null;

  const handleClear = () => {
    if (!tab.slug) return;
    if (!confirm('Bu sorunun sohbeti, ipucu seviyeleri ve soru analizi silinsin mi?')) return;
    chat.resetSlug(tab.slug);
    clearConversation(tab.slug);
  };

  const handleExport = () => {
    if (!tab.slug) return;
    const title = question ? `${question.id}. ${question.title}` : tab.slug;
    const md = conversationToMarkdown(title, tab.slug, conv);
    const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tab.slug}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div class="app">
      <Header
        question={question}
        skill={skill}
        health={health}
        canClear={Boolean(tab.slug && (conv.messages.length > 0 || plan))}
        canExport={Boolean(tab.slug && conv.messages.length > 0)}
        onChangeSkill={changeSkill}
        onExport={handleExport}
        onClear={handleClear}
        onOpenSettings={() => setView('settings')}
      />

      {health && !health.ok && <OllamaSetupNotice error={health.error} onRetry={checkHealth} />}
      {chat.busyOther && <OtherProblemNotice onStop={chat.stop} />}

      {tab.contest ? (
        <ContestNotice />
      ) : !tab.slug ? (
        <NotOnProblemNotice />
      ) : (
        <>
          <ContextBar
            ctx={ctx}
            hasPlan={Boolean(plan)}
            open={showCtx}
            onToggle={() => setShowCtx((v) => !v)}
            onRefresh={loadCtx}
          />
          <MessageList
            slug={tab.slug}
            conv={conv}
            skill={skill}
            solution={plan?.solution_code}
            busyHere={chat.busyHere}
            busyAny={chat.busyAny}
            stream={chat.stream}
            error={chat.error}
            canRetry={chat.canRetry}
            onRetry={chat.retry}
            onExampleAsk={(q) => chat.send('ask', q)}
          />
          <HintBar
            slug={tab.slug}
            conv={conv}
            skill={skill}
            busy={chat.busyAny}
            onSend={(kind) => chat.send(kind)}
            onExitBuild={exitBuild}
          />
          <Composer
            busyHere={chat.busyHere}
            busyAny={chat.busyAny}
            onSend={(text) => chat.send('ask', text)}
            onStop={chat.stop}
          />
        </>
      )}
    </div>
  );
}
