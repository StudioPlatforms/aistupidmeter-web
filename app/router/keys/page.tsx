'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import RouterLayout from '@/components/RouterLayout';
import SubscriptionGuard from '@/components/SubscriptionGuard';
import { apiClient, isModelSource, setupOf } from '@/lib/api-client';
import { modelChangesServed } from '@/lib/model-changes';
import type { ModelSource, UniversalKey } from '@/lib/api-client';
import { CC_SWITCH_APPS, ccSwitchProviderLink } from '@/lib/cc-switch';
import { providerList } from '@/lib/router-providers';
import ProviderKeyForm, { savedKeyNote, type SavedProviderKey } from '@/components/router/ProviderKeyForm';
import { PageHead, Pane, Stats, Stat, CountUp, CodeBlock, CopyButton, Modal, Loader, Empty, Note, Tag, Pill, ProviderMark } from '@/components/studio';
import '@/styles/studio-keys.css';

/** The router key dialog: a provider key first when the account has none, then the name, then the key. */
type CreateStep = 'provider' | 'name' | 'created';

/** What a tool's "Base URL" field takes. */
const BASE_URL = 'https://aistupidlevel.info/v1';

const SNIPPETS = [
  {
    label: 'Python',
    lang: 'python' as const,
    code: `from openai import OpenAI\nclient = OpenAI(\n    api_key="aism_your_key_here",\n    base_url="https://aistupidlevel.info/v1"\n)\nresponse = client.chat.completions.create(\n    model="auto-coding",\n    messages=[{"role": "user", "content": "Hello!"}]\n)`,
  },
  {
    label: 'Node.js',
    lang: 'js' as const,
    code: `import OpenAI from 'openai';\nconst client = new OpenAI({\n    apiKey: "aism_your_key_here",\n    baseURL: "https://aistupidlevel.info/v1"\n});\nconst response = await client.chat.completions.create({\n    model: "auto-coding",\n    messages: [{ role: "user", content: "Hello!" }]\n});`,
  },
  {
    label: 'cURL',
    lang: 'bash' as const,
    code: `curl https://aistupidlevel.info/v1/chat/completions \\\n  -H "Authorization: Bearer aism_your_key_here" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model": "auto", "messages": [{"role": "user", "content": "Hello!"}]}'`,
  },
];

const IDE_TOOLS: ToolGuide[] = [
  {
    name: 'Roo Code',
    subtitle: 'VS Code extension',
    steps: [
      'Open Settings → Extensions → Roo Code',
      'Select provider: "OpenAI Compatible"',
      'Base URL: https://aistupidlevel.info/v1',
      'Paste your aism_ key',
      'Model dropdown auto-populates',
    ],
  },
  {
    name: 'Cline',
    subtitle: 'VS Code extension',
    steps: [
      'Open Cline settings → API Configuration',
      'Select: "OpenAI Compatible"',
      'Base URL: https://aistupidlevel.info/v1',
      'Paste your aism_ key',
      'Type model: auto-coding',
    ],
  },
  {
    name: 'Kilo Code',
    subtitle: 'VS Code / JetBrains',
    steps: [
      'Open Kilo Code settings → Providers',
      'API Provider: "OpenAI Compatible"',
      'Base URL: https://aistupidlevel.info/v1',
      'Paste your aism_ key',
      'Model: auto-coding',
    ],
  },
  {
    name: 'Continue',
    subtitle: 'VS Code / JetBrains',
    steps: [
      'Edit ~/.continue/config.yaml',
      'provider: openai',
      'apiBase: https://aistupidlevel.info/v1',
      'apiKey: aism_your_key_here',
      'model: auto-coding',
    ],
  },
  {
    name: 'Cursor IDE',
    subtitle: 'Chat/Plan mode only',
    steps: [
      'Settings → Models',
      'Toggle "Override OpenAI Base URL"',
      'URL: https://aistupidlevel.info/v1',
      'Paste key in OpenAI API Key field',
      '+ Add Model → auto-coding',
    ],
  },
  {
    name: 'Claude Code',
    subtitle: 'Anthropic CLI (uses /v1/messages)',
    steps: [
      'export ANTHROPIC_BASE_URL="https://aistupidlevel.info"',
      'export ANTHROPIC_API_KEY="aism_your_key_here"',
      'Run claude as usual',
      'Goes to Anthropic with your Anthropic key (no routing between providers); allowance, budgets and logs still apply',
    ],
  },
];

const CLI_TOOLS: ToolGuide[] = [
  {
    name: 'Aider',
    subtitle: 'CLI agent',
    steps: [
      'export OPENAI_API_BASE="https://aistupidlevel.info/v1"',
      'export OPENAI_API_KEY="aism_your_key_here"',
      'aider --model openai/auto-coding',
      '(openai/ prefix is required)',
    ],
  },
  {
    name: 'Open WebUI',
    subtitle: 'Self-hosted UI',
    steps: [
      'Admin → Settings → Connections → OpenAI',
      'Click "+ Add Connection"',
      'URL: https://aistupidlevel.info/v1',
      'Paste your aism_ key',
      'Models auto-populate',
    ],
  },
  {
    name: 'Chatbox',
    subtitle: 'Desktop app',
    steps: [
      'Settings → API Provider → OpenAI API',
      'API Host: https://aistupidlevel.info',
      '(No /v1 — Chatbox adds it)',
      'Paste your aism_ key',
    ],
  },
  {
    name: 'TypingMind',
    subtitle: 'Web app',
    steps: [
      'Settings → Add Custom Model',
      'Full URL: https://aistupidlevel.info/v1/chat/completions',
      'Header: Bearer aism_your_key_here',
      'Model ID: auto-coding',
    ],
  },
];

const VIRTUAL_MODELS = [
  { id: 'auto', desc: 'Your saved Routing Preferences' },
  { id: 'auto-best', desc: 'Best overall (coding, reasoning and tool use)' },
  { id: 'auto-coding', desc: 'Best on the coding benchmark' },
  { id: 'auto-reasoning', desc: 'Best on the reasoning benchmark' },
  { id: 'auto-tooling', desc: 'Best on the tool-use benchmark (alias: auto-agentic)' },
  { id: 'auto-value', desc: 'Most points per dollar among near-top models' },
  { id: 'auto-value-coding', desc: 'Best value on the coding benchmark' },
  { id: 'auto-value-reasoning', desc: 'Best value on the reasoning benchmark' },
  { id: 'auto-value-tooling', desc: 'Best value on the tool-use benchmark' },
  { id: 'auto-consistent', desc: 'Steadiest near-top model' },
  { id: 'auto-fastest-quality', desc: 'One of the fastest models near the top' },
  { id: 'auto-task', desc: 'Best model on the benchmark that matches each request' },
  { id: 'auto-split', desc: 'Your own weighted traffic split (Preferences)' },
  { id: 'auto-cheapest', desc: 'Lowest list price, no quality bar' },
  { id: 'auto-fastest', desc: 'Lowest measured latency, no quality bar' },
];

const ENDPOINTS: Array<[string, string]> = [
  ['POST /v1/chat/completions', 'OpenAI-compatible chat: routed (auto, auto-*) or a named model; streaming, tools, JSON'],
  ['GET /v1/models', 'The auto-* strategies and every model you can name'],
  ['POST /v1/messages', 'Anthropic Messages API, sent straight to Anthropic with your Anthropic key (Claude Code)'],
  ['POST /v1/messages/count_tokens', 'Anthropic’s token counter (free; not counted against your plan)'],
  ['POST /v1/embeddings', 'OpenAI embeddings: text-embedding-3-small (or auto-embedding) and -large'],
  ['POST /v1/router/feedback', 'Rate an answer up or down by its completion id; ratings nudge routing'],
  ['POST /v1/explain', 'Which model “auto” would pick for a prompt, without sending it'],
  ['POST /v1/compare', 'What every strategy would pick for a prompt'],
  ['POST /v1/analyze', 'How the router classifies a prompt (task, language, complexity)'],
];

const SECURITY_TIPS = [
  'Never share your API keys publicly or commit them to version control',
  'Store keys securely using environment variables or secret management tools',
  'Revoke keys immediately if you suspect they have been compromised',
  'Use different keys for different applications or environments',
];

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const delay = (d: number) => ({ '--d': `${d}s` } as CSSProperties);

export default function RouterKeysPage() {
  const { data: session, status } = useSession();
  const [keys, setKeys] = useState<UniversalKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showSetupGuide, setShowSetupGuide] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [step, setStep] = useState<CreateStep>('name');
  // The provider key added as step 1 of this dialog, for the next step's message.
  const [addedProvider, setAddedProvider] = useState<SavedProviderKey | null>(null);
  // A router key answers nothing until the account has a provider key: most new keys were created
  // and never used because that second step was only on the router overview. These are the
  // providers with a WORKING key (GET /router/keys setup); null = not known yet.
  const [providers, setProviders] = useState<string[] | null>(null);
  const providerCount = providers === null ? null : providers.length;
  // Whether the keys can answer anything live, as the API decides it (setup.waitingForProviderKey):
  // from R3 an account whose own endpoint models are set up is not waiting, though it has no provider
  // key. null = not said; then no provider key means waiting, as before.
  const [waitingSaid, setWaitingSaid] = useState<boolean | null>(null);
  const waiting: boolean | null = waitingSaid ?? (providerCount === null ? null : providerCount === 0);
  // Requests that name its endpoint models work; automatic routing waits for a provider key.
  const endpointsOnly = waiting === false && providerCount === 0;
  // An endpoint model id for the "Try it" request of such an account (null: the placeholder).
  const [epExample, setEpExample] = useState<string | null>(null);
  // From R4 (Model source), automatic requests of such an account reach its endpoints too: under
  // Prefer or Only my endpoints, and under All connected with fallback on as a last resort of at most
  // two (plan D27). null: an API without the setting, or All with fallback off, where R3's wording
  // holds (automatic routing waits for a provider key).
  const [autoVia, setAutoVia] = useState<{ source: ModelSource; how: 'source' | 'last_resort' } | null>(null);
  // The models a request can name right now, best first (the router's own ranking table).
  const [lineup, setLineup] = useState<Array<{ name: string; provider: string }>>([]);
  // Router release AW3: the "Model changes" links show while the API serves the pane (an API rolled back answers 404).
  const [modelChanges, setModelChanges] = useState(true);
  const nameField = useRef<HTMLInputElement>(null);

  // Keyed on the signed-in user, not on the session object: the session is read again every time the tab comes back
  // into view, and a new object for the same user must not reload the page (its panes blinked out and back).
  const userId = session?.user?.id;
  useEffect(() => {
    if (status === 'authenticated' && userId) {
      apiClient.setUserId(userId);
      fetchKeys();
      apiClient.getAvailableModels().then(r => setLineup((r.models || []).map(m => ({ name: m.name, provider: m.provider })))).catch(() => setLineup([]));
      modelChangesServed().then(setModelChanges);
    } else if (status === 'unauthenticated') {
      setError('User authentication required');
      setLoading(false);
    }
  }, [status, userId]);

  // ?create=1 (the provider keys page's "Create your router key") opens the dialog.
  useEffect(() => {
    if (loading || providers === null) return;
    if (new URLSearchParams(window.location.search).get('create') !== '1') return;
    openCreate();
    window.history.replaceState({}, '', window.location.pathname);
  }, [loading, providers]); // eslint-disable-line react-hooks/exhaustive-deps

  // The dialog focuses itself when it opens; put the caret in the name field after it, as the
  // old dialog's autoFocus did. (Child effects run first, so this frame comes after the dialog's.)
  useEffect(() => {
    if (!showCreateModal || createdKey || step !== 'name') return;
    const raf = requestAnimationFrame(() => nameField.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [showCreateModal, createdKey, step]);

  const fetchKeys = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await apiClient.getUniversalKeys();
      setKeys(response.keys);
      if (response.setup) {
        setProviders(response.setup.providers);
        setWaitingSaid(setupOf(response.setup).waiting);
      } else {
        setWaitingSaid(null);
        apiClient.getProviderKeys().then(r => setProviders((r.keys || []).filter(k => k.isActive).map(k => k.provider))).catch(() => setProviders(null));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load keys');
    } finally {
      setLoading(false);
    }
  };

  /**
   * A key that could answer nothing starts the dialog with adding a provider key (the owner's rule,
   * 2026-11-10). An account whose endpoint models are set up goes straight to naming the key.
   */
  const openCreate = () => {
    setCreateError(null);
    setAddedProvider(null);
    setStep(waiting === true ? 'provider' : 'name');
    setShowCreateModal(true);
  };

  const handleCreateKey = async () => {
    if (!newKeyName.trim()) return;
    try {
      setCreating(true);
      setCreateError(null);
      const response = await apiClient.createUniversalKey(newKeyName.trim());
      setCreatedKey(response.key);
      setStep('created');
      if (response.providers) setProviders(response.providers);
      if (typeof response.waitingForProviderKey === 'boolean') setWaitingSaid(response.waitingForProviderKey);
      await fetchKeys();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'The key could not be created. Try again.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevokeKey = async (keyId: number) => {
    if (!confirm('Are you sure you want to revoke this key? This action cannot be undone.')) return;
    try {
      await apiClient.revokeUniversalKey(keyId);
      await fetchKeys();
    } catch (err) {
      alert(`Failed to revoke key: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  };

  // Closing never interrupts a key being created; it always forgets the name and the shown key.
  const closeCreate = () => {
    if (creating) return;
    setShowCreateModal(false);
    setNewKeyName('');
    setCreatedKey(null);
    setCreateError(null);
    setStep('name');
  };

  useEffect(() => {
    if (!endpointsOnly) return;
    let alive = true;
    apiClient.getPreferences()
      .then(p => {
        if (!alive || !isModelSource(p.modelSource)) return;
        const how = p.modelSource !== 'all' ? 'source' : p.fallbackEnabled !== false ? 'last_resort' : null;
        setAutoVia(how ? { source: p.modelSource, how } : null);
      })
      .catch(() => { /* R3 wording stays */ });
    return () => { alive = false; };
  }, [endpointsOnly]);
  const sourceName = autoVia?.source === 'only_endpoints' ? 'Only my endpoints' : 'Prefer my endpoints';

  // The created key's "Try it" request for an account that routes only its own endpoint models:
  // "auto" would be refused for want of a provider key, so it names one of those models.
  useEffect(() => {
    if (step !== 'created' || !endpointsOnly || epExample) return;
    let alive = true;
    (async () => {
      try {
        const list = await apiClient.getEndpoints();
        const ep = list.endpoints.find(e => e.active && !e.overPlanLimit && (e.enabledModelCount ?? 0) > 0);
        if (!ep) return;
        const view = await apiClient.getEndpoint(ep.id);
        const m = view.models.find(x => x.enabled);
        if (alive && m) setEpExample(`ep/${ep.slug}/${m.model}`);
      } catch { /* the placeholder stays */ }
    })();
    return () => { alive = false; };
  }, [step, endpointsOnly, epExample]);

  const activeKeysCount = keys.filter(k => !k.revoked).length;
  // The request in "Try it": JSON-quoted, and safe inside the shell's single quotes.
  const tryModel = JSON.stringify(endpointsOnly ? (epExample ?? 'ep/<prefix>/<model>') : 'auto').replace(/'/g, "'\\''");
  // The model name for a tool's settings: a routing mode, or the account's own endpoint model
  // when that is all its keys reach (null until one is known).
  const toolModel = endpointsOnly ? epExample : 'auto-coding';
  const revokedCount = keys.filter(k => k.revoked).length;
  const workspace = (session?.user as any)?.workspace;

  return (
    <RouterLayout>
      <SubscriptionGuard feature="Router API keys" requires="routing">
        <PageHead
          kicker="Smart Router"
          title="Router API keys"
          lead="One key that routes your prompts to whichever model is performing best right now."
          actions={
            <button type="button" className="st-btn is-primary" onClick={openCreate}>
              Create key <span className="st-ar" aria-hidden="true">→</span>
            </button>
          }
        />

        <div className="st-body">
          {error && (
            <Note tone="bad" title="Could not load your keys">
              {error}
              <div className="sk-note-act">
                <button type="button" className="st-btn is-sm" onClick={fetchKeys}>Retry</button>
              </div>
            </Note>
          )}

          {endpointsOnly && autoVia?.how === 'source' && (
            <Note title="Your endpoints answer automatic requests">
              Model source is {sourceName}, so your personal router {activeKeysCount === 1 ? 'key sends' : 'keys send'} automatic requests
              (<code className="st-ic">auto</code> and the <code className="st-ic">auto-*</code> modes) to your endpoints, as well as requests
              that name one of their models (<code className="st-ic">ep/&lt;prefix&gt;/&lt;model&gt;</code>).
              {autoVia.source === 'prefer_endpoints' && <> Add a provider key so a benchmarked cloud model can answer when none of them can.</>}
              <div className="sk-note-act">
                {autoVia.source === 'prefer_endpoints' && <Link href="/router/providers" className="st-btn is-sm">Add a provider key</Link>}
                <Link href="/router/preferences" className="st-btn is-sm">Routing preferences</Link>
              </div>
            </Note>
          )}

          {endpointsOnly && autoVia?.how !== 'source' && (
            <Note title={autoVia?.how === 'last_resort' ? 'Add a provider key for benchmarked models' : 'Automatic routing needs a provider key'}>
              Your router {activeKeysCount === 1 ? 'key answers' : 'keys answer'} requests that name one of your endpoint models
              (<code className="st-ic">ep/&lt;prefix&gt;/&lt;model&gt;</code>; the ids are under Provider keys, Your endpoints).{' '}
              {autoVia?.how === 'last_resort' ? (
                <>Until you add a provider key, automatic requests (<code className="st-ic">auto</code> and the <code className="st-ic">auto-*</code> modes)
                  go to at most two of them as a last resort. With one, they go first to the benchmarked cloud model measuring best, which the
                  router calls with your own OpenAI, Anthropic, Google, DeepSeek, Moonshot AI or Z.ai key.</>
              ) : (
                <>Automatic routing (<code className="st-ic">auto</code> and the <code className="st-ic">auto-*</code> modes) chooses among benchmarked
                  cloud models, which the router calls with your own OpenAI, Anthropic, Google, DeepSeek, Moonshot AI or Z.ai key, so it
                  starts once you add one.</>
              )}
              <div className="sk-note-act">
                <Link href="/router/providers" className="st-btn is-sm">Add a provider key</Link>
              </div>
            </Note>
          )}

          {waiting === true && (
            <Note
              tone="warn"
              title={activeKeysCount > 0
                ? `Your router ${activeKeysCount === 1 ? 'key is' : 'keys are'} waiting for a provider key`
                : 'Step 1: add a provider key, then create your router key'}
            >
              The router calls models with your own OpenAI, Anthropic, Google, DeepSeek, Moonshot AI or Z.ai key, and the
              provider bills you directly at its own list price.
              {activeKeysCount > 0
                ? <> Until you add one, requests sent with {activeKeysCount === 1 ? 'your key' : 'your keys'} are refused with a message that says so; add one and {activeKeysCount === 1 ? 'it starts' : 'they start'} working straight away, with no change in your apps.</>
                : <> A router key can&rsquo;t answer anything until you add at least one.</>}
              {' '}To see routing work first, send requests with the <code className="st-ic">X-ASL-Sandbox: true</code> header:
              the routing is real and the answer is a mock, with no provider key needed.
              <div className="sk-note-act">
                <Link href="/router/providers" className="st-btn is-primary is-sm">Add a provider key <span className="st-ar" aria-hidden="true">→</span></Link>
              </div>
            </Note>
          )}

          <Stats columns={4}>
            <Stat value={loading ? '…' : <CountUp value={activeKeysCount} />} label="Active keys" sub="Can route requests now" tone={activeKeysCount > 0 ? 'accent' : undefined} />
            <Stat value={loading ? '…' : <CountUp value={keys.length} />} label="Total keys" sub="Including revoked" />
            <Stat value={loading ? '…' : <CountUp value={revokedCount} />} label="Revoked" sub="Can no longer be used" />
            <Stat value={<span className="sk-endpoint">aistupidlevel.info</span>} label="Endpoint" sub="OpenAI-compatible, at /v1" />
          </Stats>

          {/* Always flush, so the pane's class never changes once it has faded in (a changed
              className would drop the reveal's is-in and hide the pane again). */}
          <Pane
            title="Your SR API keys"
            sub={loading ? 'Loading…' : `${activeKeysCount} active`}
            ruled={!loading && keys.length > 0}
            flush
            delay={0.04}
          >
            {loading ? (
              <div className="sk-pad"><Loader label="Loading keys" minHeight={220} /></div>
            ) : keys.length === 0 ? (
              <div className="sk-pad">
                <Empty
                  title="No Smart Router keys"
                  actions={
                    <button type="button" className="st-btn is-primary" onClick={openCreate}>
                      {waiting === true ? 'Get started' : 'Create first key'} <span className="st-ar" aria-hidden="true">→</span>
                    </button>
                  }
                >
                  {waiting === true
                    ? 'Two steps: add a key from a provider you use, then create the router key your apps send requests with.'
                    : 'Create your first SR key to start routing prompts to the best-performing model.'}
                </Empty>
              </div>
            ) : (
              <div className="st-table-wrap">
                <table className="st-table is-stack sk-keys">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Key</th>
                      <th>Created</th>
                      <th>Last used</th>
                      <th>Status</th>
                      <th><span className="st-sr">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {keys.map(key => {
                      const extra = key as any;
                      const hasMeta = extra.department || extra.assignedTo || extra.tags?.length > 0 || extra.budgetLimitMonthly;
                      return (
                        <tr key={key.id} className={key.revoked ? 'is-revoked' : undefined}>
                          <td className="is-head">
                            <div className="sk-key-name">{key.name}</div>
                            {hasMeta && (
                              <div className="sk-key-meta">
                                {extra.department && <Tag tone="accent">{extra.department}</Tag>}
                                {extra.assignedTo && <span>→ {extra.assignedTo}</span>}
                                {extra.tags?.length > 0 && extra.tags.map((tag: string) => <Tag key={tag} tone="warn">{tag}</Tag>)}
                                {extra.budgetLimitMonthly && (
                                  <span className="sk-budget">
                                    Budget ${extra.currentMonthSpend?.toFixed(4) || '0'} / ${extra.budgetLimitMonthly}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td data-label="Key" className="is-code"><code className="sk-prefix">{key.keyPrefix}…</code></td>
                          <td data-label="Created" className="is-dim">{day(key.createdAt)}</td>
                          <td data-label="Last used" className="is-dim">{key.lastUsedAt ? day(key.lastUsedAt) : '—'}</td>
                          <td data-label="Status">
                            {/* The API's own status for the key when it sends one (it counts endpoint models). */}
                            {key.revoked ? <Pill>Revoked</Pill>
                              : (key.status ? key.status === 'waiting_for_provider_key' : waiting === true)
                                ? <span title="Live requests are refused until you add a provider key; sandbox requests work."><Pill tone="warn">Needs a provider key</Pill></span>
                              : <Pill tone="good">Active</Pill>}
                          </td>
                          <td className="sk-key-act">
                            {!key.revoked && (
                              <>
                                <Link href={`/router/monitoring?key=${key.id}&tab=activity`} className="st-btn is-sm">
                                  View activity <span className="st-ar" aria-hidden="true">→</span>
                                </Link>
                                {/* Router release AW3: this key's model changes on the dashboard, on every plan. */}
                                {modelChanges && (
                                  <Link href={`/router?key=${key.id}#model-changes`} className="st-btn is-sm">
                                    Model changes
                                  </Link>
                                )}
                                <button type="button" className="st-btn is-sm is-danger sk-quiet" onClick={() => handleRevokeKey(key.id)}>
                                  Revoke
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Pane>

          <div className="st-grid is-stretch">
            <Pane title="This is where you get your Smart Router key" delay={0.04}>
              <div className="sk-about">
                <p className="st-text">
                  An <strong>SR key</strong> (<code className="st-ic">aism_…</code>) is what you put in Cursor, Cline, Aider or your
                  own code in place of an OpenAI or Anthropic key. Every request you send through it gets routed to whichever
                  model is scoring best on live benchmarks right now, billed through the provider keys you connect
                  under <Link href="/router/providers">Provider keys</Link>.
                </p>
                {/* The two key types get confused constantly — say which is which here,
                    on the page people land on first, rather than in a doc nobody opens. */}
                <Note title="Looking for the other kind of key?">
                  SR keys <strong>run inference</strong> and can spend money. If you just want to{' '}
                  <strong>read benchmark data</strong> — rankings, drift, degradation alerts — that is a separate,
                  read-only <Link href="/account/data-keys">Data API key</Link> (<code className="st-ic">asl_live_…</code>).
                  Deliberately separate, so a leaked read key can never touch your provider accounts.
                </Note>
                {/* Project keys live on the project page: they follow the project's rules and budget,
                    and the project report attributes their spend. Personal keys stay here. */}
                {workspace && (
                  <Note title="Working on a team project?">
                    The keys on this page are yours alone and follow your own Routing Preferences. For work in one of your
                    workspace&rsquo;s projects, make the key on the project&rsquo;s page (<Link href="/account/team">Workspace</Link> → the
                    project → Smart Router): it follows the project&rsquo;s routing rules, pays with its provider keys, counts
                    against its budget, and shows up in its report.
                  </Note>
                )}
              </div>
            </Pane>

            <Pane title="Security best practices" delay={0.1}>
              <ol className="sk-steps">
                {SECURITY_TIPS.map(tip => <li key={tip}><span>{tip}</span></li>)}
              </ol>
            </Pane>
          </div>

          {/* How to use your API key — setup guide, collapsed until asked for. */}
          <section className="st-pane st-up" style={delay(0.04)}>
            <div className={`st-pane-head sk-disclose${showSetupGuide ? ' is-open' : ''}`}>
              <div>
                <h2 className="st-pane-title">
                  <button
                    type="button"
                    className="sk-disclose-btn"
                    aria-expanded={showSetupGuide}
                    aria-controls="sk-guide"
                    onClick={() => setShowSetupGuide(!showSetupGuide)}
                  >
                    How to use your API key
                  </button>
                </h2>
                <p className="st-pane-sub">Quick start, IDE extensions, CLI tools and desktop apps, the virtual models and every endpoint.</p>
              </div>
              <span className="sk-disclose-state" aria-hidden="true"><span>{showSetupGuide ? 'Collapse' : 'Expand'}</span><i /></span>
            </div>

            {showSetupGuide && (
              <div className="st-pane-body sk-guide-body" id="sk-guide">
                <section className="sk-sec">
                  <p className="st-label">Quick start</p>
                  <p className="st-text">
                    Use your <code className="st-ic">aism_</code> key anywhere you&rsquo;d normally put an OpenAI key, and set the base
                    URL to <code className="st-ic">https://aistupidlevel.info/v1</code>. The snippets use the OpenAI SDK for Python and
                    for Node.js / TypeScript, and curl.
                  </p>
                  <CodeBlock samples={SNIPPETS} />
                  <p className="st-text">
                    <code className="st-ic">&quot;auto&quot;</code> follows your <Link href="/router/preferences">Routing Preferences</Link>; an{' '}
                    <code className="st-ic">auto-*</code> name picks a strategy per request. Streaming
                    (<code className="st-ic">stream: true</code>), tool calls (including a forced <code className="st-ic">tool_choice</code>),
                    JSON mode and structured outputs work as in the OpenAI API. Every response says which model answered and why,
                    in the headers <code className="st-ic">X-AISM-Model</code>, <code className="st-ic">X-AISM-Provider</code>,{' '}
                    <code className="st-ic">X-AISM-Reasoning</code> and <code className="st-ic">X-AISM-Request-Id</code>. Text only:
                    requests with images or audio are refused, because nothing we benchmark measures them.
                  </p>
                </section>

                <section className="sk-sec">
                  <p className="st-label">IDE extensions</p>
                  <p className="st-text">
                    For agentic tools that drive a lot of tool calls (Cline, Roo Code, Aider), <code className="st-ic">auto-tooling</code> routes
                    on the tool-use benchmark and is usually the better choice than <code className="st-ic">auto-coding</code>.
                  </p>
                  <div className="st-cards" style={{ ['--min' as string]: '270px' }}>
                    {IDE_TOOLS.map(t => <ToolCard key={t.name} {...t} />)}
                  </div>
                </section>

                <section className="sk-sec">
                  <p className="st-label">CLI tools &amp; desktop apps</p>
                  <div className="st-cards" style={{ ['--min' as string]: '270px' }}>
                    {CLI_TOOLS.map(t => <ToolCard key={t.name} {...t} />)}
                  </div>
                </section>

                <section className="sk-sec">
                  <p className="st-label">Available virtual models</p>
                  <dl className="sk-models">
                    {VIRTUAL_MODELS.map(m => (
                      <div key={m.id}>
                        <dt><code>{m.id}</code></dt>
                        <dd>{m.desc}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="st-text">
                    Or name a model to skip routing: the request goes to that model only, with no fallback. The models you
                    can name right now{lineup.length ? ', best first:' : ' are listed by GET /v1/models.'}
                  </p>
                  {lineup.length > 0 && (
                    <ul className="sk-lineup">
                      {lineup.map(m => (
                        <li key={m.name} title={m.provider}>
                          <ProviderMark provider={m.provider} size="sm" />
                          <code>{m.name}</code>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="st-hint">
                    <code className="st-ic">GET /v1/models</code> returns the same list, and is what most tools use to fill their model dropdown.
                  </p>
                </section>

                <section className="sk-sec">
                  <p className="st-label">API endpoints</p>
                  <dl className="sk-endpoints">
                    {ENDPOINTS.map(([ep, what]) => {
                      const [method, path] = ep.split(' ');
                      return (
                        <div key={ep}>
                          <dt><span className={`sk-method${method === 'GET' ? ' is-get' : ''}`}>{method}</span><code>{path}</code></dt>
                          <dd>{what}</dd>
                        </div>
                      );
                    })}
                  </dl>
                  <p className="st-text">
                    Everything accepts the key as <code className="st-ic">Authorization: Bearer aism_…</code>{' '}
                    (<code className="st-ic">x-api-key</code> too, on the Anthropic routes).
                  </p>
                  <p><Link href="/router/docs" className="st-more">Full API reference</Link></p>
                </section>
              </div>
            )}
          </section>
        </div>

        {/* Create key. Without a working provider key it starts with adding one: a router key alone
            answers nothing, and keys made without one were plugged into apps that then failed every
            request. A key can still be made first, for sandbox tests. */}
        <Modal
          open={showCreateModal}
          onClose={closeCreate}
          size={step === 'created' ? undefined : 'narrow'}
          title={step === 'provider' ? 'First, add a provider key' : step === 'created' ? 'Your router key' : 'Create new SR API key'}
          sub={step === 'provider'
            ? 'The router sends your requests to models with your own provider key, and the provider bills you directly. Add one, then name your router key.'
            : step === 'name'
              ? (waiting === true
                  ? 'No provider key yet: this key will answer sandbox requests only until you add one.'
                  : endpointsOnly
                    ? autoVia?.how === 'source'
                      ? 'It answers requests that name your endpoint models, and automatic requests go to your endpoints too.'
                      : autoVia?.how === 'last_resort'
                        ? 'It answers requests that name your endpoint models; until you add a provider key, automatic requests go to at most two of them.'
                        : 'It answers requests that name your endpoint models; automatic routing starts once you add a provider key.'
                    : `Routes through your ${providers && providers.length ? providerList(providers) : 'connected'} ${providers && providers.length === 1 ? 'key' : 'keys'}.`)
              : undefined}
          footer={
            step === 'provider' ? undefined
            : step === 'created' ? (
              waiting === true ? (
                <>
                  <button type="button" className="st-btn" onClick={closeCreate}>Later</button>
                  <Link href="/router/providers" className="st-btn is-primary">Add a provider key <span className="st-ar" aria-hidden="true">→</span></Link>
                </>
              ) : (
                <button type="button" className="st-btn is-primary" onClick={closeCreate}>Done</button>
              )
            ) : (
              <>
                <button type="button" className="st-btn" onClick={closeCreate} disabled={creating}>Cancel</button>
                <button type="button" className="st-btn is-primary" onClick={handleCreateKey} disabled={!newKeyName.trim() || creating}>
                  {creating ? 'Creating…' : 'Create key'}
                </button>
              </>
            )
          }
        >
          {(step === 'provider' || addedProvider) && step !== 'created' && (
            <ol className="sk-steps-head" aria-label="Steps">
              <li className={step === 'provider' ? 'is-on' : 'is-done'}>1. Provider key{step !== 'provider' ? ' ✓' : ''}</li>
              <li className={step === 'name' ? 'is-on' : ''}>2. Router key</li>
            </ol>
          )}

          {step === 'provider' && (
            <div className="sk-about">
              <ProviderKeyForm
                connected={providers ?? []}
                onSaved={s => { setAddedProvider(s); setProviders(s.providers ?? [s.provider]); setWaitingSaid(false); setStep('name'); }}
                onCancel={closeCreate}
              />
              <button type="button" className="sk-skip" onClick={() => setStep('name')}>
                Only testing? Skip this step and try it in sandbox mode
              </button>
            </div>
          )}

          {step === 'name' && (
            <div className="sk-about">
              {addedProvider && (() => {
                const t = savedKeyNote(addedProvider);
                return <Note tone={t.tone} title={t.title}>{addedProvider.message}</Note>;
              })()}
              {waiting === true && (
                <Note tone="warn" title="Sandbox only until you add a provider key">
                  Requests with the <code className="st-ic">X-ASL-Sandbox: true</code> header will route for real and return a mock
                  answer. Live requests are refused with a message saying a provider key is missing, until you add one under
                  Provider keys; then this same key starts working, with no change in your apps.
                </Note>
              )}
              <div className="st-field">
                <label className="st-field-label" htmlFor="sk-key-name">Key name</label>
                <input
                  ref={nameField}
                  id="sk-key-name"
                  type="text"
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && newKeyName.trim() && !creating) handleCreateKey(); }}
                  placeholder="e.g., My MacBook, Production Server"
                  className="st-input"
                  disabled={creating}
                  autoComplete="off"
                />
                <p className="st-hint">Give your key a descriptive name to identify it later</p>
              </div>
              {createError && <Note tone="bad" title="Not created">{createError}</Note>}
            </div>
          )}

          {step === 'created' && createdKey && (
            <div className="sk-about sk-created">
              <Note tone="good" title="Key created">Copy it now and keep it somewhere safe, such as a password manager or your app&rsquo;s environment variables: we can&rsquo;t show it again once you close this dialog.</Note>
              <div className="sk-secret-field">
                <span className="st-field-label" id="sk-new-key-label">Your API key</span>
                <div className="st-secret" aria-labelledby="sk-new-key-label">
                  <code>{createdKey}</code>
                  <CopyButton text={createdKey} />
                </div>
              </div>
              {/* The three values every OpenAI-compatible tool asks for. A tool's own pre-filled model
                  name is the usual slip: it names one model, so nothing is routed. */}
              <div className="sk-setup">
                <span className="st-field-label">Use it in your tool</span>
                <p className="st-hint">
                  A tool with an &ldquo;OpenAI Compatible&rdquo; provider, such as Cline, Roo Code, Zoo Code, Kilo Code or Open WebUI,
                  asks for three values:
                </p>
                <dl className="sk-setup-rows">
                  <div>
                    <dt>Base URL</dt>
                    <dd><code>{BASE_URL}</code></dd>
                    <CopyButton text={BASE_URL} />
                  </div>
                  <div>
                    <dt>API key</dt>
                    <dd>The key above</dd>
                    <CopyButton text={createdKey} />
                  </div>
                  <div>
                    <dt>Model</dt>
                    {toolModel ? (
                      <>
                        <dd>
                          <code>{toolModel}</code>
                          {!endpointsOnly && <>, or <code>auto</code> to follow your Routing Preferences</>}
                        </dd>
                        <CopyButton text={toolModel} />
                      </>
                    ) : (
                      <dd>One of your endpoint model ids: they are under Provider keys, Your endpoints</dd>
                    )}
                  </div>
                </dl>
                <p className="sk-setup-tip">
                  Replace a model name the tool filled in by itself, such as <code className="st-ic">gpt-4o</code>: a named model
                  skips routing, and the request goes to that model only, with your key for its provider.
                </p>
                <p className="sk-setup-tip">
                  Step by step for each tool:{' '}
                  <a href="/router/integrations" target="_blank" rel="noopener">set-up guides</a>
                  {' '}and the <a href="/router/docs" target="_blank" rel="noopener">API reference</a>.
                  Both open in a new tab, so this key stays on screen.
                </p>
              </div>
              <div className="sk-secret-field">
                <span className="st-field-label">Try it</span>
                <p className="st-hint">
                  {waiting === true
                    ? 'A sandbox request: real routing, a mock answer, nothing spent.'
                    : endpointsOnly
                      ? `${epExample ? 'A request to one of your endpoint models.' : 'Name one of your endpoint models: its id is under Provider keys, Your endpoints.'} ${
                          autoVia?.how === 'source' ? '"auto" goes to your endpoints too.'
                          : autoVia?.how === 'last_resort' ? '"auto" reaches at most two of them as a last resort until you add a provider key.'
                          : 'Automatic routing ("auto") starts once you add a provider key.'}`
                      : <>Send <code className="st-ic">model: &quot;auto&quot;</code> and the router picks the best model your keys reach; the response headers say which and why.</>}
                </p>
                <CodeBlock samples={[{
                  label: 'cURL',
                  lang: 'bash' as const,
                  code: `curl https://aistupidlevel.info/v1/chat/completions \\\n  -H "Authorization: Bearer ${createdKey}" \\\n  -H "Content-Type: application/json" \\${waiting === true ? '\n  -H "X-ASL-Sandbox: true" \\' : ''}\n  -d '{"model": ${tryModel}, "messages": [{"role": "user", "content": "Hello!"}]}'`,
                }]} />
              </div>
              <div className="sk-ccswitch">
                <span className="st-field-label">Add it to CC Switch</span>
                <p className="st-hint">
                  If you use <a href="https://ccswitch.io" target="_blank" rel="noopener noreferrer">CC Switch</a>, one click adds
                  AI Stupid Level to an app with this key and <code className="st-ic">auto-coding</code>.
                </p>
                <div className="sk-ccswitch-row">
                  {CC_SWITCH_APPS.map(({ app, label }) => (
                    <a key={app} className="st-btn is-sm" href={ccSwitchProviderLink(app, createdKey)}>{label}</a>
                  ))}
                </div>
              </div>
              {endpointsOnly && autoVia?.how !== 'source' && (
                <Note title="Automatic routing needs a provider key">
                  This key already answers requests that name your endpoint models
                  {autoVia?.how === 'last_resort' ? ', and automatic requests reach at most two of them as a last resort' : ''}. Add an OpenAI,
                  Anthropic, Google, DeepSeek, Moonshot AI or Z.ai key when you want automatic routing (<code className="st-ic">auto</code> and the{' '}
                  <code className="st-ic">auto-*</code> modes){autoVia?.how === 'last_resort' ? ' to choose among benchmarked cloud models' : ''}.
                </Note>
              )}
              {waiting === true && (
                <Note title="Next: add a provider key">
                  This key routes through your own provider keys, and you haven&rsquo;t added one yet. Add an OpenAI,
                  Anthropic, Google, DeepSeek, Moonshot AI or Z.ai key and your requests start routing; until then live requests
                  are refused with a message that says so.
                </Note>
              )}
            </div>
          )}
        </Modal>
      </SubscriptionGuard>
    </RouterLayout>
  );
}

interface ToolGuide { name: string; subtitle: string; steps: string[] }

/** URLs, aism_ keys, the auto-coding model name and config paths, set in the code face inside a step. */
const CODE_BITS = /(https?:\/\/[^\s"]+|aism_[a-z_]*|\bauto-coding\b|~\/\.continue\/config\.yaml)/;

function StepText({ step }: { step: string }) {
  if (step.startsWith('export ') || step.startsWith('aider')) return <code className="sk-step-code">{step}</code>;
  if (step.startsWith('(')) return <span className="sk-step-aside">{step}</span>;
  const parts = step.split(CODE_BITS);
  return <span>{parts.map((p, i) => (i % 2 ? <code key={i} className="st-ic">{p}</code> : p))}</span>;
}

/** One tool's setup, as numbered steps. */
function ToolCard({ name, subtitle, steps }: ToolGuide) {
  return (
    <div className="st-card sk-tool">
      <div className="sk-tool-head">
        <span className="st-card-t">{name}</span>
        <span className="sk-tool-sub">{subtitle}</span>
      </div>
      <ol className="sk-steps is-tight">
        {steps.map((step, i) => <li key={i}><StepText step={step} /></li>)}
      </ol>
    </div>
  );
}
